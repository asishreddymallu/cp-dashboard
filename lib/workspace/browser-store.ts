import type { BrowserDraft } from "./autosave";

/** The parts of localStorage the editor uses; a stand-in in tests. */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const VIM_MODE_KEY = "cp-editor-vim";

/** The browser's copy of a draft, or null when there is none it can read. */
export function readBrowserDraft(store: KeyValueStore, key: string): BrowserDraft | null {
  const text = safely(() => store.getItem(key), null);
  if (text === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Not a copy this editor wrote: there is nothing to restore.
    return null;
  }
  return isBrowserDraft(value) ? { code: value.code, savedAt: value.savedAt } : null;
}

/** Keeps the editor's code in the browser on every change, until the server has it. */
export function writeBrowserDraft(store: KeyValueStore, key: string, draft: BrowserDraft): void {
  safely(() => store.setItem(key, JSON.stringify(draft)), undefined);
}

/** Drops the copy once the server has saved `savedCode`, unless newer code has arrived since. */
export function clearBrowserDraft(store: KeyValueStore, key: string, savedCode: string): void {
  if (readBrowserDraft(store, key)?.code !== savedCode) return;
  safely(() => store.removeItem(key), undefined);
}

/** Whether the editor uses Vim keys: off until turned on. */
export function readVimMode(store: KeyValueStore): boolean {
  return safely(() => store.getItem(VIM_MODE_KEY), null) === "on";
}

export function writeVimMode(store: KeyValueStore, on: boolean): void {
  safely(() => store.setItem(VIM_MODE_KEY, on ? "on" : "off"), undefined);
}

/** The verdict watch the tab had running for a problem (verdict-watch.ts checks it), or null. */
export function readStoredWatch(store: KeyValueStore, problemId: string): unknown {
  const text = safely(() => store.getItem(watchKey(problemId)), null, "watch");
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Keeps a running watch for the tab, so a reload picks it up. */
export function writeStoredWatch(store: KeyValueStore, problemId: string, watch: unknown): void {
  safely(() => store.setItem(watchKey(problemId), JSON.stringify(watch)), undefined, "watch");
}

export function clearStoredWatch(store: KeyValueStore, problemId: string): void {
  safely(() => store.removeItem(watchKey(problemId)), undefined, "watch");
}

function watchKey(problemId: string): string {
  return `cp-watch:${problemId}`;
}

function isBrowserDraft(value: unknown): value is BrowserDraft {
  if (typeof value !== "object" || value === null) return false;
  const { code, savedAt } = value as Record<string, unknown>;
  return typeof code === "string" && typeof savedAt === "number";
}

/**
 * Storage throws when it is full or turned off in the browser's settings.
 * What's kept here only backs up what the server has, so the workspace
 * carries on without it.
 */
function safely<T>(access: () => T, fallback: T, what: "drafts" | "watch" = "drafts"): T {
  try {
    return access();
  } catch (error: unknown) {
    console.warn(`[${what}] the browser's storage refused:`, error);
    return fallback;
  }
}
