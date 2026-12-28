import { clearStoredWatch, readStoredWatch, writeStoredWatch, type KeyValueStore } from "./browser-store";
import { resumableWatch, type WatchState } from "./verdict-watch";

/** The workspace's verdict watches, one per problem. */
export interface VerdictWatches {
  /** The problem's watch: the same object until it changes, as useSyncExternalStore needs. */
  get(problemId: string): WatchState | null;
  set(problemId: string, watch: WatchState | null): void;
  subscribe(onChange: () => void): () => void;
}

/**
 * Watches kept outside React: one carries on while you're on another page of
 * the app, and one still checking is kept in the tab's session storage, so a
 * reload picks it up (resumableWatch says which are worth it).
 */
export function createVerdictWatches(
  storage: () => KeyValueStore | null,
  now: () => number = Date.now,
): VerdictWatches {
  const watches = new Map<string, WatchState | null>();
  const listeners = new Set<() => void>();

  return {
    get(problemId) {
      if (!watches.has(problemId)) {
        const store = storage();
        watches.set(problemId, store ? resumableWatch(readStoredWatch(store, problemId), problemId, now()) : null);
      }
      return watches.get(problemId) ?? null;
    },
    set(problemId, watch) {
      watches.set(problemId, watch);
      const store = storage();
      if (store && watch?.phase === "checking") writeStoredWatch(store, problemId, watch);
      else if (store) clearStoredWatch(store, problemId);
      for (const listener of [...listeners]) listener();
    },
    subscribe(onChange) {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
  };
}
