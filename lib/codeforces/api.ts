import { createHash, randomInt } from "node:crypto";
import { z } from "zod";
import { fetchWithTimeout, parseJson, type FetchFn } from "@/lib/probe/run";

export const CF_API_BASE = "https://codeforces.com/api";
/** Identifies the app honestly; the sync never pretends to be a browser. */
export const CF_SYNC_USER_AGENT = "cp-dashboard/0.1 (personal sync)";
/** Codeforces allows one API request every 2 s. */
export const CF_MIN_GAP_MS = 2_000;
export const CF_REQUEST_TIMEOUT_MS = 15_000;
/** Waits before the second and third attempts; there is no fourth. */
const BACKOFF_MS = [2_000, 4_000] as const;
/** An attempt with less time than this left before the deadline isn't worth starting. */
const MIN_ATTEMPT_MS = 1_000;
/** The one FAILED comment that a later retry can fix. */
const CALL_LIMIT = /call limit exceeded/i;
/**
 * A reply longer than this is refused unread. A big round's whole standings,
 * the longest reply the dashboard asks for, are 30-odd MB.
 */
export const MAX_REPLY_CHARS = 64_000_000;

const problemSchema = z.object({
  contestId: z.number().int().optional(),
  /** Set instead of contestId for problems outside contests, e.g. "acmsguru". */
  problemsetName: z.string().optional(),
  index: z.string(),
  name: z.string(),
  rating: z.number().int().optional(),
  /** A problem's points in a round scored by points (CF rules). */
  points: z.number().positive().optional(),
  tags: z.array(z.string()),
});

const problemStatisticsSchema = z.object({
  contestId: z.number().int().optional(),
  index: z.string(),
  solvedCount: z.number().int(),
});

const problemsetSchema = z.object({
  problems: z.array(problemSchema),
  problemStatistics: z.array(problemStatisticsSchema),
});

const submissionSchema = z.object({
  id: z.number().int(),
  contestId: z.number().int().optional(),
  creationTimeSeconds: z.number().int(),
  problem: problemSchema,
  /** CONTESTANT, PRACTICE, VIRTUAL, MANAGER or OUT_OF_COMPETITION. */
  author: z.object({ participantType: z.string() }),
  programmingLanguage: z.string(),
  /** Missing while the submission waits in the queue. */
  verdict: z.string().optional(),
  passedTestCount: z.number().int(),
  timeConsumedMillis: z.number().int(),
  memoryConsumedBytes: z.number().int(),
  /** The tests it was judged on: PRETESTS during a live round, TESTS for the full set. */
  testset: z.string().optional(),
});

const ratingChangeSchema = z.object({
  contestId: z.number().int(),
  contestName: z.string(),
  rank: z.number().int(),
  ratingUpdateTimeSeconds: z.number().int(),
  oldRating: z.number().int(),
  newRating: z.number().int(),
});

const contestSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  /** BEFORE, CODING, PENDING_SYSTEM_TEST, SYSTEM_TEST or FINISHED. */
  phase: z.string(),
  /** How it's scored: CF (points), ICPC (problems, then penalty) or IOI (partial scores). */
  type: z.string().optional(),
  durationSeconds: z.number().int(),
  startTimeSeconds: z.number().int().optional(),
});

/** One party's line in a round's standings. */
const standingsRowSchema = z.object({
  party: z.object({
    members: z.array(z.object({ handle: z.string() })),
    participantType: z.string(),
  }),
  rank: z.number().int(),
  points: z.number(),
  penalty: z.number().int(),
  problemResults: z.array(
    z.object({
      points: z.number(),
      rejectedAttemptCount: z.number().int(),
      /** PRELIMINARY while the round runs on pretests, FINAL after. */
      type: z.string(),
      /** When it was solved, in seconds from the party's start. */
      bestSubmissionTimeSeconds: z.number().int().optional(),
    }),
  ),
});

/** The rows are checked one at a time: a big round has tens of thousands, and only the wanted ones are read. */
const standingsSchema = z.object({
  contest: contestSchema,
  problems: z.array(problemSchema),
  rows: z.array(z.unknown()),
});

const submissionsSchema = z.array(submissionSchema);
const ratingChangesSchema = z.array(ratingChangeSchema);
const contestsSchema = z.array(contestSchema);

const envelopeSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("OK"), result: z.unknown() }),
  z.object({ status: z.literal("FAILED"), comment: z.string() }),
]);

export type CfProblem = z.infer<typeof problemSchema>;
export type CfProblemset = z.infer<typeof problemsetSchema>;
export type CfSubmission = z.infer<typeof submissionSchema>;
export type CfRatingChange = z.infer<typeof ratingChangeSchema>;
export type CfContest = z.infer<typeof contestSchema>;
export type CfStandingsRow = z.infer<typeof standingsRowSchema>;

/** A round's standings as the dashboard keeps them: the round, its problems, and the wanted lines. */
export interface CfStandings {
  contest: CfContest;
  problems: CfProblem[];
  /** The lines of the parties with a wanted handle, in standings order. */
  rows: CfStandingsRow[];
}

const handleSchema = z.string().min(1);
const userInfoSchema = z.array(z.object({ handle: z.string(), rating: z.number().int().optional() }));

export interface CfUserRating {
  handle: string;
  /** Absent for an account that has never been rated. */
  rating?: number;
}

/** Your API key, from Codeforces' settings: some methods (user.friends) need a signed request. */
export interface CodeforcesAuth {
  key: string;
  secret: string;
}

/** A failed API call. `retryable` says whether a later run may succeed where this one didn't. */
export class CodeforcesApiError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "CodeforcesApiError";
    this.retryable = retryable;
  }
}

export interface SubmissionPage {
  /** 1-based position, newest first. */
  from: number;
  count: number;
}

export interface CodeforcesClient {
  problemset(): Promise<CfProblemset>;
  /** Newest first: the whole history, or one page of it. */
  userStatus(handle: string, page?: SubmissionPage): Promise<CfSubmission[]>;
  userRating(handle: string): Promise<CfRatingChange[]>;
  /** Regular contests only, newest first; gym contests are left out. */
  contestList(): Promise<CfContest[]>;
  /**
   * A round's whole standings, as Codeforces now serves a regular round's
   * only (no handle filter, no paging, no key): 7 MB for a Div. 3, several
   * times that for a big Div. 2. Keeps the round, its problems and the lines
   * of the parties with one of `handles` (any case).
   */
  contestStandings(contestId: number, handles: readonly string[]): Promise<CfStandings>;
  /** Your friends' handles: a signed request, so it needs the client's auth. */
  userFriends(): Promise<string[]>;
  /** The handles' ratings, in one request. */
  userInfo(handles: readonly string[]): Promise<CfUserRating[]>;
}

export interface CodeforcesClientOptions {
  fetch?: FetchFn;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Epoch ms by which every request must be over; attempts and retries shrink to fit. */
  deadline?: number;
  /**
   * The moment (epoch ms) this request may start, from the slot the sync,
   * the verdict watch and the standings fetch share (cp_take_api_slot), so
   * together they keep to one request every 2 s.
   */
  reserve?: () => Promise<number>;
  /** For user.friends. */
  auth?: CodeforcesAuth;
}

type Outcome<T> = { ok: true; value: T } | { ok: false; retryable: boolean; message: string };

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * A Codeforces API client for one sync run. Requests start at least 2 s
 * apart; network errors, timeouts, HTTP 429/5xx and "Call limit exceeded"
 * get up to two retries (after 2 s, then 4 s); any other failure ends the
 * call at once.
 */
export function createCodeforcesClient(options: CodeforcesClientOptions = {}): CodeforcesClient {
  const fetchFn = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? wait;
  const deadline = options.deadline ?? Number.POSITIVE_INFINITY;
  let nextStartAt = Number.NEGATIVE_INFINITY;

  async function takeTurn(): Promise<void> {
    let startAt = nextStartAt;
    if (options.reserve) startAt = Math.max(startAt, await options.reserve());
    const delay = startAt - now();
    if (delay > 0) await sleep(delay);
    nextStartAt = now() + CF_MIN_GAP_MS;
  }

  /** Adds apiKey, time and apiSig, as Codeforces' API documentation says to sign a request. */
  function signed(method: string, params: Record<string, string>): Record<string, string> {
    if (!options.auth) {
      throw new CodeforcesApiError(`${method}: needs an API key, and CF_API_KEY or CF_API_SECRET isn't set`, false);
    }
    const all = { ...params, apiKey: options.auth.key, time: String(Math.floor(now() / 1000)) };
    const sorted = Object.entries(all)
      .sort(([a, x], [b, y]) => (a === b ? x.localeCompare(y) : a.localeCompare(b)))
      .map(([name, value]) => `${name}=${value}`)
      .join("&");
    const rand = String(randomInt(100_000, 1_000_000));
    const hash = createHash("sha512").update(`${rand}/${method}?${sorted}#${options.auth.secret}`).digest("hex");
    return { ...all, apiSig: `${rand}${hash}` };
  }

  async function attemptOnce<T>(url: string, schema: z.ZodType<T>, timeoutMs: number): Promise<Outcome<T>> {
    let status: number;
    let body: string;
    try {
      const response = await fetchWithTimeout(fetchFn, url, {
        headers: { "user-agent": CF_SYNC_USER_AGENT },
        timeoutMs,
      });
      status = response.status;
      const length = Number(response.headers.get("content-length"));
      if (length > MAX_REPLY_CHARS) return tooLong();
      body = await response.text();
    } catch (error: unknown) {
      return { ok: false, retryable: true, message: describeFetchError(error, timeoutMs) };
    }
    if (body.length > MAX_REPLY_CHARS) return tooLong();
    return readReply(status, body, schema);
  }

  async function call<T>(method: string, params: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
    const query = new URLSearchParams(params).toString();
    const url = `${CF_API_BASE}/${method}${query ? `?${query}` : ""}`;

    for (let attempt = 1; ; attempt += 1) {
      await takeTurn();
      const timeLeft = deadline - now();
      if (timeLeft < MIN_ATTEMPT_MS) {
        throw new CodeforcesApiError(`${method}: out of time for this run`, true);
      }

      const outcome = await attemptOnce(url, schema, Math.min(CF_REQUEST_TIMEOUT_MS, timeLeft));
      if (outcome.ok) return outcome.value;

      const backoff = BACKOFF_MS[attempt - 1];
      const retryFits = backoff !== undefined && now() + backoff + MIN_ATTEMPT_MS <= deadline;
      if (!outcome.retryable || !retryFits) {
        const attempts = attempt > 1 ? ` (after ${attempt} attempts)` : "";
        throw new CodeforcesApiError(`${method}: ${outcome.message}${attempts}`, outcome.retryable);
      }
      await sleep(backoff);
    }
  }

  return {
    problemset: () => call("problemset.problems", {}, problemsetSchema),
    userStatus: (handle, page) =>
      call(
        "user.status",
        page ? { handle, from: String(page.from), count: String(page.count) } : { handle },
        submissionsSchema,
      ),
    userRating: (handle) => call("user.rating", { handle }, ratingChangesSchema),
    contestList: () => call("contest.list", { gym: "false" }, contestsSchema),
    async contestStandings(contestId, handles) {
      const { contest, problems, rows } = await call("contest.standings", { contestId: String(contestId) }, standingsSchema);
      return { contest, problems, rows: rowsOf(rows, handles) };
    },
    async userFriends() {
      // Signed inside the call, so a missing key fails before anything is sent.
      return call("user.friends", signed("user.friends", { onlyOnline: "false" }), z.array(handleSchema));
    },
    async userInfo(handles) {
      if (handles.length === 0) return [];
      return call("user.info", { handles: handles.join(";") }, userInfoSchema);
    },
  };
}

function tooLong(): { ok: false; retryable: false; message: string } {
  return { ok: false, retryable: false, message: `reply over ${MAX_REPLY_CHARS / 1_000_000} MB, not read` };
}

/**
 * The lines of parties with one of `handles` (handles match whatever their
 * case), checked, in standings order. Only those are checked: the rest of a
 * big round's tens of thousands of lines are passed over unread.
 */
function rowsOf(rows: readonly unknown[], handles: readonly string[]): CfStandingsRow[] {
  const wanted = new Set(handles.map((handle) => handle.toLowerCase()));
  return rows.flatMap((candidate) => {
    const members = (candidate as { party?: { members?: unknown } } | null)?.party?.members;
    const ours =
      Array.isArray(members) &&
      members.some((member) => wanted.has(String((member as { handle?: unknown } | null)?.handle ?? "").toLowerCase()));
    if (!ours) return [];
    const parsed = standingsRowSchema.safeParse(candidate);
    if (!parsed.success) throw new CodeforcesApiError("contest.standings: a line came in an unexpected shape", false);
    return [parsed.data];
  });
}

function readReply<T>(status: number, body: string, schema: z.ZodType<T>): Outcome<T> {
  const serverBusy = status === 429 || status >= 500;
  const envelope = envelopeSchema.safeParse(parseJson(body));
  if (!envelope.success) {
    return { ok: false, retryable: serverBusy, message: `HTTP ${status}, not a Codeforces API reply` };
  }
  if (envelope.data.status === "FAILED") {
    const { comment } = envelope.data;
    return { ok: false, retryable: serverBusy || CALL_LIMIT.test(comment), message: comment };
  }

  const parsed = schema.safeParse(envelope.data.result);
  if (!parsed.success) {
    return { ok: false, retryable: false, message: `unexpected reply shape (${firstIssue(parsed.error)})` };
  }
  return { ok: true, value: parsed.data };
}

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join(".")}: ${issue.message}` : "no details";
}

function describeFetchError(error: unknown, timeoutMs: number): string {
  const isTimeout =
    error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError");
  if (isTimeout) return `no reply within ${Math.round(timeoutMs / 1000)} s`;

  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : "";
  return `network error: ${message}${cause}`;
}
