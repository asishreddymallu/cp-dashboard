import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { problemFromUrl } from "@/lib/codeforces/problem-id";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { cleanSectionHtml, parseMemoryLimitMb, parseTimeLimitMs } from "./clean";

/** A Codeforces statement is a few KB; this leaves room for long samples and nothing more. */
export const MAX_CAPTURE_BYTES = 600_000;
/** What cp_statements keeps of sections and samples together (its size CHECK, in the migration). */
export const MAX_STORED_BYTES = 524_288;
export const SECTION_KINDS = ["legend", "input", "output", "interaction", "note", "other"] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];

export interface StatementSection {
  kind: SectionKind;
  title?: string;
  html: string;
}

export interface Sample {
  input: string;
  output: string;
}

/** A cp_statements row. */
export interface StatementRow {
  platform: typeof CF_PLATFORM;
  problem_id: string;
  title: string;
  time_limit_ms: number | null;
  memory_limit_mb: number | null;
  sections: StatementSection[];
  samples: Sample[];
  source_url: string;
  captured_at: string;
}

export interface CaptureRequest {
  authorization: string | null;
  /** Reads the body, or gives null once it passes MAX_CAPTURE_BYTES; called only after the token checks out. */
  readBody: () => Promise<string | null>;
}

export interface CaptureResponse {
  status: 200 | 400 | 401 | 413 | 500 | 503;
  body: { ok: true; problemId: string } | { ok: false; error: string };
}

export interface CaptureDeps {
  /** STATEMENT_CAPTURE_TOKEN, or null when it isn't set. */
  token: string | null;
  save: (row: StatementRow) => Promise<{ error: string | null }>;
  now: () => Date;
}

/** What the userscript sends: the page's parts, as the browser read them. */
const captureSchema = z.object({
  url: z.string().max(500),
  title: z.string().trim().min(1).max(300),
  timeLimit: z.string().max(200).nullable(),
  memoryLimit: z.string().max(200).nullable(),
  sections: z
    .array(z.object({ kind: z.enum(SECTION_KINDS), title: z.string().trim().max(100).optional(), html: z.string() }))
    .max(20),
  samples: z.array(z.object({ input: z.string(), output: z.string() })).max(20),
});

const fail = (status: CaptureResponse["status"], error: string): CaptureResponse => ({ status, body: { ok: false, error } });

/**
 * The capture endpoint's work: check the userscript's token, read the page it
 * sends, cut its sections down to plain formatting and save it as the
 * problem's statement. The token comes first, so nothing is read without it.
 */
export async function captureStatement(request: CaptureRequest, deps: CaptureDeps): Promise<CaptureResponse> {
  if (!deps.token) return fail(503, "Statement capture isn't set up: STATEMENT_CAPTURE_TOKEN is missing.");
  if (!tokenMatches(request.authorization, deps.token)) return fail(401, "Wrong or missing capture token.");
  const body = await request.readBody();
  if (body === null) return fail(413, "That page is too big to be a statement.");

  const page = captureSchema.safeParse(parseJson(body));
  if (!page.success) return fail(400, "That isn't a capture the dashboard can read.");
  const problem = problemFromUrl(page.data.url);
  if (!problem) return fail(400, "Only Codeforces problem pages can be saved.");

  const row: StatementRow = {
    platform: CF_PLATFORM,
    problem_id: problem.problemId,
    title: page.data.title,
    time_limit_ms: parseTimeLimitMs(page.data.timeLimit),
    memory_limit_mb: parseMemoryLimitMb(page.data.memoryLimit),
    sections: page.data.sections.flatMap(({ kind, title, html }) => {
      const cleaned = cleanSectionHtml(html, problem.url);
      if (isEmpty(cleaned)) return [];
      return [title ? { kind, title, html: cleaned } : { kind, html: cleaned }];
    }),
    samples: page.data.samples,
    source_url: problem.url,
    captured_at: deps.now().toISOString(),
  };
  // Cleaning can add to the HTML, so measure what the table's CHECK will.
  if (jsonbTextBytes(row.sections) + jsonbTextBytes(row.samples) > MAX_STORED_BYTES) {
    return fail(413, "That statement is too big to keep.");
  }
  const { error } = await deps.save(row);
  if (error) {
    console.error(`[statements] saving ${problem.problemId} failed:`, error);
    return fail(500, "Couldn't save the statement.");
  }
  return { status: 200, body: { ok: true, problemId: problem.problemId } };
}

/** Compares digests, so the comparison takes as long whatever the token. Also checks the registrations route's. */
export function tokenMatches(authorization: string | null, token: string): boolean {
  const match = /^Bearer (.+)$/.exec(authorization ?? "");
  if (!match?.[1]) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(match[1]), digest(token));
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * A request's body as text, or null once it passes `limit` bytes. It stops
 * reading there, so a body sent without Content-Length (chunked) can't make
 * the function hold more.
 */
export async function readCapped(request: Request, limit: number): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? "0") > limit) return null;
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * The bytes `value` takes as Postgres prints jsonb, which is what the
 * cp_statements size CHECK measures: JSON with a space after each ":" and ",".
 */
export function jsonbTextBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length + addedSpaces(value);
}

function addedSpaces(value: unknown): number {
  if (Array.isArray(value)) {
    return Math.max(value.length - 1, 0) + value.reduce((sum: number, item: unknown) => sum + addedSpaces(item), 0);
  }
  if (typeof value !== "object" || value === null) return 0;
  const values = Object.values(value).filter((item) => item !== undefined);
  return values.length + Math.max(values.length - 1, 0) + values.reduce((sum: number, item) => sum + addedSpaces(item), 0);
}

function isEmpty(html: string): boolean {
  return !html.includes("<img") && html.replace(/<[^>]*>/g, "").trim() === "";
}
