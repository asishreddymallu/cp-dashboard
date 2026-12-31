import { describe, expect, test } from "vitest";
import { jsonResponse, textResponse } from "@/test/fake-fetch";
import { created, noContent, on, refused, sent, supabaseWith, type Route } from "@/test/supabase-fake";
import type { ProblemRow, SubmissionRow } from "./rows";
import { createSupabaseSyncStore, UPSERT_BATCH } from "./store";

const NOW = "2026-12-25T10:00:00.000Z";
const UNTIL = "2026-12-25T10:01:30.000Z";

/** A store over a real supabase-js client whose requests go to `routes`. */
function storeWith(...routes: Route[]) {
  const { supabase, fake } = supabaseWith(...routes);
  return { store: createSupabaseSyncStore(supabase), fake };
}

function problem(n: number): ProblemRow {
  return {
    platform: "cf",
    problem_id: `${n}A`,
    contest_id: String(n),
    problem_index: "A",
    name: `Problem ${n}`,
    rating: 800,
    tags: ["math"],
    solved_count: 100,
    url: `https://codeforces.com/contest/${n}/problem/A`,
    points: null,
  };
}

function submission(id: number, verdict = "OK"): SubmissionRow {
  return {
    platform: "cf",
    submission_id: id,
    problem_id: "1A",
    contest_id: "1",
    verdict,
    time_ms: 15,
    memory_kb: 0,
    language: "C++20 (GCC 13-64)",
    submitted_at: NOW,
    in_contest: false,
    participant_type: "PRACTICE",
    passed_test_count: 10,
    judged_on_pretests: false,
  };
}

describe("claimLease", () => {
  test("takes a free or expired lease in one conditional update and returns the handle", async () => {
    const { store, fake } = storeWith(
      on("PATCH", "cp_accounts", () => jsonResponse([{ handle: "Asish_Uchiha" }])),
    );

    await expect(store.claimLease(NOW, UNTIL)).resolves.toBe("Asish_Uchiha");

    const request = sent(fake, 0);
    expect(request.table).toBe("cp_accounts");
    expect(request.params.get("platform")).toBe("eq.cf");
    expect(request.params.get("or")).toBe(
      `(sync_lease_until.is.null,sync_lease_until.lt."${NOW}")`,
    );
    expect(request.params.get("select")).toBe("handle");
    expect(request.body).toEqual({ sync_lease_until: UNTIL });
    expect(fake.calls).toHaveLength(1);
  });

  test("returns null while another run holds the lease", async () => {
    const { store, fake } = storeWith(
      on("PATCH", "cp_accounts", () => jsonResponse([])),
      on("GET", "cp_accounts", () => jsonResponse([{ handle: "Asish_Uchiha" }])),
    );

    await expect(store.claimLease(NOW, UNTIL)).resolves.toBeNull();
    expect(sent(fake, 1).params.get("platform")).toBe("eq.cf");
  });

  test("throws when there is no Codeforces account to sync", async () => {
    const { store } = storeWith(
      on("PATCH", "cp_accounts", () => jsonResponse([])),
      on("GET", "cp_accounts", () => jsonResponse([])),
    );

    await expect(store.claimLease(NOW, UNTIL)).rejects.toThrow(
      "There's no Codeforces account to sync: cp_accounts has no 'cf' row.",
    );
  });

  test("says what it was doing when Supabase refuses", async () => {
    const { store } = storeWith(on("PATCH", "cp_accounts", refused("Invalid API key")));

    await expect(store.claimLease(NOW, UNTIL)).rejects.toThrow(
      "Supabase couldn't take the sync lease: Invalid API key",
    );
  });

  test("says so when the account can't be read back", async () => {
    const { store } = storeWith(
      on("PATCH", "cp_accounts", () => jsonResponse([])),
      on("GET", "cp_accounts", refused("permission denied for table cp_accounts")),
    );

    await expect(store.claimLease(NOW, UNTIL)).rejects.toThrow(
      "Supabase couldn't read the Codeforces account: permission denied for table cp_accounts",
    );
  });

  test("rejects a reply in an unexpected shape", async () => {
    const { store } = storeWith(on("PATCH", "cp_accounts", () => jsonResponse([{ handle: 7 }])));

    await expect(store.claimLease(NOW, UNTIL)).rejects.toThrow(
      "Supabase returned the account in an unexpected shape.",
    );
  });
});

describe("renameHandle", () => {
  test("saves the new handle and keeps the old one after the earlier ones, guarded by the old handle", async () => {
    const { store, fake } = storeWith(
      on("GET", "cp_accounts", () => jsonResponse([{ handle: "Asish_Uchiha", previous_handles: ["First_Handle"] }])),
      on("PATCH", "cp_accounts", () => jsonResponse([{ handle: "MalluAsishReddy" }])),
    );

    await store.renameHandle("Asish_Uchiha", "MalluAsishReddy");

    const update = sent(fake, 1);
    expect(update.method).toBe("PATCH");
    expect(update.body).toEqual({ handle: "MalluAsishReddy", previous_handles: ["First_Handle", "Asish_Uchiha"] });
    expect([update.params.get("platform"), update.params.get("handle")]).toEqual(["eq.cf", "eq.Asish_Uchiha"]);
  });

  test("drops the new handle from the old ones when the account goes back to it", async () => {
    const { store, fake } = storeWith(
      on("GET", "cp_accounts", () => jsonResponse([{ handle: "B", previous_handles: ["A"] }])),
      on("PATCH", "cp_accounts", () => jsonResponse([{ handle: "A" }])),
    );

    await store.renameHandle("B", "A");

    expect(sent(fake, 1).body).toEqual({ handle: "A", previous_handles: ["B"] });
  });

  test("fails when the account changed in between, and when Supabase refuses", async () => {
    const changed = storeWith(
      on("GET", "cp_accounts", () => jsonResponse([{ handle: "Asish_Uchiha", previous_handles: [] }])),
      on("PATCH", "cp_accounts", () => jsonResponse([])),
    );
    await expect(changed.store.renameHandle("Asish_Uchiha", "MalluAsishReddy")).rejects.toThrow(
      "The Codeforces account changed while it was being renamed.",
    );

    const denied = storeWith(on("GET", "cp_accounts", refused("permission denied")));
    await expect(denied.store.renameHandle("Asish_Uchiha", "MalluAsishReddy")).rejects.toThrow(
      "Supabase couldn't read the Codeforces account: permission denied",
    );
  });
});

describe("readHandle", () => {
  test("reads the Codeforces handle", async () => {
    const { store, fake } = storeWith(on("GET", "cp_accounts", () => jsonResponse([{ handle: "Asish_Uchiha" }])));

    await expect(store.readHandle()).resolves.toBe("Asish_Uchiha");
    expect(sent(fake, 0).params.get("platform")).toBe("eq.cf");
  });

  test("is null when there's no Codeforces account", async () => {
    const { store } = storeWith(on("GET", "cp_accounts", () => jsonResponse([])));

    await expect(store.readHandle()).resolves.toBeNull();
  });

  test("says what failed", async () => {
    const { store } = storeWith(on("GET", "cp_accounts", refused("permission denied for table cp_accounts")));

    await expect(store.readHandle()).rejects.toThrow(
      "Supabase couldn't read the Codeforces account: permission denied for table cp_accounts",
    );
  });
});

test("releaseLease clears the lease only if it is still this run's", async () => {
  const { store, fake } = storeWith(on("PATCH", "cp_accounts", noContent));

  await store.releaseLease(UNTIL);

  const request = sent(fake, 0);
  expect(request.params.get("platform")).toBe("eq.cf");
  expect(request.params.get("sync_lease_until")).toBe(`eq.${UNTIL}`);
  expect(request.body).toEqual({ sync_lease_until: null });
});

test("releaseLease says what failed", async () => {
  const { store } = storeWith(on("PATCH", "cp_accounts", refused("timeout")));

  await expect(store.releaseLease(UNTIL)).rejects.toThrow(
    "Supabase couldn't release the sync lease: timeout",
  );
});

test("setOwner writes the single app_owner row", async () => {
  const { store, fake } = storeWith(on("POST", "app_owner", created));

  await store.setOwner("6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61");

  const request = sent(fake, 0);
  expect(request.params.get("on_conflict")).toBe("singleton");
  expect(request.prefer).toContain("resolution=merge-duplicates");
  expect(request.body).toEqual({ singleton: true, user_id: "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61" });
});

test("setOwner says what failed", async () => {
  const { store } = storeWith(on("POST", "app_owner", refused("permission denied")));

  await expect(store.setOwner("x")).rejects.toThrow(
    "Supabase couldn't record the owner: permission denied",
  );
});

describe("readSyncStates", () => {
  test("reads Codeforces' rows and skips resources it doesn't know", async () => {
    const { store, fake } = storeWith(
      on("GET", "cp_sync_state", () =>
        jsonResponse([
          {
            resource: "submissions",
            cursor: "403486266",
            last_run_at: "2026-12-25T09:50:00+00:00",
            last_success_at: "2026-12-25T09:50:00+00:00",
            last_error: null,
          },
          {
            resource: "problemset",
            cursor: null,
            last_run_at: "2026-12-25T09:50:00+00:00",
            last_success_at: null,
            last_error: "Codeforces problemset.problems: no reply within 15 s",
          },
          { resource: "blogs", cursor: null, last_run_at: null, last_success_at: null, last_error: null },
        ]),
      ),
    );

    await expect(store.readSyncStates()).resolves.toEqual([
      {
        resource: "submissions",
        cursor: "403486266",
        lastRunAt: "2026-12-25T09:50:00+00:00",
        lastSuccessAt: "2026-12-25T09:50:00+00:00",
        lastError: null,
      },
      {
        resource: "problemset",
        cursor: null,
        lastRunAt: "2026-12-25T09:50:00+00:00",
        lastSuccessAt: null,
        lastError: "Codeforces problemset.problems: no reply within 15 s",
      },
    ]);
    expect(sent(fake, 0).params.get("platform")).toBe("eq.cf");
  });

  test("says what failed", async () => {
    const { store } = storeWith(on("GET", "cp_sync_state", refused("relation does not exist")));

    await expect(store.readSyncStates()).rejects.toThrow(
      "Supabase couldn't read the sync state: relation does not exist",
    );
  });
});

test("saveSyncState upserts one row per platform and resource", async () => {
  const { store, fake } = storeWith(on("POST", "cp_sync_state", created));

  await store.saveSyncState({
    resource: "rating",
    cursor: null,
    lastRunAt: NOW,
    lastSuccessAt: NOW,
    lastError: null,
  });

  const request = sent(fake, 0);
  expect(request.params.get("on_conflict")).toBe("platform,resource");
  expect(request.prefer).toContain("resolution=merge-duplicates");
  expect(request.body).toEqual({
    platform: "cf",
    resource: "rating",
    cursor: null,
    last_run_at: NOW,
    last_success_at: NOW,
    last_error: null,
  });
});

test("saveSyncState names the resource when it fails", async () => {
  const { store } = storeWith(on("POST", "cp_sync_state", refused("disk full")));
  const state = { resource: "contests", cursor: null, lastRunAt: NOW, lastSuccessAt: null, lastError: "x" } as const;

  await expect(store.saveSyncState(state)).rejects.toThrow(
    "Supabase couldn't save the contests sync state: disk full",
  );
});

test("markSynced stamps the Codeforces account", async () => {
  const { store, fake } = storeWith(on("PATCH", "cp_accounts", noContent));

  await store.markSynced(NOW);

  expect(sent(fake, 0).params.get("platform")).toBe("eq.cf");
  expect(sent(fake, 0).body).toEqual({ last_synced_at: NOW });
});

test("markSynced says what failed", async () => {
  const { store } = storeWith(on("PATCH", "cp_accounts", refused("read-only transaction")));

  await expect(store.markSynced(NOW)).rejects.toThrow(
    "Supabase couldn't record the sync time: read-only transaction",
  );
});

describe("upserts", () => {
  test("send at most 1,000 rows a request", async () => {
    const { store, fake } = storeWith(on("POST", "cp_problems", created));
    const rows = Array.from({ length: 2 * UPSERT_BATCH + 500 }, (_, n) => problem(n + 1));

    await store.upsertProblems(rows);

    const sizes = fake.calls.map((_, index) => (sent(fake, index).body as unknown[]).length);
    expect(sizes).toEqual([1000, 1000, 500]);
    expect(sent(fake, 2).body).toEqual(rows.slice(2000));
    expect(sent(fake, 0).params.get("on_conflict")).toBe("platform,problem_id");
    expect(sent(fake, 0).prefer).toContain("resolution=merge-duplicates");
  });

  test("insertMissingProblems leaves stored problems alone", async () => {
    const { store, fake } = storeWith(on("POST", "cp_problems", created));

    await store.insertMissingProblems([problem(1)]);

    expect(sent(fake, 0).params.get("on_conflict")).toBe("platform,problem_id");
    expect(sent(fake, 0).prefer).toContain("resolution=ignore-duplicates");
  });

  test("send each key once, keeping its last row", async () => {
    // Paging can return a submission twice when a new one shifts the pages:
    // the later page read it later, so its copy is the fresher one. One
    // upsert statement can't change the same row twice.
    const { store, fake } = storeWith(on("POST", "cp_submissions", created));

    await store.upsertSubmissions([submission(2, "TESTING"), submission(1), submission(2)]);

    expect(sent(fake, 0).body).toEqual([submission(2), submission(1)]);
    expect(sent(fake, 0).params.get("on_conflict")).toBe("platform,submission_id");
  });

  test("only ever add a submission still being judged, so it can't write over a saved verdict", async () => {
    // The workspace's watch may have saved the final verdict a moment after
    // a sync read the submission still testing; the next sync rereads it.
    const { store, fake } = storeWith(on("POST", "cp_submissions", created));

    await store.upsertSubmissions([submission(3, "TESTING"), submission(1)]);

    expect(fake.calls).toHaveLength(2);
    expect(sent(fake, 0).body).toEqual([submission(1)]);
    expect(sent(fake, 0).prefer).toContain("resolution=merge-duplicates");
    expect(sent(fake, 1).body).toEqual([submission(3, "TESTING")]);
    expect(sent(fake, 1).prefer).toContain("resolution=ignore-duplicates");
  });

  test("send nothing when there are no rows", async () => {
    const { store, fake } = storeWith();

    await store.upsertContests([]);

    expect(fake.calls).toHaveLength(0);
  });

  test("key rating changes and contests by contest", async () => {
    const { store, fake } = storeWith(
      on("POST", "cp_rating_changes", created),
      on("POST", "cp_contests", created),
    );

    await store.upsertRatingChanges([
      {
        platform: "cf",
        contest_id: "2305",
        contest_name: "Codeforces Round 1143 (Div. 3)",
        rank: 4711,
        old_rating: 1579,
        new_rating: 1493,
        rated_at: NOW,
      },
    ]);
    await store.upsertContests([
      {
        platform: "cf",
        contest_id: "2307",
        name: "Codeforces Round (Div. 2)",
        phase: "BEFORE",
        start_at: NOW,
        duration_s: 7200,
        kind: "CF",
      },
    ]);

    expect(sent(fake, 0).table).toBe("cp_rating_changes");
    expect(sent(fake, 0).params.get("on_conflict")).toBe("platform,contest_id");
    expect(sent(fake, 1).table).toBe("cp_contests");
    expect(sent(fake, 1).params.get("on_conflict")).toBe("platform,contest_id");
    // A sync never sends `registered`, so the upsert leaves the stored value alone.
    expect(sent(fake, 1).params.get("columns")).not.toContain("registered");
  });

  test("stop at the first refused batch and say what failed", async () => {
    const { store, fake } = storeWith(
      on("POST", "cp_problems", refused("insert or update violates foreign key")),
    );
    const rows = Array.from({ length: UPSERT_BATCH + 1 }, (_, n) => problem(n + 1));

    await expect(store.upsertProblems(rows)).rejects.toThrow(
      "Supabase couldn't save problems: insert or update violates foreign key",
    );
    expect(fake.calls).toHaveLength(1);
  });

  test("name the HTTP status, not the HTML, when a gateway's error page answers", async () => {
    const page = `<!DOCTYPE html><html><body><h1>502 Bad Gateway</h1>${"<p>cloudflare</p>".repeat(300)}</body></html>`;
    const { store } = storeWith(
      on("POST", "cp_problems", () => textResponse(page, 502, { "content-type": "text/html" })),
    );

    await expect(store.upsertProblems([problem(1)])).rejects.toThrow(
      /^Supabase couldn't save problems: HTTP 502, not a Supabase reply$/,
    );
  });
});

describe("deleting what Codeforces no longer lists", () => {
  /** A GET route for `table` that answers its stored contest ids a page at a time, as PostgREST would. */
  function storedIds(table: string, ids: readonly string[]): Route {
    return (url, init) => {
      const { pathname, searchParams } = new URL(url);
      if ((init?.method ?? "GET") !== "GET" || pathname !== `/rest/v1/${table}`) return undefined;
      const offset = Number(searchParams.get("offset") ?? "0");
      const limit = Number(searchParams.get("limit") ?? String(ids.length));
      return jsonResponse(ids.slice(offset, offset + limit).map((contest_id) => ({ contest_id })));
    };
  }

  test("deletes the stored rating changes whose contest the reply left out", async () => {
    const { store, fake } = storeWith(
      storedIds("cp_rating_changes", ["2290", "2305", "2310"]),
      on("DELETE", "cp_rating_changes", noContent),
    );

    await store.deleteRatingChangesExcept(["2290", "2310"]);

    const read = sent(fake, 0);
    expect(read.params.get("select")).toBe("contest_id");
    expect(read.params.get("platform")).toBe("eq.cf");
    const removal = sent(fake, 1);
    expect(removal.method).toBe("DELETE");
    expect(removal.params.get("platform")).toBe("eq.cf");
    expect(removal.params.get("contest_id")).toBe("in.(2305)");
    expect(fake.calls).toHaveLength(2);
  });

  test("reads the stored contests 1,000 at a time and deletes only what is missing", async () => {
    const stored = Array.from({ length: 1_500 }, (_, n) => String(n + 1));
    const { store, fake } = storeWith(
      storedIds("cp_contests", stored),
      on("DELETE", "cp_contests", noContent),
    );

    await store.deleteContestsExcept(stored.filter((id) => id !== "1200"));

    expect([0, 1].map((index) => sent(fake, index).params.get("offset"))).toEqual(["0", "1000"]);
    expect(sent(fake, 0).params.get("limit")).toBe("1000");
    expect(sent(fake, 2).params.get("contest_id")).toBe("in.(1200)");
    expect(fake.calls).toHaveLength(3);
  });

  test("sends no delete when nothing is missing", async () => {
    const { store, fake } = storeWith(storedIds("cp_contests", ["1", "2"]));

    await store.deleteContestsExcept(["1", "2", "3"]);

    expect(fake.calls).toHaveLength(1);
  });

  test("keeps everything when the reply listed nothing, which is likelier a glitch than a wiped history", async () => {
    const { store, fake } = storeWith();

    await store.deleteRatingChangesExcept([]);
    await store.deleteContestsExcept([]);

    expect(fake.calls).toHaveLength(0);
  });

  test("says what failed", async () => {
    const reading = storeWith(on("GET", "cp_contests", refused("permission denied for table cp_contests")));
    const deleting = storeWith(
      storedIds("cp_rating_changes", ["2290", "2305"]),
      on("DELETE", "cp_rating_changes", refused("permission denied for table cp_rating_changes")),
    );

    await expect(reading.store.deleteContestsExcept(["1"])).rejects.toThrow(
      "Supabase couldn't read the stored contests: permission denied for table cp_contests",
    );
    await expect(deleting.store.deleteRatingChangesExcept(["2290"])).rejects.toThrow(
      "Supabase couldn't delete withdrawn rating changes: permission denied for table cp_rating_changes",
    );
  });
});
