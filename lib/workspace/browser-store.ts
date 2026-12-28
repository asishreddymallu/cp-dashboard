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

function isBrowserDraft(value: unknown): value is BrowserDraft {
  if (typeof value !== "object" || value === null) return false;
  const { code, savedAt } = value as Record<string, unknown>;
  return typeof code === "string" && typeof savedAt === "number";
}

/**
 * Storage throws when it is full or turned off in the browser's settings.
 * The copy is only a backup of what the server saves, so the editor carries
 * on without it.
 */
function safely<T>(access: () => T, fallback: T): T {
  try {
    return access();
  } catch (error: unknown) {
    console.warn("[drafts] the browser's storage refused:", error);
    return fallback;
  }
}
