import { describe, expect, it } from "vitest";
import { READ_PAGE, readAll, type PagedReply } from "./read-all";

/** A table of `count` rows, served a range at a time, recording the ranges asked for. */
function table(count: number) {
  const asked: [number, number][] = [];
  const page = async (from: number, to: number): Promise<PagedReply> => {
    asked.push([from, to]);
    const rows = Array.from({ length: Math.max(0, Math.min(to, count - 1) - from + 1) }, (_, index) => from + index);
    return { data: rows, error: null, status: 200 };
  };
  return { asked, page };
}

describe("readAll", () => {
  it("reads one short page and stops", async () => {
    const { asked, page } = table(3);
    expect((await readAll(page)).data).toEqual([0, 1, 2]);
    expect(asked).toEqual([[0, READ_PAGE - 1]]);
  });

  it("reads page after page until one comes back short", async () => {
    const { asked, page } = table(READ_PAGE + 5);
    const reply = await readAll(page);
    expect((reply.data as number[]).length).toBe(READ_PAGE + 5);
    expect(asked).toEqual([
      [0, READ_PAGE - 1],
      [READ_PAGE, 2 * READ_PAGE - 1],
    ]);
  });

  it("stops at maxRows however big the table is", async () => {
    const { asked, page } = table(5 * READ_PAGE);
    const reply = await readAll(page, 2 * READ_PAGE);
    expect((reply.data as number[]).length).toBe(2 * READ_PAGE);
    expect(asked).toHaveLength(2);
  });

  it("hands back the first error as it came", async () => {
    const refused: PagedReply = { data: null, error: { message: "permission denied" }, status: 401 };
    expect(await readAll(async () => refused)).toBe(refused);
  });
});
