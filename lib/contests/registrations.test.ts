import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { saveRegistrations, type Registration } from "./registrations";

const TOKEN = "a-capture-token-long-enough-to-guess-at-never";

function request(body: unknown, authorization: string | null = `Bearer ${TOKEN}`) {
  return { authorization, readBody: vi.fn(async () => (typeof body === "string" || body === null ? body : JSON.stringify(body))) };
}

let saved: Registration[][];
const save = async (registrations: readonly Registration[]) => {
  saved.push([...registrations]);
  return { error: null };
};

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  saved = [];
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("saveRegistrations", () => {
  test("records each round's registration, the last word on a round winning", async () => {
    const result = await saveRegistrations(
      request({
        contests: [
          { contestId: "2301", registered: true },
          { contestId: "2306", registered: false },
          { contestId: "2301", registered: false },
        ],
      }),
      { token: TOKEN, save },
    );

    expect(result).toEqual({ status: 200, body: { ok: true, saved: 2 } });
    expect(saved).toEqual([
      [
        { contestId: "2301", registered: false },
        { contestId: "2306", registered: false },
      ],
    ]);
  });

  test("reads nothing without the right token", async () => {
    const wrong = request({ contests: [] }, "Bearer nope");
    await expect(saveRegistrations(wrong, { token: TOKEN, save })).resolves.toMatchObject({ status: 401 });
    expect(wrong.readBody).not.toHaveBeenCalled();
    await expect(saveRegistrations(request({}), { token: null, save })).resolves.toMatchObject({ status: 503 });
  });

  test.each([
    ["no rounds", { contests: [] }],
    ["a round id that isn't a number", { contests: [{ contestId: "../x", registered: true }] }],
    ["an answer that isn't yes or no", { contests: [{ contestId: "1", registered: "yes" }] }],
    ["more rounds than a page holds", { contests: Array.from({ length: 51 }, (_, i) => ({ contestId: String(i), registered: true })) }],
    ["no JSON", "not json"],
  ])("refuses %s", async (_, body) => {
    await expect(saveRegistrations(request(body), { token: TOKEN, save })).resolves.toMatchObject({ status: 400 });
    expect(saved).toEqual([]);
  });

  test("refuses a body over the limit", async () => {
    await expect(saveRegistrations(request(null), { token: TOKEN, save })).resolves.toMatchObject({ status: 413 });
  });

  test("says it couldn't save, and logs why", async () => {
    const result = await saveRegistrations(request({ contests: [{ contestId: "1", registered: true }] }), {
      token: TOKEN,
      save: async () => ({ error: "permission denied" }),
    });
    expect(result).toEqual({ status: 500, body: { ok: false, error: "Couldn't save the registrations." } });
    expect(consoleError).toHaveBeenCalled();
  });
});
