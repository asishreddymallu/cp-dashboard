import { afterAll, describe, expect, test } from "vitest";
import { readRunnerEnv } from "@/lib/env";
import { runCode, type RunCodeDeps } from "./run-code";
import { runInSandbox } from "./sandbox-runner";
import { snapshotSandbox } from "./vercel-sandbox";

/*
 * The runner against the real Vercel Sandbox, so it's skipped unless asked
 * for. It needs VERCEL_OIDC_TOKEN and RUNNER_SNAPSHOT_ID, both in .env.local:
 *   RUN_SANDBOX_LIVE=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run lib/run/sandbox.live.test.ts
 */
const runner = process.env.RUN_SANDBOX_LIVE === "1" ? readRunnerEnv() : null;

const SUM_CPP = `#include <bits/stdc++.h>
using namespace std;
int main() { int t; cin >> t; while (t--) { long long a, b; cin >> a >> b; cout << a + b << '\\n'; } }
`;
const SAMPLES = [
  { input: "2\n1 2\n3 4\n", expected: "3\n7" },
  { input: "1\n1000000000 1000000000\n", expected: "2000000000" },
  { input: "1\n5 5\n", expected: "11" },
];

describe.skipIf(runner === null)("the runner against Vercel Sandbox", () => {
  // Like after(): the stops wait until a click has its results.
  const deferred: (() => Promise<unknown>)[] = [];
  const stops: Promise<unknown>[] = [];
  const deps: RunCodeDeps = {
    isOwner: async () => true,
    run: (request) =>
      runInSandbox(request, {
        createSandbox: snapshotSandbox(runner?.snapshotId ?? ""),
        defer: (task) => {
          deferred.push(task);
        },
      }),
  };

  afterAll(async () => {
    await Promise.all(stops);
  });

  async function timed<T>(work: () => Promise<T>): Promise<[T, number]> {
    const started = performance.now();
    const value = await work();
    const ms = Math.round(performance.now() - started);
    stops.push(...deferred.splice(0).map((stop) => stop()));
    return [value, ms];
  }

  test("judges three C++ samples in one click, quickly", async () => {
    const clicks: number[] = [];
    for (let click = 0; click < 3; click += 1) {
      const [result, ms] = await timed(() =>
        runCode({ language: "cpp", code: SUM_CPP, tests: SAMPLES, timeLimitMs: 2000 }, deps),
      );
      clicks.push(ms);
      expect(result).toMatchObject({
        ok: true,
        outcome: "ran",
        results: [{ verdict: "passed" }, { verdict: "passed" }, { verdict: "wrong_answer" }],
      });
    }
    console.log(`click to results: ${clicks.join(", ")} ms`);
  });

  test("returns the compiler's message", async () => {
    const result = await runCode(
      { language: "cpp", code: "int main() { return missing; }", tests: [{ input: "", expected: null }], timeLimitMs: null },
      deps,
    );

    expect(result).toMatchObject({ ok: true, outcome: "compile_error" });
  });

  test("leaves glibc's unused-result warnings out of the compiler's message", async () => {
    // Ubuntu's g++ fortifies -O2 builds, so every unchecked scanf would add a warning above the real error.
    const unchecked = `#include <cstdio>
int read_int() { int n; scanf("%d", &n); return n; }
int main() { return missing; }
`;
    const result = await runCode(
      { language: "cpp", code: unchecked, tests: [{ input: "", expected: null }], timeLimitMs: null },
      deps,
    );

    expect(result).toMatchObject({ ok: true, outcome: "compile_error", compileOutput: expect.stringContaining("missing") });
    expect(result).not.toMatchObject({ compileOutput: expect.stringContaining("unused-result") });
  });

  test("runs Python", async () => {
    const [result, ms] = await timed(() =>
      runCode(
        { language: "python", code: "print(sum(map(int, input().split())))", tests: [{ input: "2 3\n", expected: "5" }], timeLimitMs: null },
        deps,
      ),
    );

    expect(result).toMatchObject({ ok: true, outcome: "ran", results: [{ verdict: "passed" }] });
    console.log(`python click to results: ${ms} ms`);
  });

  test("stops a Python run that writes too much", async () => {
    const [result] = await timed(() =>
      runCode(
        { language: "python", code: "while True:\n    print('x' * 1000)\n", tests: [{ input: "", expected: null }], timeLimitMs: null },
        deps,
      ),
    );

    expect(result).toMatchObject({ ok: true, outcome: "ran", results: [{ verdict: "output_limit" }] });
  });

  test("gives C++ Codeforces' deep stack, with ONLINE_JUDGE defined", async () => {
    const deep = `#include <bits/stdc++.h>
int depth(int n) { volatile char pad[256]; pad[0] = (char)n; return n == 0 ? pad[0] : depth(n - 1) + pad[0]; }
int main() {
#ifdef ONLINE_JUDGE
  std::printf("%d\\n", depth(200000) != 0);
#endif
}
`;
    const [result, ms] = await timed(() =>
      runCode({ language: "cpp", code: deep, tests: [{ input: "", expected: "1" }], timeLimitMs: 2000 }, deps),
    );

    expect(result).toMatchObject({ ok: true, outcome: "ran", results: [{ verdict: "passed" }] });
    console.log(`deep-stack C++ click to results: ${ms} ms`);
  });
}, 180_000);
