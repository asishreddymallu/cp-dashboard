import { z } from "zod";
import { LANGUAGES, type LanguageId } from "./languages";
import { COMPILE_LIMIT_MS, KEPT_OUTPUT_BYTES, RUN_BUDGET_MS, STACK_LIMIT_BYTES, WRITE_LIMIT_BYTES } from "./limits";

/*
 * The runner's harness: a Python script that runs in the sandbox beside the
 * source. It compiles once, runs each input with a time limit and a cap on
 * what the program may write, and prints one JSON report. So a click needs
 * one call to write the files and one to run this.
 */

export const HARNESS_FILE = "harness.py";
export const CONFIG_FILE = "harness.json";
/** The signal a process gets for writing past its file-size limit. */
export const SIGXFSZ = 25;

export interface HarnessConfig {
  compile: readonly string[] | null;
  run: readonly string[];
  inputs: string[];
  compileLimitMs: number;
  runLimitMs: number;
  budgetMs: number;
  keptBytes: number;
  writeLimitBytes: number;
  stackLimitBytes: number;
}

export function harnessConfig(language: LanguageId, inputs: string[], runLimitMs: number): HarnessConfig {
  const { compile, run } = LANGUAGES[language];
  return {
    compile,
    run,
    inputs,
    compileLimitMs: COMPILE_LIMIT_MS,
    runLimitMs,
    budgetMs: RUN_BUDGET_MS,
    keptBytes: KEPT_OUTPUT_BYTES,
    writeLimitBytes: WRITE_LIMIT_BYTES,
    stackLimitBytes: STACK_LIMIT_BYTES,
  };
}

/** No backslashes or template placeholders in here: it's kept as written. */
export const HARNESS_PY = `import json
import os
import resource
import subprocess
import time

COMPILE_OUTPUT_LIMIT = 16384
STDERR_LIMIT = 8192


def elapsed_ms(started):
    return round((time.perf_counter() - started) * 1000)


def read_head(path, limit):
    with open(path, "rb") as handle:
        data = handle.read(limit + 1)
    return data[:limit].decode("utf-8", "replace"), len(data) > limit


def compile_source(command, limit_ms):
    started = time.perf_counter()
    try:
        done = subprocess.run(command, capture_output=True, timeout=limit_ms / 1000)
        ok, output, timed_out = done.returncode == 0, done.stdout + done.stderr, False
    except subprocess.TimeoutExpired as expired:
        ok, output, timed_out = False, (expired.stdout or b"") + (expired.stderr or b""), True
    text = output[:COMPILE_OUTPUT_LIMIT].decode("utf-8", "replace")
    return {"ok": ok, "output": text, "timedOut": timed_out, "ms": elapsed_ms(started)}


def child_limits(config):
    def apply():
        writes = config["writeLimitBytes"]
        resource.setrlimit(resource.RLIMIT_FSIZE, (writes, writes))
        stack = config["stackLimitBytes"]
        _, hard = resource.getrlimit(resource.RLIMIT_STACK)
        if hard != resource.RLIM_INFINITY:
            stack = min(stack, hard)
        resource.setrlimit(resource.RLIMIT_STACK, (stack, hard))
    return apply


def wrote_too_much(limit):
    # Python ignores SIGXFSZ, so its writes fail instead: the files' sizes tell.
    return any(os.path.getsize(path) >= limit for path in ("output.txt", "errors.txt"))


def run_test(command, test_input, config):
    with open("input.txt", "w", encoding="utf-8", errors="replace") as handle:
        handle.write(test_input)
    started = time.perf_counter()
    with open("input.txt", "rb") as stdin, open("output.txt", "wb") as stdout, open("errors.txt", "wb") as stderr:
        process = subprocess.Popen(
            command, stdin=stdin, stdout=stdout, stderr=stderr,
            preexec_fn=child_limits(config),
        )
        try:
            code, timed_out = process.wait(timeout=config["runLimitMs"] / 1000), False
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
            code, timed_out = None, True
    ms = elapsed_ms(started)
    stdout_text, truncated = read_head("output.txt", config["keptBytes"])
    stderr_text, _ = read_head("errors.txt", STDERR_LIMIT)
    return {
        "exitCode": code if code is not None and code >= 0 else None,
        "signal": -code if code is not None and code < 0 else None,
        "timedOut": timed_out,
        "ms": ms,
        "stdout": stdout_text,
        "stdoutTruncated": truncated,
        "stderr": stderr_text,
        "outputLimit": wrote_too_much(config["writeLimitBytes"]),
    }


def main():
    with open("harness.json", encoding="utf-8") as handle:
        config = json.load(handle)
    report = {"compile": None, "runs": []}
    if config["compile"] is not None:
        report["compile"] = compile_source(config["compile"], config["compileLimitMs"])
        if not report["compile"]["ok"]:
            print(json.dumps(report))
            return
    deadline = time.perf_counter() + config["budgetMs"] / 1000
    for test_input in config["inputs"]:
        if time.perf_counter() >= deadline:
            report["runs"].append({"skipped": True})
        else:
            report["runs"].append(run_test(config["run"], test_input, config))
    print(json.dumps(report))


main()
`;

const rawRunSchema = z.union([
  z.object({ skipped: z.literal(true) }),
  z.object({
    exitCode: z.number().int().nullable(),
    signal: z.number().int().nullable(),
    timedOut: z.boolean(),
    ms: z.number().nonnegative(),
    stdout: z.string(),
    stdoutTruncated: z.boolean(),
    stderr: z.string(),
    /** It filled its output to the write limit: how a Python program's overflow shows. */
    outputLimit: z.boolean().optional(),
  }),
]);

export const harnessOutputSchema = z.object({
  compile: z
    .object({ ok: z.boolean(), output: z.string(), timedOut: z.boolean(), ms: z.number().nonnegative() })
    .nullable(),
  runs: z.array(rawRunSchema),
});

export type RawRun = z.infer<typeof rawRunSchema>;

export type TestStatus = "ok" | "runtime_error" | "time_limit" | "output_limit" | "skipped";

export interface TestRun {
  status: TestStatus;
  stdout: string;
  stdoutTruncated: boolean;
  stderr: string;
  exitCode: number | null;
  signal: number | null;
  /** Wall time, or null for a run that was skipped. */
  ms: number | null;
}

/** What a run came to, from how its process ended. */
export function toTestRun(raw: RawRun): TestRun {
  if ("skipped" in raw) {
    return { status: "skipped", stdout: "", stdoutTruncated: false, stderr: "", exitCode: null, signal: null, ms: null };
  }
  return {
    status: statusOf(raw),
    stdout: raw.stdout,
    stdoutTruncated: raw.stdoutTruncated,
    stderr: raw.stderr,
    exitCode: raw.exitCode,
    signal: raw.signal,
    ms: raw.ms,
  };
}

function statusOf({ timedOut, exitCode, signal, outputLimit }: Exclude<RawRun, { skipped: true }>): TestStatus {
  if (timedOut) return "time_limit";
  if (outputLimit === true || signal === SIGXFSZ) return "output_limit";
  if (signal !== null || exitCode !== 0) return "runtime_error";
  return "ok";
}
