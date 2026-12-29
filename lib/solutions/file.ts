import { PROBLEM_ID, problemPageUrl, submissionUrl } from "@/lib/codeforces/problem-id";
import { formatIstDateTime } from "@/lib/date";
import type { LanguageId } from "@/lib/run/languages";

/** Contest ids from here up are Codeforces gym contests. */
const FIRST_GYM_CONTEST = 100_000;
const ID_PARTS = /^(\d+)([A-Z][A-Z0-9]*)$/;
/** Line breaks and other control characters, which would end a header line early. */
const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]+/g;
/** A header's Accepted line, in either language's comments. */
const RECORDED = /^(?:\/\/|#) Accepted: https:\/\/codeforces\.com\/(?:contest|gym)\/\d+\/submission\/(\d+)$/;

const EXTENSIONS: Readonly<Record<LanguageId, string>> = { cpp: "cpp", python: "py" };
const COMMENT: Readonly<Record<LanguageId, string>> = { cpp: "//", python: "#" };
/** Codeforces' names for each language's compilers and interpreters. */
const CODEFORCES_NAMES: Readonly<Record<LanguageId, RegExp>> = {
  cpp: /C\+\+|G\+\+|Clang/i,
  python: /Python|PyPy/i,
};

/** What a solution file says about the problem and the Accepted, then its code. */
export interface SolutionDetails {
  problemId: string;
  name: string;
  rating: number | null;
  tags: readonly string[];
  submissionId: number;
  timeMs: number | null;
  memoryKb: number | null;
  /** The language as Codeforces names it, such as "C++20 (GCC 13-64)". */
  codeforcesLanguage: string;
  /** ISO time of the submission. */
  submittedAt: string;
  language: LanguageId;
  code: string;
}

/**
 * Where a solution goes in the repo: the contest's folder, a file named by
 * the problem's index, such as codeforces/2227/A.cpp. Solving again in the
 * same language overwrites it; git keeps the earlier versions.
 */
export function solutionPath(problemId: string, language: LanguageId): string {
  const match = PROBLEM_ID.test(problemId) ? ID_PARTS.exec(problemId) : null;
  if (!match) throw new Error(`Not a Codeforces problem id: ${problemId}`);
  const contest = Number(match[1]);
  const folder = contest >= FIRST_GYM_CONTEST ? `codeforces/gym/${contest}` : `codeforces/${contest}`;
  return `${folder}/${match[2]}.${EXTENSIONS[language]}`;
}

/** The file committed to the repo: a short header in line comments, a blank line, then the code. */
export function solutionFile(details: SolutionDetails): string {
  const prefix = COMMENT[details.language];
  const rating = details.rating === null ? "Unrated" : `Rating ${details.rating}`;
  const tags = details.tags.length === 0 ? "no tags" : details.tags.map(oneLine).join(", ");
  const usage = [
    details.timeMs === null ? null : `${details.timeMs} ms`,
    details.memoryKb === null ? null : `${details.memoryKb} KB`,
    oneLine(details.codeforcesLanguage),
    `${formatIstDateTime(Date.parse(details.submittedAt))} IST`,
    "as sent from the dashboard",
  ].filter((part) => part !== null);

  const header = [
    `${details.problemId} · ${oneLine(details.name)}`,
    problemPageUrl(details.problemId),
    `${rating} · ${tags}`,
    acceptedLine(details.problemId, details.submissionId),
    usage.join(" · "),
  ].map((line) => `${prefix} ${line}`);

  const code = details.code.endsWith("\n") ? details.code : `${details.code}\n`;
  return `${header.join("\n")}\n\n${code}`;
}

/**
 * The submission whose code a file in the repo holds, from its header; null
 * for a file this dashboard didn't write. A commit whose record was lost is
 * then recorded rather than made again, and an older Accepted never
 * overwrites a newer one.
 */
export function recordedSubmissionId(text: string): number | null {
  for (const line of text.split("\n", 6)) {
    const match = RECORDED.exec(line);
    if (match) return Number(match[1]);
  }
  return null;
}

export function commitMessage(details: Pick<SolutionDetails, "problemId" | "name" | "rating" | "submissionId">): string {
  const rating = details.rating === null ? "" : ` (${details.rating})`;
  return `${details.problemId} ${oneLine(details.name)}${rating}: Accepted, submission ${details.submissionId}`;
}

/** Whether Codeforces judged the submission in the language the workspace sent. */
export function languageMatches(language: LanguageId, codeforcesLanguage: string): boolean {
  return CODEFORCES_NAMES[language].test(codeforcesLanguage);
}

function acceptedLine(problemId: string, submissionId: number): string {
  return `Accepted: ${submissionUrl(problemId, submissionId)}`;
}

function oneLine(text: string): string {
  return text.replace(CONTROL, " ").replace(/ {2,}/g, " ").trim();
}
