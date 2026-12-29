import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { loadUpsolveQueue } from "./load";

const ROW = {
  problem_id: "2227A",
  name: "Lucky Tickets",
  rating: 1000,
  wrong_attempts: 2,
  last_verdict: "TIME_LIMIT_EXCEEDED",
  last_attempt_at: "2026-12-27T10:00:00+00:00",
  source: "practice",
  contest_name: null,
};

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("loadUpsolveQueue", () => {
  test("reads the queue, newest attempt first", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "cp_upsolve_queue", () => jsonResponse([ROW])));

    await expect(loadUpsolveQueue(supabase)).resolves.toEqual({
      ok: true,
      items: [
        {
          problemId: "2227A",
          name: "Lucky Tickets",
          rating: 1000,
          wrongAttempts: 2,
          lastVerdict: "TIME_LIMIT_EXCEEDED",
          lastAttemptAt: ROW.last_attempt_at,
          source: "practice",
          contestName: null,
        },
      ],
    });
    const { params } = sent(fake, 0);
    expect([params.get("platform"), params.get("order"), params.get("limit")]).toEqual([
      "eq.cf",
      "last_attempt_at.desc",
      "200",
    ]);
  });

  test("reads a problem opened in a round and never submitted, with the round's name", async () => {
    const opened = { ...ROW, wrong_attempts: 0, last_verdict: null, source: "contest", contest_name: "Hello 2027" };
    const { supabase } = supabaseWith(on("GET", "cp_upsolve_queue", () => jsonResponse([opened])));

    await expect(loadUpsolveQueue(supabase)).resolves.toMatchObject({
      ok: true,
      items: [{ wrongAttempts: 0, lastVerdict: null, source: "contest", contestName: "Hello 2027" }],
    });
  });

  test("leaves out problems outside contests, which the workspace can't open", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_upsolve_queue", () => jsonResponse([{ ...ROW, problem_id: "acmsguru-100" }, ROW])),
    );
    const load = await loadUpsolveQueue(supabase);
    expect(load.ok && load.items.map((item) => item.problemId)).toEqual(["2227A"]);
  });

  test("says why when it can't be read, and logs it", async () => {
    const { supabase } = supabaseWith(on("GET", "cp_upsolve_queue", refused("relation does not exist", 404, "42P01")));

    await expect(loadUpsolveQueue(supabase)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the upsolve queue: relation does not exist",
    });
    expect(consoleError).toHaveBeenCalled();
  });

  test("says when the rows come back in a shape it can't use", async () => {
    const { supabase } = supabaseWith(on("GET", "cp_upsolve_queue", () => jsonResponse([{ ...ROW, rating: "high" }])));
    await expect(loadUpsolveQueue(supabase)).resolves.toMatchObject({ ok: false });
  });
});
