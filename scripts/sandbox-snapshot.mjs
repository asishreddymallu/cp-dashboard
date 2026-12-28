// Builds the sample runner's snapshot in Vercel Sandbox: Ubuntu with g++ and
// Python 3, plus <bits/stdc++.h> precompiled for the runner's C++ flags, in
// Mumbai (bom1), the region the app's functions run in. Snapshots made here
// never expire.
//
// Needs a Vercel OIDC token in the environment, from `vercel env pull`:
//   node --env-file=.env.vercel scripts/sandbox-snapshot.mjs
// Prints the snapshot id to set as RUNNER_SNAPSHOT_ID in Vercel. Run it again
// only to refresh the toolchain; each run makes a new snapshot.

import { Sandbox } from "@vercel/sandbox";

const REGION = "bom1";
/** The runner's C++ flags: the precompiled header is only used when they match. */
const CPP_FLAGS = ["-std=c++20", "-O2"];
const SETUP_TIMEOUT_MS = 15 * 60_000;
const NEVER = 0;

if (!process.env.VERCEL_OIDC_TOKEN) {
  console.error("No VERCEL_OIDC_TOKEN: run `vercel env pull .env.vercel`, then pass --env-file=.env.vercel.");
  process.exit(1);
}

/** Runs a command in the sandbox and returns its trimmed stdout; throws with its output if it fails. */
async function run(sandbox, cmd, args, { sudo = false } = {}) {
  const result = await sandbox.runCommand({ cmd, args, sudo });
  const [stdout, stderr] = await Promise.all([result.stdout(), result.stderr()]);
  if (result.exitCode !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} exited ${result.exitCode}:\n${(stderr || stdout).slice(-2000)}`);
  }
  return stdout.trim();
}

const started = Date.now();
const elapsed = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;

const sandbox = await Sandbox.create({
  image: "vercel/sandbox/ubuntu",
  region: REGION,
  timeout: SETUP_TIMEOUT_MS,
  resources: { vcpus: 2 },
});
console.log(`Sandbox started in ${REGION} (${elapsed()}).`);

let snapshotted = false;
try {
  await run(sandbox, "apt-get", ["update", "-qq"], { sudo: true });
  await run(
    sandbox,
    "env",
    ["DEBIAN_FRONTEND=noninteractive", "apt-get", "install", "-y", "-qq", "--no-install-recommends", "g++", "python3"],
    { sudo: true },
  );
  console.log(`g++ and Python 3 installed (${elapsed()}).`);

  // GCC looks for stdc++.h.gch beside the header and uses it when the flags match.
  const header = await run(sandbox, "bash", ["-c", "find /usr/include -path '*/bits/stdc++.h' | head -n 1"]);
  if (!header) throw new Error("No bits/stdc++.h found under /usr/include.");
  await run(sandbox, "g++", [...CPP_FLAGS, "-x", "c++-header", header, "-o", `${header}.gch`], { sudo: true });

  // Prove the precompiled header is picked up: -H marks a used one with "!".
  await sandbox.writeFiles([{ path: "pch-check.cpp", content: Buffer.from("#include <bits/stdc++.h>\nint main() {}\n") }]);
  const trace = await run(sandbox, "bash", ["-c", `g++ ${CPP_FLAGS.join(" ")} -H -o /dev/null pch-check.cpp 2>&1 | head -n 3`]);
  const pchUsed = trace.split("\n").some((line) => line.startsWith("!") && line.includes("stdc++.h.gch"));
  console.log(`Precompiled ${header}.gch (${elapsed()}); used by a test compile: ${pchUsed ? "yes" : "NO"}.`);

  const gcc = (await run(sandbox, "g++", ["--version"])).split("\n")[0];
  const python = await run(sandbox, "python3", ["--version"]);
  await run(sandbox, "rm", ["-f", "pch-check.cpp"]);

  const snapshot = await sandbox.snapshot({ expiration: NEVER });
  snapshotted = true;
  console.log(`\nToolchain: ${gcc}; ${python}`);
  console.log(`Snapshot: ${snapshot.snapshotId} (${(snapshot.sizeBytes / 1024 ** 2).toFixed(0)} MB, never expires, ${elapsed()})`);
  console.log(`\nSet RUNNER_SNAPSHOT_ID=${snapshot.snapshotId} in Vercel (Production and Preview) and in .env.local.`);
} finally {
  // A snapshot stops the sandbox itself; otherwise stop it so it stops costing.
  if (!snapshotted) await sandbox.stop().catch(() => {});
}
