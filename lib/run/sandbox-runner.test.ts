import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { CONFIG_FILE, HARNESS_FILE, HARNESS_PY } from "./harness";
import { COMPILE_LIMIT_MS, RUN_BUDGET_MS } from "./limits";
import { runInSandbox, type RunnerSandbox, type RunRequest } from "./sandbox-runner";

const REQUEST: RunRequest = { language: "cpp", code: "int main() {}", inputs: ["1 2\n", "3 4\n"], runLimitMs: 4000 };
const RAN = { exitCode: 0, signal: null, timedOut: false, ms: 5, stdout: "3\n", stdoutTruncated: false, stderr: "" };

type Reply = { exitCode?: number; stdout?: string; stderr?: string } | Error;

function fakeSandbox(reply: Reply) {
  const calls = {
    writes: [] as { path: string; content: Buffer }[][],
    commands: [] as { cmd: string; args: string[]; timeoutMs: number }[],
    deletes: 0,
  };
  const sandbox: RunnerSandbox = {
    writeFiles: async (files) => {
      calls.writes.push(files);
    },
    runCommand: async (params) => {
      calls.commands.push(params);
      if (reply instanceof Error) throw reply;
      return { exitCode: reply.exitCode ?? 0, stdout: async () => reply.stdout ?? "", stderr: async () => reply.stderr ?? "" };
    },
    delete: async () => {
      calls.deletes += 1;
    },
  };
  return { sandbox, calls };
}

function run(reply: Reply, createSandbox?: () => Promise<RunnerSandbox>) {
  const fake = fakeSandbox(reply);
  const deferred: (() => Promise<unknown>)[] = [];
  const outcome = runInSandbox(REQUEST, {
    createSandbox: createSandbox ?? (async () => fake.sandbox),
    defer: (task) => {
      deferred.push(task);
    },
  });
  return { outcome, calls: fake.calls, deferred };
}

const harnessReply = (output: unknown) => ({ stdout: JSON.stringify(output) });

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("runInSandbox", () => {
  test("writes the source, the harness and its settings in one call, then runs the harness in one more", async () => {
    const { outcome, calls } = run(harnessReply({ compile: { ok: true, output: "", timedOut: false, ms: 900 }, runs: [RAN, RAN] }));
    await outcome;

    expect(calls.writes).toHaveLength(1);
    const files = Object.fromEntries((calls.writes[0] ?? []).map(({ path, content }) => [path, content.toString()]));
    expect(Object.keys(files)).toEqual(["solution.cpp", HARNESS_FILE, CONFIG_FILE]);
    expect(files["solution.cpp"]).toBe(REQUEST.code);
    expect(files[HARNESS_FILE]).toBe(HARNESS_PY);
    expect(JSON.parse(files[CONFIG_FILE] ?? "{}")).toMatchObject({ inputs: REQUEST.inputs, runLimitMs: 4000 });

    expect(calls.commands).toEqual([
      { cmd: "python3", args: [HARNESS_FILE], timeoutMs: expect.any(Number) as number },
    ]);
    expect(calls.commands[0]?.timeoutMs).toBeGreaterThan(COMPILE_LIMIT_MS + RUN_BUDGET_MS);
  });

  test("returns each run, and how long the compile took", async () => {
    const { outcome } = run(harnessReply({ compile: { ok: true, output: "", timedOut: false, ms: 900 }, runs: [RAN, { skipped: true }] }));

    await expect(outcome).resolves.toMatchObject({
      kind: "ran",
      compileMs: 900,
      runs: [{ status: "ok", stdout: "3\n" }, { status: "skipped" }],
    });
  });

  test("returns the compiler's message when the code doesn't compile", async () => {
    const { outcome } = run(harnessReply({ compile: { ok: false, output: "error: x", timedOut: false, ms: 300 }, runs: [] }));

    await expect(outcome).resolves.toEqual({ kind: "compile_error", output: "error: x", timedOut: false });
  });

  test("deletes the sandbox only after the response has gone", async () => {
    const { outcome, calls, deferred } = run(harnessReply({ compile: null, runs: [RAN] }));
    await outcome;

    expect(calls.deletes).toBe(0);
    expect(deferred).toHaveLength(1);
    await deferred[0]?.();
    expect(calls.deletes).toBe(1);
  });

  test("still deletes the sandbox when a call fails, and says the run didn't finish", async () => {
    const { outcome, deferred } = run(new Error("socket hang up"));

    await expect(outcome).resolves.toEqual({ kind: "unavailable", reason: "The run didn't finish. Try again." });
    expect(deferred).toHaveLength(1);
    expect(consoleError).toHaveBeenCalledWith("[run] the sandbox run failed:", "socket hang up");
  });

  test("says when this month's free sandbox allowance is used up", async () => {
    const quota = Object.assign(new Error("Payment required"), { response: new Response(null, { status: 402 }) });
    const { outcome, deferred } = run({}, async () => {
      throw quota;
    });

    await expect(outcome).resolves.toEqual({
      kind: "unavailable",
      reason: "Runs are paused: this month's free sandbox allowance is used up.",
    });
    expect(deferred).toHaveLength(0);
  });

  test("recognises the allowance error whatever class its response is", async () => {
    // The SDK fetches with npm undici, whose Response isn't the global class.
    const quota = Object.assign(new Error("Payment required"), { response: { status: 402, ok: false } });
    const { outcome } = run({}, async () => {
      throw quota;
    });

    await expect(outcome).resolves.toMatchObject({ reason: "Runs are paused: this month's free sandbox allowance is used up." });
  });

  test("says when a sandbox couldn't start for any other reason", async () => {
    const { outcome } = run({}, async () => {
      throw new Error("ECONNRESET");
    });

    await expect(outcome).resolves.toEqual({ kind: "unavailable", reason: "Couldn't start a sandbox. Try again." });
    expect(consoleError).toHaveBeenCalledWith("[run] couldn't start a sandbox:", "ECONNRESET");
  });

  test.each([
    ["output it can't read", { stdout: "Traceback (most recent call last)" }],
    ["output in another shape", harnessReply({ compile: "yes", runs: [] })],
    ["a harness that crashed", { exitCode: 1, stdout: "", stderr: "MemoryError" }],
  ])("doesn't trust %s", async (_, reply) => {
    await expect(run(reply).outcome).resolves.toEqual({ kind: "unavailable", reason: "The run didn't finish. Try again." });
  });
});
