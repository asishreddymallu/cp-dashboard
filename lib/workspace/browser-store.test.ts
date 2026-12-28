import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import {
  clearBrowserDraft,
  clearStoredWatch,
  readBrowserDraft,
  readStoredWatch,
  readVimMode,
  writeBrowserDraft,
  writeStoredWatch,
  writeVimMode,
  type KeyValueStore,
} from "./browser-store";

const KEY = "cp-draft:cf:1985F:cpp";

function memoryStore(entries: Record<string, string> = {}): KeyValueStore & { entries: Map<string, string> } {
  const stored = new Map(Object.entries(entries));
  return {
    entries: stored,
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => void stored.set(key, value),
    removeItem: (key) => void stored.delete(key),
  };
}

const refusing: KeyValueStore = {
  getItem: () => {
    throw new Error("SecurityError: storage is turned off");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => {
    throw new Error("SecurityError: storage is turned off");
  },
};

let consoleWarn: MockInstance<typeof console.warn>;

beforeEach(() => {
  consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  consoleWarn.mockRestore();
});

describe("the browser's copy of a draft", () => {
  test("is kept and read back", () => {
    const store = memoryStore();

    writeBrowserDraft(store, KEY, { code: "int main() {}", savedAt: 1_000 });

    expect(readBrowserDraft(store, KEY)).toEqual({ code: "int main() {}", savedAt: 1_000 });
  });

  test.each(["not json", '{"code":1,"savedAt":2}', "null", '"text"'])("isn't read from %j", (value) => {
    expect(readBrowserDraft(memoryStore({ [KEY]: value }), KEY)).toBeNull();
  });

  test("isn't there before the first change", () => {
    expect(readBrowserDraft(memoryStore(), KEY)).toBeNull();
  });

  test("goes once the server has saved the same code", () => {
    const store = memoryStore();
    writeBrowserDraft(store, KEY, { code: "int main() {}", savedAt: 1_000 });

    clearBrowserDraft(store, KEY, "int main() {}");

    expect(store.entries.has(KEY)).toBe(false);
  });

  test("stays while it holds code the server hasn't saved yet", () => {
    const store = memoryStore();
    writeBrowserDraft(store, KEY, { code: "int main() { return 0; }", savedAt: 2_000 });

    clearBrowserDraft(store, KEY, "int main() {}");

    expect(readBrowserDraft(store, KEY)?.code).toBe("int main() { return 0; }");
  });

  test("is skipped, with a warning, when the browser refuses storage", () => {
    expect(() => writeBrowserDraft(refusing, KEY, { code: "x", savedAt: 1 })).not.toThrow();
    expect(readBrowserDraft(refusing, KEY)).toBeNull();
    expect(() => clearBrowserDraft(refusing, KEY, "x")).not.toThrow();
    expect(consoleWarn).toHaveBeenCalledWith("[drafts] the browser's storage refused:", expect.any(Error));
  });
});

describe("Vim mode", () => {
  test("is off until turned on, and then remembered", () => {
    const store = memoryStore();
    expect(readVimMode(store)).toBe(false);

    writeVimMode(store, true);
    expect(readVimMode(store)).toBe(true);

    writeVimMode(store, false);
    expect(readVimMode(store)).toBe(false);
  });

  test("is off when the browser refuses storage", () => {
    expect(readVimMode(refusing)).toBe(false);
    expect(() => writeVimMode(refusing, true)).not.toThrow();
  });
});

describe("a pending verdict watch", () => {
  test("is kept per problem, read back and cleared", () => {
    const store = memoryStore();

    writeStoredWatch(store, "1985F", { phase: "checking" });
    expect(store.entries.get("cp-watch:1985F")).toBe('{"phase":"checking"}');
    expect(readStoredWatch(store, "1985F")).toEqual({ phase: "checking" });

    clearStoredWatch(store, "1985F");
    expect(readStoredWatch(store, "1985F")).toBeNull();
  });

  test("reads as nothing when it isn't JSON, or the browser refuses storage", () => {
    expect(readStoredWatch(memoryStore({ "cp-watch:1985F": "{not json" }), "1985F")).toBeNull();
    expect(readStoredWatch(refusing, "1985F")).toBeNull();
    expect(() => writeStoredWatch(refusing, "1985F", {})).not.toThrow();
    expect(() => clearStoredWatch(refusing, "1985F")).not.toThrow();
    expect(consoleWarn).toHaveBeenCalledWith("[watch] the browser's storage refused:", expect.any(Error));
  });
});
