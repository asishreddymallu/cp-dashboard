"use client";

import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { cpp } from "@codemirror/lang-cpp";
import { python } from "@codemirror/lang-python";
import { HighlightStyle, bracketMatching, indentOnInput, syntaxHighlighting, type LanguageSupport } from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { vim } from "@replit/codemirror-vim";
import { useEffect, useRef } from "react";
import type { LanguageId } from "@/lib/run/languages";
import { readShortcut, type Shortcut } from "@/lib/workspace/shortcuts";

type ShortcutHandlers = Pick<CodeEditorProps, "onRun" | "onRunCustom" | "onSave" | "onSubmit">;

/**
 * The page's shortcuts, read the page's way (lib/workspace/shortcuts.ts) so
 * the editor and the page agree: Caps Lock doesn't turn Submit into Save,
 * and a key held down runs its shortcut once. The tab keys stay the page's.
 */
function runShortcut(event: KeyboardEvent, handlers: ShortcutHandlers): boolean {
  const read = readShortcut(event);
  const handler = read === null ? null : handlerFor(read.shortcut, handlers);
  if (read === null || handler === null) return false;
  event.preventDefault();
  if (!read.repeat) handler();
  return true;
}

function handlerFor(shortcut: Shortcut, handlers: ShortcutHandlers): (() => void) | null {
  switch (shortcut) {
    case "run-samples":
      return handlers.onRun;
    case "run-custom":
      return handlers.onRunCustom;
    case "save":
      return handlers.onSave;
    case "submit":
      return handlers.onSubmit;
    default:
      return null;
  }
}

/** DESIGN.md's syntax colours, from the tokens in globals.css. */
const HIGHLIGHT = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.controlKeyword, tags.modifier, tags.processingInstruction, tags.definitionKeyword],
    color: "var(--color-syntax-keyword)",
  },
  { tag: [tags.typeName, tags.standard(tags.typeName), tags.className], color: "var(--color-syntax-type)" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "var(--color-syntax-number)" },
  { tag: [tags.string, tags.character, tags.special(tags.string)], color: "var(--color-syntax-string)" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--color-syntax-comment)" },
]);

/** The editor surface: bg-editor, the code font with slashed zeros and no ligatures, an amber caret. */
const THEME = EditorView.theme(
  {
    "&": { height: "100%", backgroundColor: "var(--color-bg-editor)", color: "var(--color-text)", fontSize: "13.5px" },
    ".cm-scroller": {
      fontFamily: "var(--font-mono)",
      lineHeight: "1.65",
      fontFeatureSettings: '"zero" 1, "liga" 0, "calt" 0',
      fontVariantLigatures: "none",
    },
    ".cm-content": { caretColor: "var(--color-accent)", padding: "16px 0" },
    ".cm-gutters": { backgroundColor: "var(--color-bg-editor)", color: "var(--color-syntax-comment)", border: "none" },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--color-surface)" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--color-accent)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "var(--color-surface-active)" },
    // The focus ring (craft rules), drawn inside the editor so the pane's edges don't clip it.
    "&.cm-focused": { outline: "1px solid var(--color-accent)", outlineOffset: "-1px" },
  },
  { dark: true },
);

const LANGUAGE_SUPPORT: Record<LanguageId, () => LanguageSupport> = { cpp, python };

export interface CodeEditorProps {
  language: LanguageId;
  /** The code it opens with. A new problem or language mounts a new editor (key it by both). */
  initialCode: string;
  vimMode: boolean;
  /** Its name for screen readers, such as "solution.cpp". */
  label: string;
  /** The id of the text that tells screen readers how to leave it (Esc, then Tab). */
  describedBy?: string;
  onChange: (code: string) => void;
  /** Ctrl+Enter. */
  onRun: () => void;
  /** Ctrl+Shift+Enter. */
  onRunCustom: () => void;
  /** Ctrl+S. */
  onSave: () => void;
  /** Ctrl+Shift+S. */
  onSubmit: () => void;
}

/**
 * CodeMirror 6, set up like a contest editor: line numbers, brackets that
 * close themselves, Tab indents (Esc then Tab leaves the editor), search, and
 * Vim keys when asked for.
 */
export function CodeEditor(props: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const vimSlot = useRef(new Compartment());
  // The first render's props build the editor; later ones reach it through these refs.
  const opening = useRef(props);
  const latest = useRef(props);
  /*
   * The editor's state when its effect last cleaned up. Next keeps a page you
   * leave mounted but hidden (cacheComponents), and React re-runs effects
   * when it shows again: the editor comes back from this, with your code and
   * undo history, not from the code it first opened with.
   */
  const kept = useRef<EditorState | null>(null);

  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const parent = host.current;
    if (!parent) return undefined;
    const { language, initialCode, vimMode, label, describedBy } = opening.current;
    const editor = new EditorView({
      parent,
      state: kept.current ?? EditorState.create({
        doc: initialCode,
        extensions: [
          // Vim's keys must come before the others to win.
          vimSlot.current.of(vimMode ? vim() : []),
          lineNumbers(),
          highlightActiveLineGutter(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          syntaxHighlighting(HIGHLIGHT),
          THEME,
          LANGUAGE_SUPPORT[language](),
          Prec.highest(keymap.of([{ any: (_view, event) => runShortcut(event, latest.current) }])),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) latest.current.onChange(update.state.doc.toString());
          }),
          EditorView.contentAttributes.of(
            describedBy ? { "aria-label": label, "aria-describedby": describedBy } : { "aria-label": label },
          ),
        ],
      }),
    });
    view.current = editor;
    return () => {
      kept.current = editor.state;
      editor.destroy();
      view.current = null;
    };
  }, []);

  const { vimMode } = props;
  useEffect(() => {
    view.current?.dispatch({ effects: vimSlot.current.reconfigure(vimMode ? vim() : []) });
  }, [vimMode]);

  return <div ref={host} className="h-full min-h-90 overflow-hidden" />;
}
