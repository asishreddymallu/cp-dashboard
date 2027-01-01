import "server-only";
import { fetchWithTimeout, parseJson, type FetchFn } from "@/lib/probe/run";
import { sortApiError, type Sorted } from "./errors";
import { unreachable } from "./oauth";

/*
 * One way to call Google's APIs with an access token, for the trial, the
 * Classroom import and the calendar sync: a refusal comes back sorted
 * (errors.ts), always with Google's own words.
 */

export type ApiReply = { ok: true; status: number; body: unknown } | { ok: false; sorted: Sorted };

/** `name` names the API for a setup problem ("Google Calendar API"). */
export type Api = (
  name: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  body?: unknown,
) => Promise<ApiReply>;

export function googleApi(accessToken: string, fetchFn: FetchFn): Api {
  return async (name, method, url, body) => {
    try {
      const response = await fetchWithTimeout(fetchFn, url, {
        method,
        headers: { authorization: `Bearer ${accessToken}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      const parsed = text === "" ? null : parseJson(text);
      return response.ok
        ? { ok: true, status: response.status, body: parsed }
        : { ok: false, sorted: sortApiError(response.status, parsed, name) };
    } catch (error: unknown) {
      const failure = unreachable(error);
      return {
        ok: false,
        sorted: {
          status: "error",
          summary: "Couldn't reach Google.",
          google: { httpStatus: null, status: null, reason: failure.error, message: failure.description ?? "" },
        },
      };
    }
  };
}
