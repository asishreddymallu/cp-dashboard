import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { LANGUAGE_IDS, type LanguageId } from "@/lib/run/languages";
import type { SaveResult } from "./drafts";

export type SaveState =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "saved"; at: number }
  | { kind: "failed"; error: string };

export interface AutosaveDeps {
  save: (code: string) => Promise<SaveResult>;
  /** How long after the last keystroke the code is saved. */
  delayMs: number;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  onState: (state: SaveState) => void;
}

export interface Autosave {
  /** The editor's code changed: save it once typing stops. */
  change: (code: string) => void;
  /** Save now: Ctrl+S, and leaving the page. */
  flush: () => Promise<void>;
}

/**
 * Saves the editor's code a moment after typing stops. One save runs at a
 * time; code typed during a save is saved right after it, so the last save
 * is always the newest code. A failed save keeps its code for the next try.
 */
export function createAutosave(deps: AutosaveDeps): Autosave {
  let timer: unknown = null;
  let unsaved: string | null = null;
  let saving = false;

  const cancelTimer = () => {
    if (timer === null) return;
    deps.clearTimer(timer);
    timer = null;
  };

  async function flush(): Promise<void> {
    cancelTimer();
    if (saving || unsaved === null) return;
    const code = unsaved;
    unsaved = null;
    saving = true;
    deps.onState({ kind: "saving" });
    const result = await deps.save(code);
    saving = false;
    if (!result.ok) {
      unsaved ??= code;
      deps.onState({ kind: "failed", error: result.error });
      return;
    }
    deps.onState({ kind: "saved", at: Date.parse(result.savedAt) });
    if (unsaved !== null) await flush();
  }

  return {
    change(code) {
      unsaved = code;
      deps.onState({ kind: "pending" });
      cancelTimer();
      timer = deps.setTimer(() => void flush(), deps.delayMs);
    },
    flush,
  };
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Under this, "just now" reads better than a count of seconds. */
const JUST_NOW_MS = 5 * SECOND_MS;

/** The line beside the editor's tab: "Draft saved 12 s ago", "Saving…", or why a save failed. */
export function formatSaveState(state: SaveState, now: number): string {
  switch (state.kind) {
    case "idle":
      return "";
    case "pending":
    case "saving":
      return "Saving…";
    case "failed":
      return state.error;
    case "saved":
      return `Draft saved ${timeAgo(Math.max(0, now - state.at))}`;
  }
}

/** How long ago something happened, from the milliseconds since: "just now", "12 s ago", "3 h ago". */
export function timeAgo(ms: number): string {
  if (ms < JUST_NOW_MS) return "just now";
  if (ms < MINUTE_MS) return `${Math.floor(ms / SECOND_MS)} s ago`;
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)} min ago`;
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)} h ago`;
  const days = Math.floor(ms / DAY_MS);
  return `${days === 1 ? "1 day" : `${days} days`} ago`;
}

export interface ServerDraft {
  code: string;
  updatedAt: string;
}

/** The copy the editor keeps in the browser on every change, so a crash or a lost connection loses nothing. */
export interface BrowserDraft {
  code: string;
  savedAt: number;
}

export type DraftSource = "browser" | "draft" | "template" | "empty";

/**
 * What the editor opens with: the newer of the browser's copy and the saved
 * draft, else the template. Both carry the browser's clock (saveDraft stamps
 * a draft with the time the browser took its code), and a tie goes to the
 * copy: it can only hold code typed after that draft's save began.
 */
export function pickDraft({
  server,
  local,
  template,
}: {
  server: ServerDraft | null;
  local: BrowserDraft | null;
  template: string | null;
}): { code: string; from: DraftSource } {
  if (local && (!server || local.savedAt >= Date.parse(server.updatedAt))) return { code: local.code, from: "browser" };
  if (server) return { code: server.code, from: "draft" };
  if (template !== null) return { code: template, from: "template" };
  return { code: "", from: "empty" };
}

/** C++ first (docs/SPEC.md). */
const FIRST_LANGUAGE: LanguageId = "cpp";

/** The language the workspace opens in: the one you last saved a draft in, else C++. */
export function pickLanguage(drafts: Partial<Record<LanguageId, ServerDraft>>): LanguageId {
  const newest = LANGUAGE_IDS.reduce<{ language: LanguageId; at: number } | null>((latest, language) => {
    const draft = drafts[language];
    if (!draft) return latest;
    const at = Date.parse(draft.updatedAt);
    return latest === null || at > latest.at ? { language, at } : latest;
  }, null);
  return newest?.language ?? FIRST_LANGUAGE;
}

/** Where the browser keeps its copy of a draft. */
export function draftStorageKey(problemId: string, language: LanguageId): string {
  return `cp-draft:${CF_PLATFORM}:${problemId}:${language}`;
}
