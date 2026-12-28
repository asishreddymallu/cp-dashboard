import { describe, expect, test, vi } from "vitest";
import type { KeyValueStore } from "./browser-store";
import { applyReply, startWatch, stopChecking, STOP_AFTER_MS } from "./verdict-watch";
import { createVerdictWatches } from "./watch-store";

const PRESS = Date.parse("2026-12-28T10:00:00.000Z");

function memoryStore(): KeyValueStore & { entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  };
}

const watching = () =>
  applyReply(
    startWatch("2305C", PRESS, "copied", true),
    { ok: true, handle: "Asish_Uchiha", baseline: 403486266, since: PRESS / 1000, submission: null, saved: false },
    PRESS + 500,
  );

describe("createVerdictWatches", () => {
  test("has no watch until Submit starts one, and hands back the same object until it changes", () => {
    const watches = createVerdictWatches(() => memoryStore(), () => PRESS);
    const watch = watching();

    expect(watches.get("2305C")).toBeNull();
    watches.set("2305C", watch);
    expect(watches.get("2305C")).toBe(watch);
    expect(watches.get("2305C")).toBe(watches.get("2305C"));
  });

  test("tells subscribers about every change, until they leave", () => {
    const watches = createVerdictWatches(() => null);
    const onChange = vi.fn();
    const leave = watches.subscribe(onChange);

    watches.set("2305C", watching());
    leave();
    watches.set("2305C", null);

    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test("keeps a watch that is checking in the tab's storage, and lets an ended one go", () => {
    const store = memoryStore();
    const watches = createVerdictWatches(() => store, () => PRESS);

    watches.set("2305C", watching());
    expect(store.entries.has("cp-watch:2305C")).toBe(true);

    watches.set("2305C", stopChecking(watching()));
    expect(store.entries.has("cp-watch:2305C")).toBe(false);
  });

  test("picks a checking watch back up after a reload, unless its time ran out", () => {
    const store = memoryStore();
    createVerdictWatches(() => store, () => PRESS).set("2305C", watching());

    expect(createVerdictWatches(() => store, () => PRESS + 60_000).get("2305C")).toEqual(watching());
    expect(createVerdictWatches(() => store, () => PRESS + STOP_AFTER_MS).get("2305C")).toBeNull();
  });
});
