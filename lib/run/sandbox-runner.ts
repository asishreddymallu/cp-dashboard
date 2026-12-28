import { CONFIG_FILE, HARNESS_FILE, HARNESS_PY, harnessConfig, harnessOutputSchema, toTestRun, type TestRun } from "./harness";
import { LANGUAGES, type LanguageId } from "./languages";
import { COMPILE_LIMIT_MS, RUN_BUDGET_MS } from "./limits";

export interface RunRequest {
  language: LanguageId;
  code: string;
  inputs: string[];
  runLimitMs: number;
}

export type RunOutcome =
  | { kind: "ran"; compileMs: number | null; runs: TestRun[] }
  | { kind: "compile_error"; output: string; timedOut: boolean }
  | { kind: "unavailable"; reason: string };

/** The part of a Vercel Sandbox the runner uses. */
export interface RunnerSandbox {
  writeFiles(files: { path: string; content: Buffer }[]): Promise<void>;
  runCommand(params: { cmd: string; args: string[]; timeoutMs: number }): Promise<{
    exitCode: number;
    stdout(): Promise<string>;
    stderr(): Promise<string>;
  }>;
  /** Ends the sandbox for good: no snapshot, nothing left in the project. */
  delete(): Promise<unknown>;
}

export interface RunnerDeps {
  createSandbox: () => Promise<RunnerSandbox>;
  /** Runs a task once the response has gone: Next's after(). */
  defer: (task: () => Promise<unknown>) => void;
}

/** Room past the harness's own limits for Python to start and the reply to come back. */
const COMMAND_SLACK_MS = 5_000;
const QUOTA_REACHED = 402;
const DIDNT_FINISH = "The run didn't finish. Try again.";

/**
 * One "Run": a sandbox from the runner snapshot, one call that writes the
 * source, the harness and its settings, and one that compiles and runs every
 * input. The sandbox is deleted after the response, so nobody waits on that;
 * its own timeout is the backstop.
 */
export async function runInSandbox(request: RunRequest, deps: RunnerDeps): Promise<RunOutcome> {
  let sandbox: RunnerSandbox;
  try {
    sandbox = await deps.createSandbox();
  } catch (error: unknown) {
    return { kind: "unavailable", reason: creationFailure(error) };
  }
  deps.defer(() =>
    sandbox.delete().catch((error: unknown) => console.error("[run] couldn't delete the sandbox:", messageOf(error))),
  );

  try {
    const config = harnessConfig(request.language, request.inputs, request.runLimitMs);
    await sandbox.writeFiles([
      { path: LANGUAGES[request.language].fileName, content: Buffer.from(request.code) },
      { path: HARNESS_FILE, content: Buffer.from(HARNESS_PY) },
      { path: CONFIG_FILE, content: Buffer.from(JSON.stringify(config)) },
    ]);
    const harness = await sandbox.runCommand({
      cmd: "python3",
      args: [HARNESS_FILE],
      timeoutMs: COMPILE_LIMIT_MS + RUN_BUDGET_MS + request.runLimitMs + COMMAND_SLACK_MS,
    });
    const stdout = await harness.stdout();
    if (harness.exitCode !== 0) {
      console.error("[run] the harness exited", harness.exitCode, (await harness.stderr()).slice(-500));
      return { kind: "unavailable", reason: DIDNT_FINISH };
    }
    return outcomeOf(stdout);
  } catch (error: unknown) {
    console.error("[run] the sandbox run failed:", messageOf(error));
    return { kind: "unavailable", reason: DIDNT_FINISH };
  }
}

function outcomeOf(stdout: string): RunOutcome {
  let json: unknown;
  try {
    json = JSON.parse(stdout);
  } catch {
    console.error("[run] the harness printed something other than JSON:", stdout.slice(0, 200));
    return { kind: "unavailable", reason: DIDNT_FINISH };
  }
  const report = harnessOutputSchema.safeParse(json);
  if (!report.success) {
    console.error("[run] the harness report had an unexpected shape");
    return { kind: "unavailable", reason: DIDNT_FINISH };
  }
  const { compile, runs } = report.data;
  if (compile && !compile.ok) return { kind: "compile_error", output: compile.output, timedOut: compile.timedOut };
  return { kind: "ran", compileMs: compile?.ms ?? null, runs: runs.map((raw) => toTestRun(raw)) };
}

function creationFailure(error: unknown): string {
  if (statusOf(error) === QUOTA_REACHED) return "Runs are paused: this month's free sandbox allowance is used up.";
  console.error("[run] couldn't start a sandbox:", messageOf(error));
  return "Couldn't start a sandbox. Try again.";
}

/**
 * The HTTP status on the SDK's APIError, which carries the response. Read by
 * shape: the SDK fetches with the npm undici package, whose Response isn't
 * the global class, so `instanceof Response` is false for it.
 */
function statusOf(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("response" in error)) return null;
  const { response } = error as { response: unknown };
  if (typeof response !== "object" || response === null || !("status" in response)) return null;
  const { status } = response as { status: unknown };
  return typeof status === "number" ? status : null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
