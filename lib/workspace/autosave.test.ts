import { describe, expect, test } from "vitest";
import {
  createAutosave,
  draftStorageKey,
  formatSaveState,
  pickDraft,
  pickLanguage,
  timeAgo,
  type SaveState,
} from "./autosave";
import type { SaveResult } from "./drafts";

/** A clock the test moves by hand, with the timers autosave sets on it. */
function fakeTimers() {
  let timers: { fn: () => void; at: number }[] = [];
  let now = 0;
  return {
    setTimer: (fn: () => void, ms: number) => {
      const timer = { fn, at: now + ms };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer: unknown) => {
      timers = timers.filter((t) => t !== timer);
    },
    advance: (ms: number) => {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      timers = timers.filter((t) => t.at > now);
      for (const t of due) t.fn();
    },
  };
}

function autosave(results: SaveResult[] = []) {
  const clock = fakeTimers();
  const saved: string[] = [];
  const states: SaveState[] = [];
  let release: (() => void) | null = null;
  const save = async (code: string): Promise<SaveResult> => {
    saved.push(code);
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return results.shift() ?? { ok: true, savedAt: "2026-12-28T05:00:00.000Z" };
  };
  const drafts = createAutosave({ save, delayMs: 1000, setTimer: clock.setTimer, clearTimer: clock.clearTimer, onState: (s) => states.push(s) });
  const finishSave = async () => {
    release?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { drafts, clock, saved, states, finishSave };
}

describe("createAutosave", () => {
  test("saves a moment after typing stops, once, with the latest code", async () => {
    const { drafts, clock, saved, states, finishSave } = autosave();

    drafts.change("a");
    clock.advance(500);
    drafts.change("ab");
    clock.advance(999);
    expect(saved).toEqual([]);
    clock.advance(1);
    await finishSave();

    expect(saved).toEqual(["ab"]);
    expect(states.at(-1)).toEqual({ kind: "saved", at: Date.parse("2026-12-28T05:00:00.000Z") });
  });

  test("saves right away when asked, without waiting", async () => {
    const { drafts, saved, finishSave } = autosave();

    drafts.change("a");
    void drafts.flush();
    await finishSave();

    expect(saved).toEqual(["a"]);
  });

  test("never runs two saves at once, and saves what came in meanwhile last", async () => {
    const { drafts, saved, finishSave } = autosave();

    drafts.change("a");
    void drafts.flush();
    drafts.change("ab");
    void drafts.flush();
    expect(saved).toEqual(["a"]);
    await finishSave();
    await finishSave();

    expect(saved).toEqual(["a", "ab"]);
  });

  test("says why a save failed, and keeps the code to try again", async () => {
    const { drafts, saved, states, finishSave } = autosave([{ ok: false, error: "Couldn't save the draft." }]);

    drafts.change("a");
    void drafts.flush();
    await finishSave();
    expect(states.at(-1)).toEqual({ kind: "failed", error: "Couldn't save the draft." });

    void drafts.flush();
    await finishSave();
    expect(saved).toEqual(["a", "a"]);
  });

  test("has nothing to save before any change", async () => {
    const { drafts, saved } = autosave();

    await drafts.flush();

    expect(saved).toEqual([]);
  });
});

describe("formatSaveState", () => {
  const AT = Date.parse("2026-12-28T05:00:00Z");

  test.each([
    [{ kind: "idle" }, 0, ""],
    [{ kind: "pending" }, 0, "Saving…"],
    [{ kind: "saving" }, 0, "Saving…"],
    [{ kind: "saved", at: AT }, AT + 2_000, "Draft saved just now"],
    [{ kind: "saved", at: AT }, AT + 12_000, "Draft saved 12 s ago"],
    [{ kind: "saved", at: AT }, AT + 3 * 60_000, "Draft saved 3 min ago"],
    [{ kind: "saved", at: AT }, AT + 2 * 3_600_000, "Draft saved 2 h ago"],
    [{ kind: "saved", at: AT }, AT - 5_000, "Draft saved just now"],
    [{ kind: "failed", error: "Couldn't save the draft." }, 0, "Couldn't save the draft."],
  ] as const)("shows %o at %s as %j", (state, now, text) => {
    expect(formatSaveState(state, now)).toBe(text);
  });
});

describe("pickLanguage", () => {
  test("opens in the language of the newest draft", () => {
    const drafts = {
      cpp: { code: "int main() {}", updatedAt: "2026-12-27T05:00:00Z" },
      python: { code: "print(1)", updatedAt: "2026-12-28T05:00:00Z" },
    };

    expect(pickLanguage(drafts)).toBe("python");
  });

  test("opens in C++ before the first draft", () => {
    expect(pickLanguage({})).toBe("cpp");
  });
});

describe("timeAgo", () => {
  test.each([
    [26 * 3_600_000, "1 day ago"],
    [3 * 86_400_000, "3 days ago"],
  ])("words %i ms as %j", (ms, text) => {
    expect(timeAgo(ms)).toBe(text);
  });
});

describe("pickDraft", () => {
  const server = { code: "server", updatedAt: "2026-12-28T05:00:00Z" };

  test("starts from the saved draft", () => {
    expect(pickDraft({ server, local: null, template: "tmpl" })).toEqual({ code: "server", from: "draft" });
  });

  test("starts from the browser's copy when it's newer: a save that never reached the server", () => {
    expect(pickDraft({ server, local: { code: "local", savedAt: Date.parse("2026-12-28T05:00:09Z") }, template: null })).toEqual({
      code: "local",
      from: "browser",
    });
    expect(pickDraft({ server, local: { code: "old", savedAt: Date.parse("2026-12-28T04:59:00Z") }, template: null })).toEqual({
      code: "server",
      from: "draft",
    });
  });

  test("gives a tie to the browser's copy: it was typed as that draft's save began", () => {
    expect(pickDraft({ server, local: { code: "local", savedAt: Date.parse(server.updatedAt) }, template: null })).toEqual({
      code: "local",
      from: "browser",
    });
  });

  test("starts from the template, or an empty editor, when there's no draft yet", () => {
    expect(pickDraft({ server: null, local: null, template: "tmpl" })).toEqual({ code: "tmpl", from: "template" });
    expect(pickDraft({ server: null, local: null, template: null })).toEqual({ code: "", from: "empty" });
  });
});

describe("draftStorageKey", () => {
  test("keeps one browser copy per problem and language", () => {
    expect(draftStorageKey("1985F", "cpp")).toBe("cp-draft:cf:1985F:cpp");
  });
});
