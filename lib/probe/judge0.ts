import { z } from "zod";
import type { Judge0Env } from "@/lib/env";
import { fetchWithTimeout, PROBE_TIMEOUT_MS, readJson, type FetchFn, type ProbeOutcome } from "./run";

const CPP_SOURCE = [
  "#include <iostream>",
  "",
  "int main() {",
  "  long long a, b;",
  "  std::cin >> a >> b;",
  "  std::cout << a + b << '\\n';",
  "}",
  "",
].join("\n");
const STDIN = "2 3\n";
const EXPECTED_STDOUT = "5";

const POLL_INTERVAL_MS = 1_000;
const MAX_POLLS = 10;
/** Whole-probe budget; keep it under the route's maxDuration so the owner gets JSON, not a 504. */
export const JUDGE0_BUDGET_MS = 45_000;
const MIN_REQUEST_MS = 1;
const OUTPUT_PREVIEW_CHARS = 500;
const RESULT_FIELDS = "status,stdout,stderr,compile_output,message,time,memory";

const STATUS_IN_QUEUE = 1;
const STATUS_PROCESSING = 2;
const STATUS_ACCEPTED = 3;
const STATUS_COMPILATION_ERROR = 6;

const GCC_CPP_NAME = /^C\+\+ \(GCC (\d+(?:\.\d+)*)\)$/;

export interface Judge0Language {
  id: number;
  name: string;
}

export interface Judge0Deps {
  fetch: FetchFn;
  sleep: (ms: number) => Promise<void>;
  now?: () => number;
}

const DEFAULT_DEPS: Judge0Deps = {
  fetch,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: Date.now,
};

const languagesSchema = z.array(z.object({ id: z.number(), name: z.string() }));
const tokenSchema = z.object({ token: z.string().min(1) });
const submissionSchema = z.object({
  status: z.object({ id: z.number(), description: z.string() }),
  stdout: z.string().nullish(),
  stderr: z.string().nullish(),
  compile_output: z.string().nullish(),
  message: z.string().nullish(),
  time: z.string().nullish(),
  memory: z.number().nullish(),
});

type Step<T> = { ok: true; value: T } | { ok: false; outcome: ProbeOutcome };
type Judge0Call = (path: string, init?: { method: "POST"; body: string }) => Promise<Response>;
type Remaining = () => number;

/** One C++ compile-and-run on Judge0: list languages, submit, poll for the result. */
export async function runJudge0Probe(
  env: Judge0Env | null,
  deps: Judge0Deps = DEFAULT_DEPS,
): Promise<ProbeOutcome> {
  if (!env) {
    return {
      ok: false,
      verdict: "not_configured",
      message: "Set JUDGE0_URL (and JUDGE0_API_KEY if your instance needs one) to run this check.",
      httpStatus: null,
    };
  }

  const now = deps.now ?? Date.now;
  const deadline = now() + JUDGE0_BUDGET_MS;
  const remaining: Remaining = () => deadline - now();

  const headers = judge0Headers(env);
  // Each request gets its normal timeout, cut short so the probe never outlives its budget.
  const call: Judge0Call = (path, init) =>
    fetchWithTimeout(deps.fetch, `${env.url}${path}`, {
      ...init,
      headers,
      timeoutMs: Math.max(MIN_REQUEST_MS, Math.min(PROBE_TIMEOUT_MS, remaining())),
    });

  const language = await fetchCppLanguage(call);
  if (!language.ok) return language.outcome;

  const token = await submitSource(call, language.value);
  if (!token.ok) return token.outcome;

  return pollResult(call, token.value, language.value, { sleep: deps.sleep, remaining });
}

export function judge0Headers({ url, apiKey }: Judge0Env): Record<string, string> {
  const base = { "content-type": "application/json" };
  if (!apiKey) return base;

  const host = new URL(url).host;
  if (host.endsWith(".rapidapi.com")) {
    return { ...base, "x-rapidapi-key": apiKey, "x-rapidapi-host": host };
  }
  return { ...base, "x-auth-token": apiKey };
}

/** Newest "C++ (GCC x.y.z)" the instance offers; Clang and other languages are ignored. */
export function pickCppLanguage(languages: unknown): Judge0Language | null {
  const parsed = languagesSchema.safeParse(languages);
  if (!parsed.success) return null;

  let newest: (Judge0Language & { version: number[] }) | null = null;
  for (const { id, name } of parsed.data) {
    const match = GCC_CPP_NAME.exec(name);
    if (!match) continue;
    const version = match[1].split(".").map(Number);
    if (newest === null || compareVersions(version, newest.version) > 0) {
      newest = { id, name, version };
    }
  }
  return newest ? { id: newest.id, name: newest.name } : null;
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

async function fetchCppLanguage(call: Judge0Call): Promise<Step<Judge0Language>> {
  const response = await call("/languages");
  const failure = httpFailure(response);
  if (failure) return { ok: false, outcome: failure };

  const language = pickCppLanguage(await readJson(response));
  if (!language) {
    return {
      ok: false,
      outcome: {
        ok: false,
        verdict: "no_cpp_language",
        message: "This Judge0 instance lists no GCC C++ language.",
        httpStatus: response.status,
      },
    };
  }
  return { ok: true, value: language };
}

async function submitSource(call: Judge0Call, language: Judge0Language): Promise<Step<string>> {
  const response = await call("/submissions?base64_encoded=false&wait=false", {
    method: "POST",
    body: JSON.stringify({ source_code: CPP_SOURCE, language_id: language.id, stdin: STDIN }),
  });
  const failure = httpFailure(response);
  if (failure) return { ok: false, outcome: failure };

  const parsed = tokenSchema.safeParse(await readJson(response));
  if (!parsed.success) {
    return {
      ok: false,
      outcome: {
        ok: false,
        verdict: "unexpected_response",
        message: "Judge0 answered the submission without a token.",
        httpStatus: response.status,
      },
    };
  }
  return { ok: true, value: parsed.data.token };
}

async function pollResult(
  call: Judge0Call,
  token: string,
  language: Judge0Language,
  { sleep, remaining }: { sleep: Judge0Deps["sleep"]; remaining: Remaining },
): Promise<ProbeOutcome> {
  const path = `/submissions/${encodeURIComponent(token)}?base64_encoded=false&fields=${RESULT_FIELDS}`;

  for (let attempt = 0; attempt < MAX_POLLS && remaining() > POLL_INTERVAL_MS; attempt += 1) {
    await sleep(POLL_INTERVAL_MS);
    const response = await call(path);
    const failure = httpFailure(response);
    if (failure) return failure;

    const result = await readJson(response);
    if (!isStillRunning(result)) return summarizeJudge0Result(result, language);
  }

  return {
    ok: false,
    verdict: "timeout_waiting",
    message: `Judge0 hadn't finished the run within ${JUDGE0_BUDGET_MS / 1000} s or ${MAX_POLLS} checks.`,
    httpStatus: null,
  };
}

function isStillRunning(result: unknown): boolean {
  const parsed = submissionSchema.safeParse(result);
  if (!parsed.success) return false;
  const statusId = parsed.data.status.id;
  return statusId === STATUS_IN_QUEUE || statusId === STATUS_PROCESSING;
}

export function summarizeJudge0Result(result: unknown, language: Judge0Language): ProbeOutcome {
  const parsed = submissionSchema.safeParse(result);
  if (!parsed.success) {
    return {
      ok: false,
      verdict: "unexpected_response",
      message: "Judge0 returned a result this check doesn't recognise.",
      httpStatus: 200,
    };
  }

  const run = parsed.data;
  const base = { languageId: language.id, language: language.name };

  if (run.status.id === STATUS_ACCEPTED && run.stdout?.trim() === EXPECTED_STDOUT) {
    return {
      ok: true,
      verdict: "compiled_and_ran",
      message: `${language.name} compiled the sample program and it printed ${EXPECTED_STDOUT}.`,
      httpStatus: 200,
      details: { ...base, time: run.time ?? null, memoryKb: run.memory ?? null },
    };
  }
  if (run.status.id === STATUS_ACCEPTED) {
    return {
      ok: false,
      verdict: "wrong_output",
      message: `The sample program ran but printed ${JSON.stringify(preview(run.stdout))}, not ${EXPECTED_STDOUT}.`,
      httpStatus: 200,
      details: base,
    };
  }
  if (run.status.id === STATUS_COMPILATION_ERROR) {
    return {
      ok: false,
      verdict: "compile_error",
      message: "The sample program didn't compile.",
      httpStatus: 200,
      details: { ...base, compileOutput: preview(run.compile_output) },
    };
  }
  return {
    ok: false,
    verdict: "run_failed",
    message: `Judge0 finished with status "${run.status.description}".`,
    httpStatus: 200,
    details: { ...base, stderr: preview(run.stderr), judgeMessage: preview(run.message) },
  };
}

function httpFailure(response: Response): ProbeOutcome | null {
  if (response.ok) return null;

  const { status } = response;
  if (status === 401 || status === 403) {
    return {
      ok: false,
      verdict: "auth_failed",
      message: `Judge0 refused the request (HTTP ${status}). Check JUDGE0_API_KEY and your plan.`,
      httpStatus: status,
    };
  }
  if (status === 429) {
    return {
      ok: false,
      verdict: "rate_limited",
      message: "Judge0 quota or rate limit reached (HTTP 429).",
      httpStatus: status,
    };
  }
  return {
    ok: false,
    verdict: "unexpected_response",
    message: `Judge0 answered HTTP ${status}.`,
    httpStatus: status,
  };
}

function preview(text: string | null | undefined): string | null {
  return text ? text.slice(0, OUTPUT_PREVIEW_CHARS) : null;
}
