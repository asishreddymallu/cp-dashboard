import type { FetchFn } from "@/lib/probe/run";

export interface RecordedRequest {
  url: string;
  init: RequestInit | undefined;
}

type Route = (url: string, init?: RequestInit) => Response | undefined;

export type FakeFetch = FetchFn & { calls: RecordedRequest[] };

/** A fetch stand-in that answers from the first matching route and records every call. */
export function fakeFetch(...routes: Route[]): FakeFetch {
  const calls: RecordedRequest[] = [];
  const fetchFn = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    for (const route of routes) {
      const response = route(url, init);
      if (response) return response;
    }
    throw new Error(`fakeFetch: no route for ${url}`);
  };
  return Object.assign(fetchFn, { calls });
}

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export function textResponse(
  body: string,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, { status, headers });
}

/** Headers of the nth recorded call as a plain object. */
export function requestHeaders(fetchFn: FakeFetch, index: number): Record<string, string> {
  return (fetchFn.calls[index]?.init?.headers ?? {}) as Record<string, string>;
}
