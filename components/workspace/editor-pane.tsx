"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CheckIcon, CrossIcon } from "@/components/ui/icons";
import { LANGUAGES, type LanguageId } from "@/lib/run/languages";
import {
  createAutosave,
  draftStorageKey,
  formatSaveState,
  pickDraft,
  type SaveState,
  type ServerDraft,
} from "@/lib/workspace/autosave";
import { clearBrowserDraft, readBrowserDraft, writeBrowserDraft } from "@/lib/workspace/browser-store";
import type { SaveResult } from "@/lib/workspace/drafts";
import { CodeEditor } from "./code-editor";

/** How long after typing stops the draft is saved (decision 5 of the milestone 5 plan). */
const AUTOSAVE_DELAY_MS = 1000;
/** How often "Draft saved 12 s ago" catches up with the clock. */
const TICK_MS = 1000;

/** DESIGN.md's secondary button: 36 px, a border-strong outline, text-coloured words. */
const SMALL_BUTTON =
  "inline-flex h-9 items-center rounded-control border border-border-strong px-3 whitespace-nowrap text-text hover:bg-surface-hover aria-disabled:cursor-wait";

/** What the workspace needs from an open editor. */
export interface EditorControls {
  /** The code in the editor now. */
  code: () => string;
  /** Saves the draft now, if it changed since the last save. */
  flush: () => Promise<void>;
}

export interface EditorPaneProps {
  problemId: string;
  language: LanguageId;
  /** The draft saved for this problem and language, if any. */
  serverDraft: ServerDraft | null;
  /** Your template for the language, if you saved one. */
  template: string | null;
  vimMode: boolean;
  onToggleVim: () => void;
  saveDraft: (input: unknown) => Promise<SaveResult>;
  saveTemplate: (input: unknown) => Promise<SaveResult>;
  /** Called with this editor's controls once it opens, and with null when it closes. Must be stable. */
  onControls: (language: LanguageId, controls: EditorControls | null) => void;
  onRun: () => void;
  onRunCustom: () => void;
  onSubmit: () => void;
}

type TemplateNote = { tone: "ok" | "bad"; text: string } | null;

/**
 * One language's editor: its file tab, how its draft is saving, Save as my
 * template, the Vim switch, and CodeMirror. It renders only in the browser
 * (the workspace loads it with ssr: false), so it can open straight away on
 * the newest code: the browser's copy when it's newer than the saved draft.
 */
export function EditorPane({
  problemId,
  language,
  serverDraft,
  template,
  vimMode,
  onToggleVim,
  saveDraft,
  saveTemplate,
  onControls,
  onRun,
  onRunCustom,
  onSubmit,
}: EditorPaneProps) {
  const hintId = useId();
  const storageKey = draftStorageKey(problemId, language);
  const [opening] = useState(() =>
    pickDraft({ server: serverDraft, local: readBrowserDraft(localStorage, storageKey), template }),
  );
  const [saveState, setSaveState] = useState<SaveState>(() =>
    opening.from === "draft" && serverDraft
      ? { kind: "saved", at: Date.parse(serverDraft.updatedAt) }
      : { kind: "idle" },
  );
  const [autosave] = useState(() =>
    createAutosave({
      save: async (code) => {
        // Stamped with this browser's clock, the one its copy of the draft uses (see pickDraft).
        const result = await saveDraft({ problemId, language, code, editedAt: Date.now() });
        if (result.ok) clearBrowserDraft(localStorage, storageKey, code);
        return result;
      },
      delayMs: AUTOSAVE_DELAY_MS,
      setTimer: (run, ms) => window.setTimeout(run, ms),
      clearTimer: (timer) => window.clearTimeout(timer as number),
      onState: setSaveState,
    }),
  );
  const code = useRef(opening.code);
  // This effect runs again each time a hidden page shows (cacheComponents): resave once only.
  const resaved = useRef(false);
  const [templateNote, setTemplateNote] = useState<TemplateNote>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);

  useEffect(() => {
    onControls(language, { code: () => code.current, flush: autosave.flush });
    // Edits that never reached the server (a closed tab, a lost connection): save them now.
    if (opening.from === "browser" && !resaved.current) {
      resaved.current = true;
      autosave.change(opening.code);
    }

    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") void autosave.flush();
    };
    const flushOnLeave = () => void autosave.flush();
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flushOnLeave);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flushOnLeave);
      void autosave.flush();
      onControls(language, null);
    };
  }, [autosave, language, onControls, opening]);

  function handleChange(text: string) {
    code.current = text;
    writeBrowserDraft(localStorage, storageKey, { code: text, savedAt: Date.now() });
    autosave.change(text);
  }

  async function handleSaveTemplate() {
    if (savingTemplate) return;
    setSavingTemplate(true);
    const result = await saveTemplate({ language, code: code.current });
    setSavingTemplate(false);
    setTemplateNote(
      result.ok
        ? { tone: "ok", text: `New ${LANGUAGES[language].fileName} files start from this` }
        : { tone: "bad", text: result.error },
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-13 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2 text-meta">
        <span className="rounded-chip bg-surface-active px-3 py-1.5 font-mono">{LANGUAGES[language].fileName}</span>
        <SaveStatus state={saveState} />
        <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {templateNote ? <Note note={templateNote} /> : null}
          <button
            type="button"
            onClick={() => void handleSaveTemplate()}
            aria-disabled={savingTemplate}
            className={SMALL_BUTTON}
          >
            Save as my template
          </button>
          <button
            type="button"
            aria-pressed={vimMode}
            onClick={onToggleVim}
            className={`${SMALL_BUTTON} font-mono aria-pressed:bg-surface-active aria-pressed:text-text`}
          >
            Vim
          </button>
        </span>
      </div>
      <div className="min-h-0 flex-1">
        <CodeEditor
          language={language}
          initialCode={opening.code}
          vimMode={vimMode}
          label={`${LANGUAGES[language].fileName}, ${LANGUAGES[language].label}`}
          describedBy={hintId}
          onChange={handleChange}
          onRun={onRun}
          onRunCustom={onRunCustom}
          onSave={() => void autosave.flush()}
          onSubmit={onSubmit}
        />
      </div>
      <p id={hintId} className="sr-only">
        {/* With Vim keys, the first Escape only leaves insert mode. */}
        Control Enter runs the samples, and Control Shift S submits. To leave the editor, press Escape
        {vimMode ? " twice" : ""}, then Tab.
      </p>
    </div>
  );
}

/**
 * "Draft saved 12 s ago", kept current. Screen readers hear only a failed
 * save, not every tick of the clock or every pause in typing.
 */
function SaveStatus({ state }: { state: SaveState }) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const every = setInterval(tick, TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, []);

  const failed = state.kind === "failed";
  return (
    <>
      <span aria-hidden="true" className={failed ? "inline-flex items-center gap-1.5 text-bad" : "text-text-muted"}>
        {failed ? <CrossIcon className="shrink-0" /> : null}
        {now === null ? "" : formatSaveState(state, now)}
      </span>
      <span role="status" className="sr-only">
        {failed ? state.error : ""}
      </span>
    </>
  );
}

function Note({ note }: { note: NonNullable<TemplateNote> }) {
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-1.5 motion-safe:animate-chip-in ${note.tone === "ok" ? "text-ok" : "text-bad"}`}
    >
      {note.tone === "ok" ? <CheckIcon reveal className="shrink-0" /> : <CrossIcon className="shrink-0" />}
      {note.text}
    </span>
  );
}
