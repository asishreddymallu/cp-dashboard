import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  CONFIG_FILE,
  HARNESS_FILE,
  HARNESS_PY,
  SIGXFSZ,
  harnessConfig,
  harnessOutputSchema,
  toTestRun,
  type HarnessConfig,
} from "./harness";
import { LANGUAGES, type LanguageId } from "./languages";

const RAW = { exitCode: 0, signal: null, timedOut: false, ms: 4, stdout: "3\n", stdoutTruncated: false, stderr: "" };

describe("toTestRun", () => {
  test("calls a clean exit ok", () => {
    expect(toTestRun(RAW)).toEqual({ status: "ok", stdout: "3\n", stdoutTruncated: false, stderr: "", exitCode: 0, signal: null, ms: 4 });
  });

  test.each([
    ["a run past its limit", { timedOut: true, exitCode: null }, "time_limit"],
    ["a run stopped for writing too much", { exitCode: null, signal: SIGXFSZ }, "output_limit"],
    ["a non-zero exit", { exitCode: 3 }, "runtime_error"],
    ["a crash", { exitCode: null, signal: 11 }, "runtime_error"],
  ])("calls %s %s", (_, overrides, status) => {
    expect(toTestRun({ ...RAW, ...overrides }).status).toBe(status);
  });

  test("marks a run the budget left out as skipped", () => {
    expect(toTestRun({ skipped: true })).toMatchObject({ status: "skipped", stdout: "", ms: null });
  });
});

const exec = promisify(execFile);
const hasToolchain = await exec("g++", ["--version"])
  .then(() => exec("python3", ["--version"]))
  .then(
    () => true,
    () => false,
  );

const SUM_CPP = `#include <bits/stdc++.h>
int main() { long long a, b; std::cin >> a >> b; std::cout << a + b << "\\n"; }
`;

describe.skipIf(!hasToolchain)("the harness, run here with this machine's python3 and g++", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "harness-"));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function harness(language: LanguageId, code: string, inputs: string[], overrides: Partial<HarnessConfig> = {}) {
    await writeFile(path.join(dir, LANGUAGES[language].fileName), code);
    await writeFile(path.join(dir, HARNESS_FILE), HARNESS_PY);
    await writeFile(path.join(dir, CONFIG_FILE), JSON.stringify({ ...harnessConfig(language, inputs, 2000), ...overrides }));
    const { stdout } = await exec("python3", [HARNESS_FILE], { cwd: dir });
    return harnessOutputSchema.parse(JSON.parse(stdout));
  }

  test("compiles C++ once and runs each input in turn", async () => {
    const result = await harness("cpp", SUM_CPP, ["1 2\n", "3 4\n"]);

    expect(result.compile).toMatchObject({ ok: true, timedOut: false });
    expect(result.runs.map((raw) => toTestRun(raw))).toMatchObject([
      { status: "ok", stdout: "3\n" },
      { status: "ok", stdout: "7\n" },
    ]);
  });

  test("returns the compiler's message and runs nothing when it fails", async () => {
    const result = await harness("cpp", "int main() { return missing; }\n", ["1 2\n"]);

    expect(result.compile).toMatchObject({ ok: false, timedOut: false });
    expect(result.compile?.output).toContain("missing");
    expect(result.runs).toEqual([]);
  });

  test("stops a run that outlasts its limit", async () => {
    const result = await harness("cpp", "int main() { for (;;) {} }\n", [""], { runLimitMs: 300 });

    expect(toTestRun(result.runs[0] ?? { skipped: true }).status).toBe("time_limit");
  });

  test("reports a non-zero exit and a crash as they happened", async () => {
    const exits = await harness("cpp", "#include <cstdlib>\nint main() { return 3; }\n", [""]);
    const aborts = await harness("cpp", "#include <cstdlib>\nint main() { std::abort(); }\n", [""]);

    expect(exits.runs[0]).toMatchObject({ exitCode: 3, signal: null });
    expect(aborts.runs[0]).toMatchObject({ exitCode: null, signal: 6 });
  });

  test("stops a run that writes too much, and keeps only the start of a long output", async () => {
    const flood = "#include <cstdio>\nint main() { for (int i = 0; i < 1000000; i++) std::putchar('x'); }\n";

    const stopped = await harness("cpp", flood, [""], { writeLimitBytes: 1024 });
    const clipped = await harness("cpp", flood, [""], { keptBytes: 10 });

    expect(toTestRun(stopped.runs[0] ?? { skipped: true }).status).toBe("output_limit");
    expect(clipped.runs[0]).toMatchObject({ stdout: "xxxxxxxxxx", stdoutTruncated: true, exitCode: 0 });
  });

  test("stops a Python run that writes too much, though Python ignores the signal", async () => {
    const result = await harness("python", "while True:\n    print('x' * 100)\n", [""], { writeLimitBytes: 1024 });

    expect(toTestRun(result.runs[0] ?? { skipped: true }).status).toBe("output_limit");
  });

  test("gives a run a deep stack, as Codeforces does", async () => {
    // About 60 MB of frames: past the usual 8 MB default, well within 256 MB.
    const deep = `#include <cstdio>
int depth(int n) { volatile char pad[256]; pad[0] = (char)n; return n == 0 ? pad[0] : depth(n - 1) + pad[0]; }
int main() { std::printf("%d\\n", depth(200000) != 0); }
`;

    const result = await harness("cpp", deep, [""]);

    expect(toTestRun(result.runs[0] ?? { skipped: true })).toMatchObject({ status: "ok", stdout: "1\n" });
  });

  test("compiles C++ with ONLINE_JUDGE defined, as Codeforces does", async () => {
    const judge = '#include <cstdio>\nint main() {\n#ifdef ONLINE_JUDGE\n  std::puts("judge");\n#endif\n}\n';

    const result = await harness("cpp", judge, [""]);

    expect(result.runs[0]).toMatchObject({ stdout: "judge\n" });
  });

  test("runs Python without compiling", async () => {
    const result = await harness("python", "a, b = map(int, input().split())\nprint(a + b)\n", ["5 6\n"]);

    expect(result.compile).toBeNull();
    expect(result.runs[0]).toMatchObject({ exitCode: 0, stdout: "11\n" });
  });

  test("skips the runs left once the time budget is spent", async () => {
    const result = await harness("python", "print(1)\n", ["", ""], { budgetMs: 0 });

    expect(result.runs).toEqual([{ skipped: true }, { skipped: true }]);
  });
}, 60_000);
