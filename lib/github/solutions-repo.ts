import "server-only";
import { z } from "zod";
import { parseJson, type FetchFn } from "@/lib/probe/run";

const API_BASE = "https://api.github.com";
const API_VERSION = "2022-11-28";
/** A Vercel function waits on GitHub for at most this long a request. */
export const GITHUB_TIMEOUT_MS = 10_000;
const USER_AGENT = "cp-dashboard (solutions)";
const MAX_REASON_LENGTH = 160;
/** Recent commits to a file searched for the one that saved a submission. */
const COMMITS_SEARCHED = 20;

export interface RepoFile {
  /** The blob sha, which GitHub needs to overwrite the file. */
  sha: string;
  text: string;
}

export interface Commit {
  sha: string;
  /** The commit's page on GitHub. */
  url: string;
}

/** The solutions repo, through GitHub's contents API. Calls go one at a time, as GitHub asks. */
export interface SolutionsRepo {
  /** The file at `path`, or null when there's none yet. */
  readFile(path: string): Promise<RepoFile | null>;
  /** Creates or overwrites the file in one commit; `replacing` is the blob sha it overwrites. */
  writeFile(path: string, text: string, message: string, replacing: string | null): Promise<Commit>;
  /**
   * The newest of the file's recent commits whose message names the
   * submission (commitMessage in lib/solutions/file.ts ends "submission <id>"),
   * or null when none does.
   */
  findCommit(path: string, submissionId: number): Promise<Commit | null>;
  /** Whether the repo is private: solutions are never committed to a public one. */
  isPrivate(): Promise<boolean>;
}

/** A failed GitHub call. `retryable` says whether a later try may succeed where this one didn't. */
export class GitHubApiError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "GitHubApiError";
    this.retryable = retryable;
  }
}

export interface SolutionsRepoOptions {
  token: string;
  owner: string;
  repo: string;
  fetch?: FetchFn;
}

const fileSchema = z.object({
  type: z.literal("file"),
  sha: z.string().regex(/^[0-9a-f]{40}$/),
  encoding: z.literal("base64"),
  content: z.string(),
});
const writeSchema = z.object({
  commit: z.object({ sha: z.string().regex(/^[0-9a-f]{40}$/), html_url: z.url() }),
});
const commitsSchema = z.array(
  z.object({
    sha: z.string().regex(/^[0-9a-f]{40}$/),
    html_url: z.url(),
    commit: z.object({ message: z.string() }),
  }),
);
const repoSchema = z.object({ private: z.boolean() });
const messageSchema = z.object({ message: z.string() });

export function createSolutionsRepo(options: SolutionsRepoOptions): SolutionsRepo {
  const fetchFn = options.fetch ?? fetch;
  const repoName = `${options.owner}/${options.repo}`;

  const repoUrl = `${API_BASE}/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repo)}`;

  /**
   * One call to the repo's API at `endpoint`, after /repos/owner/name (the
   * repo itself when empty). GET's 404 is an answer, not a failure.
   */
  async function call(method: "GET" | "PUT", endpoint: string, body?: object): Promise<{ status: number; data: unknown }> {
    const url = endpoint === "" ? repoUrl : `${repoUrl}/${endpoint}`;
    let response: Response;
    try {
      response = await fetchFn(url, {
        method,
        headers: {
          authorization: `Bearer ${options.token}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": API_VERSION,
          "user-agent": USER_AGENT,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      });
    } catch (error: unknown) {
      throw new GitHubApiError(describeFetchError(error), true);
    }
    const data = parseJson(await response.text().catch(() => ""));
    if (response.ok || (method === "GET" && response.status === 404)) return { status: response.status, data };
    throw failure(response, data);
  }

  function failure(response: Response, data: unknown): GitHubApiError {
    const { status } = response;
    const said = messageSchema.safeParse(data);
    const reason = said.success ? `: ${short(said.data.message, options.token)}` : "";
    // A secondary rate limit is a 403 (or 429) with retry-after, or with the words in its message.
    const rateLimited =
      status === 429 ||
      response.headers.get("x-ratelimit-remaining") === "0" ||
      (status === 403 && (response.headers.has("retry-after") || (said.success && /rate limit/i.test(said.data.message))));
    if (rateLimited) return new GitHubApiError(`GitHub's rate limit is used up for now (HTTP ${status})`, true);
    if (status === 401) {
      return new GitHubApiError(`GitHub refused GITHUB_SOLUTIONS_TOKEN (HTTP 401): it may have expired${reason}`, false);
    }
    if (status === 403) {
      return new GitHubApiError(`The token can't write to ${repoName}: it needs Contents read and write (HTTP 403)${reason}`, false);
    }
    if (status === 404) return notFound();
    if (status === 409 || status === 422) {
      return new GitHubApiError(`The file changed while saving (HTTP ${status})${reason}`, true);
    }
    return new GitHubApiError(`GitHub failed (HTTP ${status})${reason}`, status >= 500);
  }

  return {
    async readFile(path) {
      const { status, data } = await call("GET", `contents/${encodePath(path)}`);
      if (status === 404) return null;
      if (Array.isArray(data)) throw new GitHubApiError(`${path} in ${repoName} isn't a file`, false);
      const file = fileSchema.safeParse(data);
      if (!file.success) throw new GitHubApiError(`GitHub sent an unexpected reply for ${path}`, false);
      return { sha: file.data.sha, text: Buffer.from(file.data.content.replace(/\s/g, ""), "base64").toString("utf8") };
    },

    async writeFile(path, text, message, replacing) {
      const body = {
        message,
        content: Buffer.from(text, "utf8").toString("base64"),
        ...(replacing === null ? {} : { sha: replacing }),
      };
      const { data } = await call("PUT", `contents/${encodePath(path)}`, body);
      const written = writeSchema.safeParse(data);
      if (!written.success) throw new GitHubApiError(`GitHub sent an unexpected reply for ${path}`, false);
      return { sha: written.data.commit.sha, url: written.data.commit.html_url };
    },

    async findCommit(path, submissionId) {
      const query = new URLSearchParams({ path, per_page: String(COMMITS_SEARCHED) });
      const { status, data } = await call("GET", `commits?${query.toString()}`);
      if (status === 404) throw notFound();
      const commits = commitsSchema.safeParse(data);
      if (!commits.success) {
        throw new GitHubApiError(`GitHub sent an unexpected reply for the commits to ${path}`, false);
      }
      const ending = `submission ${submissionId}`;
      const found = commits.data.find(({ commit }) => (commit.message.split("\n", 1)[0] ?? "").trimEnd().endsWith(ending));
      return found ? { sha: found.sha, url: found.html_url } : null;
    },

    async isPrivate() {
      const { status, data } = await call("GET", "");
      if (status === 404) throw notFound();
      const repo = repoSchema.safeParse(data);
      if (!repo.success) throw new GitHubApiError(`GitHub sent an unexpected reply for ${repoName}`, false);
      return repo.data.private;
    },
  };

  function notFound(): GitHubApiError {
    return new GitHubApiError(`${repoName} wasn't found, or the token can't see it (HTTP 404)`, false);
  }
}

/** Each part of the path escaped, the slashes between them kept. */
function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/** GitHub's reason, on one line, short, and never holding the token. */
function short(message: string, token: string): string {
  const line = message.replaceAll(token, "[token]").replace(/\s+/g, " ").trim();
  return line.length <= MAX_REASON_LENGTH ? line : `${line.slice(0, MAX_REASON_LENGTH - 1)}…`;
}

function describeFetchError(error: unknown): string {
  const isTimeout =
    error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError");
  if (isTimeout) return `GitHub didn't answer within ${GITHUB_TIMEOUT_MS / 1000} s`;
  const message = error instanceof Error ? error.message : String(error);
  return `Couldn't reach GitHub: ${message}`;
}
