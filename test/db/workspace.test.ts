import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { jsonbTextBytes } from "@/lib/statements/capture";
import { asRole, createTestDatabase } from "./pglite";

/*
 * The milestone 5 workspace tables: statements captured in the owner's
 * browser, editor drafts and code templates. Written here as the server
 * writes them, with the secret key (service_role); rls.test.ts checks who
 * may read and write them.
 */

const CODE_LIMIT_BYTES = 65_536;
const STATEMENT_LIMIT_BYTES = 524_288;

const SECTIONS = JSON.stringify([{ kind: "legend", html: "<p>Given $$$n$$$ numbers, print their sum.</p>" }]);
const SAMPLES = JSON.stringify([{ input: "3\n1 2 3\n", output: "6\n" }]);

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
}, 30_000);

/** Runs `work` as the server's secret key, then undoes it, so each test starts clean. */
function asServer<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  return asRole(db, "service_role", null, async (tx) => {
    const result = await work(tx);
    await tx.rollback();
    return result;
  });
}

function insertStatement(
  tx: Transaction,
  overrides: Partial<Record<"platform" | "problem_id" | "sections" | "samples" | "source_url", string>> & {
    time_limit_ms?: number;
  } = {},
) {
  const row = {
    platform: "cf",
    problem_id: "1985F",
    sections: SECTIONS,
    samples: SAMPLES,
    source_url: "https://codeforces.com/problemset/problem/1985/F",
    time_limit_ms: 2000,
    ...overrides,
  };
  return tx.query(
    `insert into public.cp_statements
       (platform, problem_id, title, time_limit_ms, memory_limit_mb, sections, samples, source_url)
     values ($1, $2, 'Final Boss', $3, 256, $4::jsonb, $5::jsonb, $6)
     on conflict (platform, problem_id) do update set
       title = excluded.title, sections = excluded.sections, samples = excluded.samples,
       captured_at = now()`,
    [row.platform, row.problem_id, row.time_limit_ms, row.sections, row.samples, row.source_url],
  );
}

describe("cp_statements", () => {
  it("keeps one statement per problem, with its sections and samples as JSON lists", async () => {
    const rows = await asServer(async (tx) => {
      await insertStatement(tx);
      await insertStatement(tx);
      const { rows } = await tx.query<{
        title: string;
        time_limit_ms: number;
        memory_limit_mb: number;
        sections: unknown;
        samples: unknown;
        captured_at: Date | null;
      }>("select title, time_limit_ms, memory_limit_mb, sections, samples, captured_at from public.cp_statements");
      return rows;
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: "Final Boss",
      time_limit_ms: 2000,
      memory_limit_mb: 256,
      sections: JSON.parse(SECTIONS),
      samples: JSON.parse(SAMPLES),
    });
    expect(rows[0]?.captured_at).toBeInstanceOf(Date);
  });

  it("takes a statement for a problem the sync hasn't seen yet", async () => {
    const count = await asServer(async (tx) => {
      await insertStatement(tx, { problem_id: "2400Z" });
      const { rows } = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.cp_statements where problem_id = '2400Z'",
      );
      return rows[0]?.n;
    });

    expect(count).toBe(1);
  });

  it.each([
    ["sections that aren't a JSON list", { sections: '{"kind":"legend"}' }],
    ["samples that aren't a JSON list", { samples: "{}" }],
    ["a source that isn't an https address", { source_url: "http://codeforces.com/problemset/problem/1985/F" }],
    ["an unknown platform", { platform: "xx" }],
    ["a time limit that isn't positive", { time_limit_ms: 0 }],
  ])("turns down %s", async (_, overrides) => {
    await expect(asServer((tx) => insertStatement(tx, overrides))).rejects.toThrow(/check constraint/);
  });

  it("turns down a statement over 512 KB", async () => {
    const huge = JSON.stringify([{ kind: "legend", html: "x".repeat(STATEMENT_LIMIT_BYTES) }]);

    await expect(asServer((tx) => insertStatement(tx, { sections: huge }))).rejects.toThrow(/check constraint/);
  });

  it("measures stored JSON exactly as the capture route does before it saves", async () => {
    const value = [
      { kind: "legend", html: '<p>"Quoted" \\ back, é, 𝑥, tab\there,\nnew line</p>' },
      { kind: "note", title: "Note", html: "<p>x</p>" },
      { input: "1 2\n", output: "3\n" },
    ];
    const { rows } = await db.query<{ bytes: number }>("select octet_length($1::jsonb::text) as bytes", [
      JSON.stringify(value),
    ]);

    expect(rows[0]?.bytes).toBe(jsonbTextBytes(value));
  });
});

describe("cp_drafts", () => {
  const upsertDraft = (tx: Transaction, language: string, code: string, problemId = "1985F") =>
    tx.query(
      `insert into public.cp_drafts (platform, problem_id, language, code)
       values ('cf', $1, $2, $3)
       on conflict (platform, problem_id, language) do update set code = excluded.code, updated_at = now()`,
      [problemId, language, code],
    );

  it("keeps one draft per problem and language, stamped with when it was written", async () => {
    const rows = await asServer(async (tx) => {
      await upsertDraft(tx, "cpp", "int main() {}");
      await upsertDraft(tx, "python", "print(1)");
      await upsertDraft(tx, "cpp", "int main() { return 0; }");
      const { rows } = await tx.query<{ language: string; code: string; updated_at: Date | null }>(
        "select language, code, updated_at from public.cp_drafts order by language",
      );
      return rows;
    });

    expect(rows.map(({ language, code }) => [language, code])).toEqual([
      ["cpp", "int main() { return 0; }"],
      ["python", "print(1)"],
    ]);
    expect(rows.every((row) => row.updated_at instanceof Date)).toBe(true);
  });

  it("takes a draft for a problem the sync hasn't seen yet", async () => {
    await expect(asServer((tx) => upsertDraft(tx, "cpp", "", "2400Z"))).resolves.toBeDefined();
  });

  it("takes up to 64 KB of code, Codeforces' own limit, and no more", async () => {
    await expect(asServer((tx) => upsertDraft(tx, "cpp", "x".repeat(CODE_LIMIT_BYTES)))).resolves.toBeDefined();
    await expect(asServer((tx) => upsertDraft(tx, "cpp", "x".repeat(CODE_LIMIT_BYTES + 1)))).rejects.toThrow(
      /check constraint/,
    );
  });

  it.each(["C++", "python 3", "", "x".repeat(21)])("turns down %j as a language id", async (language) => {
    await expect(asServer((tx) => upsertDraft(tx, language, "code"))).rejects.toThrow(/check constraint/);
  });
});

describe("cp_templates", () => {
  const upsertTemplate = (tx: Transaction, language: string, code: string) =>
    tx.query(
      `insert into public.cp_templates (language, code) values ($1, $2)
       on conflict (language) do update set code = excluded.code, updated_at = now()`,
      [language, code],
    );

  it("keeps one template per language", async () => {
    const rows = await asServer(async (tx) => {
      await upsertTemplate(tx, "cpp", "#include <bits/stdc++.h>");
      await upsertTemplate(tx, "cpp", "#include <bits/stdc++.h>\nusing namespace std;");
      await upsertTemplate(tx, "python", "import sys");
      const { rows } = await tx.query<{ language: string; code: string; updated_at: Date | null }>(
        "select language, code, updated_at from public.cp_templates order by language",
      );
      return rows;
    });

    expect(rows.map(({ language, code }) => [language, code])).toEqual([
      ["cpp", "#include <bits/stdc++.h>\nusing namespace std;"],
      ["python", "import sys"],
    ]);
    expect(rows.every((row) => row.updated_at instanceof Date)).toBe(true);
  });

  it("takes no more than 64 KB of code, and only language ids", async () => {
    await expect(asServer((tx) => upsertTemplate(tx, "cpp", "x".repeat(CODE_LIMIT_BYTES + 1)))).rejects.toThrow(
      /check constraint/,
    );
    await expect(asServer((tx) => upsertTemplate(tx, "C++", "code"))).rejects.toThrow(/check constraint/);
  });
});
