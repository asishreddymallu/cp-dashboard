// Records the Codeforces API replies that the lib/codeforces tests run against.
//
//   node scripts/record-codeforces-fixtures.mjs
//
// Four requests, 2.5 s apart (Codeforces allows one every 2 s). Each reply is
// trimmed to a small, varied sample and written to test/fixtures/codeforces/
// in the API's own { status, result } shape. Tests never call the network;
// re-record only when the API changes.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const HANDLE = "Asish_Uchiha";
const API = "https://codeforces.com/api";
const GAP_MS = 2_500;
const USER_AGENT = "cp-dashboard/0.1 (fixture recording)";
const OUT_DIR = path.resolve(import.meta.dirname, "../test/fixtures/codeforces");

const NEWEST_SUBMISSIONS = 30;
const EXTRA_CONTEST_SUBMISSIONS = 5;
const EXTRA_REJECTED_SUBMISSIONS = 5;
const RATING_CHANGES = 40;
const CONTESTS = 25;
const FIRST_PROBLEMS = 15;
const UNRATED_PROBLEMS = 3;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(method, params = {}) {
  const url = `${API}/${method}?${new URLSearchParams(params)}`;
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json();
  if (body.status !== "OK") throw new Error(`${method}: ${body.comment ?? `HTTP ${response.status}`}`);
  return body;
}

/** The newest submissions plus a few older contest and rejected ones, newest first. */
function pickSubmissions(all) {
  const picked = new Map(all.slice(0, NEWEST_SUBMISSIONS).map((s) => [s.id, s]));
  const add = (predicate, limit) => {
    for (const submission of all.filter((s) => !picked.has(s.id) && predicate(s)).slice(0, limit)) {
      picked.set(submission.id, submission);
    }
  };
  add((s) => s.author.participantType === "CONTESTANT", EXTRA_CONTEST_SUBMISSIONS);
  add((s) => s.verdict !== "OK", EXTRA_REJECTED_SUBMISSIONS);
  return [...picked.values()].sort((a, b) => b.id - a.id);
}

const key = (problem) => `${problem.contestId}${problem.index}`;

/** Problems from the picked submissions' contests, the first few overall and a few unrated ones. */
function pickProblemset({ problems, problemStatistics }, contestIds) {
  const picked = new Map();
  const add = (problem) => picked.set(key(problem), problem);
  problems.filter((p) => contestIds.has(p.contestId)).forEach(add);
  problems.slice(0, FIRST_PROBLEMS).forEach(add);
  problems.filter((p) => p.rating === undefined).slice(0, UNRATED_PROBLEMS).forEach(add);
  return {
    problems: [...picked.values()],
    problemStatistics: problemStatistics.filter((s) => picked.has(key(s))),
  };
}

async function save(name, result) {
  const file = path.join(OUT_DIR, `${name}.json`);
  await writeFile(file, `${JSON.stringify({ status: "OK", result }, null, 2)}\n`);
  return file;
}

const status = await call("user.status", { handle: HANDLE });
await sleep(GAP_MS);
const rating = await call("user.rating", { handle: HANDLE });
await sleep(GAP_MS);
const contests = await call("contest.list", { gym: "false" });
await sleep(GAP_MS);
const problemset = await call("problemset.problems");

const submissions = pickSubmissions(status.result);
const contestIds = new Set(submissions.map((s) => s.problem.contestId));

await mkdir(OUT_DIR, { recursive: true });
const written = [
  await save("user.status", submissions),
  await save("user.rating", rating.result.slice(-RATING_CHANGES)),
  await save("contest.list", contests.result.slice(0, CONTESTS)),
  await save("problemset.problems", pickProblemset(problemset.result, contestIds)),
];

console.log(`Recorded ${status.result.length} submissions (kept ${submissions.length}),`);
console.log(`${rating.result.length} rating changes, ${contests.result.length} contests,`);
console.log(`${problemset.result.problems.length} problems. Wrote:\n${written.join("\n")}`);
