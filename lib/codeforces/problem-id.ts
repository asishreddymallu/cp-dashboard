import { problemUrl, submissionPageUrl, submitUrl } from "./rows";

/** A Codeforces problem id: the contest, then the index, such as 1985F, 4A1 or 102035A. */
export const PROBLEM_ID = /^[0-9]{1,6}[A-Z][A-Z0-9]{0,3}$/;

const CF_HOST = "codeforces.com";

const PROBLEM_PATHS = [
  /^\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)\/?$/,
  /^\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
  /^\/gym\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/,
];

/** An id as people type it: any case, spaces between the parts, "CF" in front or not. */
const TYPED_ID = /^(?:cf\s*)?(\d{1,6})\s*([a-z][a-z0-9]{0,3})$/i;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const ID_PARTS = /^(\d+)([A-Z][A-Z0-9]*)$/;

/**
 * The problem a Codeforces page shows, with its id as cp_problems writes it
 * (contest and index, such as 1985F) and its address without the query.
 * Only https://codeforces.com itself: this is what the capture script sends.
 */
export function problemFromUrl(address: string): { problemId: string; url: string } | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== CF_HOST) return null;
  const problemId = idFromPath(url.pathname);
  return problemId ? { problemId, url: `${url.origin}${url.pathname}` } : null;
}

/**
 * The problem someone means by what they typed or pasted: an id such as
 * "1985F" or "1985 f", or a link to the problem on Codeforces or one of its
 * mirrors, with or without the https://.
 */
export function problemIdFrom(input: string): string | null {
  const text = input.trim();
  const typed = TYPED_ID.exec(text);
  if (typed) return `${typed[1]}${typed[2].toUpperCase()}`;

  let url: URL;
  try {
    url = new URL(HAS_SCHEME.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const onCodeforces = url.hostname === CF_HOST || url.hostname.endsWith(`.${CF_HOST}`);
  return onCodeforces ? idFromPath(url.pathname) : null;
}

function idFromPath(pathname: string): string | null {
  for (const pattern of PROBLEM_PATHS) {
    const match = pattern.exec(pathname);
    if (!match) continue;
    const problemId = `${match[1]}${match[2].toUpperCase()}`;
    return PROBLEM_ID.test(problemId) ? problemId : null;
  }
  return null;
}

/** The problem's page on Codeforces, for an id such as 1985F. */
export function problemPageUrl(problemId: string): string {
  return problemUrl(parts(problemId));
}

/** The page to submit the problem from, with the problem picked. */
export function submitPageUrl(problemId: string): string {
  const { contestId, index } = parts(problemId);
  return submitUrl(contestId, index);
}

/** One of your submissions to the problem, on Codeforces. */
export function submissionUrl(problemId: string, submissionId: number): string {
  return submissionPageUrl(parts(problemId).contestId, submissionId);
}

function parts(problemId: string): { contestId: number; index: string } {
  const match = ID_PARTS.exec(problemId);
  if (!match) throw new Error(`Not a Codeforces problem id: ${problemId}`);
  return { contestId: Number(match[1]), index: match[2] };
}
