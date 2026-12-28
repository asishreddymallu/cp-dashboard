// Times the sample runner's path in Vercel Sandbox, as the workspace will use
// it: start a sandbox from the runner snapshot in Mumbai, write a C++
// solution and three sample inputs, compile once, run the samples (one
// command each, then all in one command), run a Python solution, then stop.
// Each run starts a fresh sandbox, as each "Run samples" click would.
//
//   node --env-file=.env.vercel scripts/sandbox-timing.mjs <snapshot-id> [runs]

import { Sandbox } from "@vercel/sandbox";

const REGION = "bom1";
const CPP_FLAGS = ["-std=c++20", "-O2"];
const RUN_LIMIT_S = 5;
const COMPILE_LIMIT_MS = 30_000;
const SANDBOX_TIMEOUT_MS = 2 * 60_000;
const DEFAULT_RUNS = 5;

const CPP = `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false); cin.tie(nullptr);
    int t; cin >> t;
    while (t--) { long long a, b; cin >> a >> b; cout << a + b << '\\n'; }
}
`;
const PYTHON = `import sys
data = sys.stdin.read().split()
t = int(data[0])
print("\\n".join(str(int(data[1 + 2 * i]) + int(data[2 + 2 * i])) for i in range(t)))
`;
const SAMPLES = [
  { input: "2\n1 2\n3 4\n", output: "3\n7" },
  { input: "1\n1000000000 1000000000\n", output: "2000000000" },
  { input: "3\n0 0\n-5 5\n7 8\n", output: "0\n0\n15" },
];
const SEPARATOR = "---sample-end---";

const [snapshotId, runsArg] = process.argv.slice(2);
if (!process.env.VERCEL_OIDC_TOKEN || !snapshotId) {
  console.error("Usage: node --env-file=.env.vercel scripts/sandbox-timing.mjs <snapshot-id> [runs]");
  process.exit(1);
}
const runs = Number(runsArg ?? DEFAULT_RUNS);

async function timed(step) {
  const started = performance.now();
  const value = await step();
  return [value, performance.now() - started];
}

async function expectOutput(result, expected, what) {
  const stdout = (await result.stdout()).trim();
  if (result.exitCode !== 0 || stdout !== expected) {
    const stderr = (await result.stderr()).slice(-500);
    throw new Error(`${what}: exit ${result.exitCode}, printed ${JSON.stringify(stdout)} ${stderr}`);
  }
}

async function oneRun() {
  const totalStart = performance.now();
  const [sandbox, create] = await timed(() =>
    Sandbox.create({
      source: { type: "snapshot", snapshotId },
      region: REGION,
      timeout: SANDBOX_TIMEOUT_MS,
      resources: { vcpus: 1 },
    }),
  );
  const row = { create };
  try {
    [, row.write] = await timed(() =>
      sandbox.writeFiles([
        { path: "sol.cpp", content: Buffer.from(CPP) },
        { path: "sol.py", content: Buffer.from(PYTHON) },
        ...SAMPLES.map(({ input }, k) => ({ path: `in${k}.txt`, content: Buffer.from(input) })),
      ]),
    );

    let compile;
    [compile, row.compile] = await timed(() =>
      sandbox.runCommand({ cmd: "g++", args: [...CPP_FLAGS, "-o", "sol", "sol.cpp"], timeoutMs: COMPILE_LIMIT_MS }),
    );
    if (compile.exitCode !== 0) throw new Error(`compile failed: ${(await compile.stderr()).slice(-500)}`);

    row.eachSample = 0;
    for (const [k, sample] of SAMPLES.entries()) {
      const [result, ms] = await timed(() =>
        sandbox.runCommand({ cmd: "bash", args: ["-c", `timeout ${RUN_LIMIT_S} ./sol < in${k}.txt`] }),
      );
      await expectOutput(result, sample.output, `sample ${k + 1}`);
      row.eachSample += ms;
    }

    const all = SAMPLES.map((_, k) => `timeout ${RUN_LIMIT_S} ./sol < in${k}.txt; echo ${SEPARATOR}`).join("; ");
    let batch;
    [batch, row.allSamples] = await timed(() => sandbox.runCommand({ cmd: "bash", args: ["-c", all] }));
    const outputs = (await batch.stdout()).split(`${SEPARATOR}\n`).map((part) => part.trim());
    SAMPLES.forEach(({ output }, k) => {
      if (outputs[k] !== output) throw new Error(`batched sample ${k + 1} printed ${JSON.stringify(outputs[k])}`);
    });

    let python;
    [python, row.python] = await timed(() =>
      sandbox.runCommand({ cmd: "bash", args: ["-c", `timeout ${RUN_LIMIT_S} python3 sol.py < in0.txt`] }),
    );
    await expectOutput(python, SAMPLES[0].output, "python");
    row.toResults = row.create + row.write + row.compile + row.allSamples;
  } finally {
    [, row.stop] = await timed(() => sandbox.stop());
    row.total = performance.now() - totalStart;
  }
  return row;
}

const COLUMNS = ["create", "write", "compile", "eachSample", "allSamples", "python", "stop", "toResults", "total"];
const rows = [];
for (let i = 0; i < runs; i += 1) {
  const row = await oneRun();
  rows.push(row);
  console.log(`run ${i + 1}: ${COLUMNS.map((c) => `${c} ${Math.round(row[c])}`).join(", ")} ms`);
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
console.log("\nmedian / max over", runs, "runs (ms):");
for (const column of COLUMNS) {
  const values = rows.map((row) => row[column]);
  console.log(`  ${column.padEnd(11)} ${String(Math.round(median(values))).padStart(6)} / ${Math.round(Math.max(...values))}`);
}
