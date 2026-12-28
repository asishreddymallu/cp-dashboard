import { z } from "zod";
import { PROBLEM_ID } from "./problem-id";
import { PENDING_VERDICT } from "./rows";

/*
 * The workspace's verdict watch: what the page sends the watch route
 * (app/api/submissions/watch) and what it answers. Both ends use these
 * schemas, so nothing here is server-only.
 */

/** One check. On the first, at the press of Submit, both marks are null. */
export const watchRequestSchema = z
  .object({
    problemId: z.string().regex(PROBLEM_ID),
    /** The newest submission id on the account at the press: later ones to the problem are yours. */
    baseline: z.number().int().nonnegative().nullable(),
    /** The press, in epoch seconds by the server's clock: matches by time when the first check failed. */
    since: z.number().int().positive().nullable(),
  })
  .refine((request) => request.baseline === null || request.since !== null, {
    message: "A baseline comes with the time of the press.",
  });

export type WatchRequest = z.infer<typeof watchRequestSchema>;

export const watchedSubmissionSchema = z.object({
  id: z.number().int().positive(),
  /** Codeforces' code (OK, WRONG_ANSWER, TESTING…); null while it waits in the queue. */
  verdict: z.string().nullable(),
  passedTestCount: z.number().int().nonnegative(),
  timeMs: z.number().int().nonnegative(),
  memoryKb: z.number().int().nonnegative(),
  /** The submission's page on Codeforces. */
  url: z.url({ protocol: /^https$/ }),
});

export type WatchedSubmission = z.infer<typeof watchedSubmissionSchema>;

export const watchReplySchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    /** The Codeforces handle being watched. */
    handle: z.string(),
    baseline: z.number().int().nonnegative().nullable(),
    since: z.number().int().positive(),
    /** The newest submission to the problem since the press; null until there is one. */
    submission: watchedSubmissionSchema.nullable(),
    /** Its final verdict is saved, so an Accepted already counts as solved. */
    saved: z.boolean(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.string(),
    /** Whether a later check may work: Codeforces was busy, or the connection dropped. */
    retryable: z.boolean(),
    /** The press, when the server got that far, so the next checks can match by time. */
    since: z.number().int().positive().nullable(),
  }),
]);

export type WatchReply = z.infer<typeof watchReplySchema>;

/** A verdict judging won't change: anything but waiting in the queue or being tested. */
export function isFinal({ verdict }: Pick<WatchedSubmission, "verdict">): boolean {
  return verdict !== null && verdict !== PENDING_VERDICT;
}
