/** Why a request to a JSON route is turned away before it's read. */
export interface Refusal {
  status: 403 | 415;
  error: string;
}

/**
 * A route that acts with the session cookie takes JSON from its own pages
 * only. A cross-site page can't send a JSON body without CORS letting it, and
 * a browser names the page a request came from in Origin; a request without
 * Origin isn't from a cross-site page.
 */
export function checkJsonPost(request: Request): Refusal | null {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) return { status: 415, error: "Send JSON." };
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== new URL(request.url).origin) {
    return { status: 403, error: "Requests come from the dashboard's own pages only." };
  }
  return null;
}
