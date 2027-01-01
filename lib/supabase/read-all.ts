/** Supabase answers at most 1,000 rows a request by default. */
export const READ_PAGE = 1000;

/** What a PostgREST read resolves to, as far as paging needs. */
export interface PagedReply {
  data: unknown;
  error: { message?: string } | null;
  status: number;
}

/**
 * Every row a query has, read a page at a time: `page(from, to)` asks for
 * rows from..to (inclusive), as PostgREST's range() does. Stops at the first
 * short page, at an error, or at `maxRows`, so a runaway table can't read forever.
 */
export async function readAll(
  page: (from: number, to: number) => PromiseLike<PagedReply>,
  maxRows = 50 * READ_PAGE,
): Promise<PagedReply> {
  let rows: unknown[] = [];
  for (let from = 0; from < maxRows; from += READ_PAGE) {
    const reply = await page(from, Math.min(from + READ_PAGE, maxRows) - 1);
    if (reply.error || !Array.isArray(reply.data)) return reply;
    rows = [...rows, ...reply.data];
    if (reply.data.length < READ_PAGE) return { ...reply, data: rows };
  }
  return { data: rows, error: null, status: 200 };
}
