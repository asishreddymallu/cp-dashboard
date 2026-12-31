import { z } from "zod";
import { cloudflareOutcome, detectCloudflareBlock, type HttpSnapshot } from "./cloudflare";
import {
  fetchWithTimeout,
  parseJson,
  previewBody,
  readSnapshot,
  unexpectedResponse,
  type FetchFn,
  type ProbeOutcome,
} from "./run";

/** Your Codeforces handle since the rename of 31 December 2026 (it was Asish_Uchiha). */
export const CF_HANDLE = "MalluAsishReddy";
/** 4A "Watermelon": a stable, always-public problem page. */
export const CF_PROBLEM_URL = "https://codeforces.com/problemset/problem/4/A";
const CF_API_BASE = "https://codeforces.com/api";
const RECENT_SUBMISSIONS = 5;
const STATEMENT_MARKER = 'class="problem-statement"';

const submissionSchema = z.object({
  creationTimeSeconds: z.number(),
  problem: z.object({
    contestId: z.number().optional(),
    index: z.string(),
    name: z.string(),
  }),
  verdict: z.string().optional(),
  programmingLanguage: z.string(),
});

const userStatusSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("OK"), result: z.array(submissionSchema) }),
  z.object({ status: z.literal("FAILED"), comment: z.string() }),
]);

/** Can this server read a problem statement, or does Cloudflare stop it? */
export async function probeCodeforcesProblem(fetchFn: FetchFn = fetch): Promise<ProbeOutcome> {
  const response = await fetchWithTimeout(fetchFn, CF_PROBLEM_URL);
  return summarizeProblemPage(await readSnapshot(response));
}

export function summarizeProblemPage(page: HttpSnapshot): ProbeOutcome {
  const details = {
    url: CF_PROBLEM_URL,
    bodyLength: page.body.length,
    cfRay: page.headers.has("cf-ray"),
  };

  if (page.status === 200 && page.body.includes(STATEMENT_MARKER)) {
    return {
      ok: true,
      verdict: "statement_fetched",
      message: "The problem statement HTML came back to this server.",
      httpStatus: page.status,
      details,
    };
  }

  const block = detectCloudflareBlock(page);
  if (block) return { ...cloudflareOutcome(block, page.status), details };

  return {
    ok: false,
    verdict: "unexpected_page",
    message: `HTTP ${page.status} without a problem statement in the page.`,
    httpStatus: page.status,
    details: { ...details, bodyStart: previewBody(page.body) },
  };
}

/** Does the official API answer user.status for the handle? */
export async function probeCodeforcesApi(fetchFn: FetchFn = fetch): Promise<ProbeOutcome> {
  const query = new URLSearchParams({
    handle: CF_HANDLE,
    from: "1",
    count: String(RECENT_SUBMISSIONS),
  });
  const response = await fetchWithTimeout(fetchFn, `${CF_API_BASE}/user.status?${query}`);
  return summarizeUserStatus(await readSnapshot(response));
}

export function summarizeUserStatus(reply: HttpSnapshot): ProbeOutcome {
  const block = detectCloudflareBlock(reply);
  if (block) return cloudflareOutcome(block, reply.status);

  const parsed = userStatusSchema.safeParse(parseJson(reply.body));
  if (!parsed.success) return unexpectedResponse(reply);

  if (parsed.data.status === "FAILED") {
    return {
      ok: false,
      verdict: "api_failed",
      message: parsed.data.comment,
      httpStatus: reply.status,
    };
  }

  const latest = parsed.data.result.map(describeSubmission);
  return {
    ok: true,
    verdict: "ok",
    message: `Read ${latest.length} recent submissions for ${CF_HANDLE}.`,
    httpStatus: reply.status,
    details: { handle: CF_HANDLE, count: latest.length, latest },
  };
}

function describeSubmission(submission: z.infer<typeof submissionSchema>) {
  const { contestId, index, name } = submission.problem;
  return {
    problem: `${contestId ?? ""}${index} ${name}`,
    // Codeforces omits the verdict while a submission is still being judged.
    verdict: submission.verdict ?? "TESTING",
    language: submission.programmingLanguage,
    submittedAt: new Date(submission.creationTimeSeconds * 1000).toISOString(),
  };
}
