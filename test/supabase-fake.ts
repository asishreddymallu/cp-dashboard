import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fakeFetch, jsonResponse, textResponse, type FakeFetch } from "./fake-fetch";

export type Route = (url: string, init?: RequestInit) => Response | undefined;

/** A real supabase-js client whose PostgREST requests go to `routes` instead of the network. */
export function supabaseWith(...routes: Route[]): { supabase: SupabaseClient; fake: FakeFetch } {
  const fake = fakeFetch(...routes);
  const supabase = createClient("https://abc.supabase.co", "sb_secret_test", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fake(String(input), init) },
  });
  return { supabase, fake };
}

/** Answers `method` requests to one table or view. */
export function on(method: string, table: string, reply: () => Response): Route {
  return (url, init) =>
    (init?.method ?? "GET") === method && new URL(url).pathname === `/rest/v1/${table}`
      ? reply()
      : undefined;
}

/** PostgREST's replies to writes that return nothing. */
export const created = (): Response => textResponse("", 201);
export const noContent = (): Response => new Response(null, { status: 204 });

/** PostgREST's error reply. */
export function refused(message: string, status = 403, code = "42501"): () => Response {
  return () => jsonResponse({ code, details: null, hint: null, message }, status);
}

export interface SentRequest {
  method: string;
  table: string;
  params: URLSearchParams;
  prefer: string;
  body: unknown;
}

/** The nth request the client sent, taken apart. */
export function sent(fake: FakeFetch, index: number): SentRequest {
  const call = fake.calls[index];
  if (!call) throw new Error(`no request #${index}`);
  const url = new URL(call.url);
  const body = call.init?.body;
  return {
    method: call.init?.method ?? "GET",
    table: url.pathname.replace("/rest/v1/", ""),
    params: url.searchParams,
    prefer: new Headers(call.init?.headers).get("prefer") ?? "",
    body: typeof body === "string" && body !== "" ? (JSON.parse(body) as unknown) : undefined,
  };
}
