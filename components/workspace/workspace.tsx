"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { unstable_isUnrecognizedActionError, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { FADE, GONE, SHOWN } from "@/components/ui/crossfade";
import { BackIcon } from "@/components/ui/icons";
import { submitPageUrl } from "@/lib/codeforces/problem-id";
import { isLanguageId, LANGUAGE_IDS, LANGUAGES, type LanguageId } from "@/lib/run/languages";
import type { RunCodeResult } from "@/lib/run/run-code";
import type { Sample } from "@/lib/statements/capture";
import { pickLanguage, type ServerDraft } from "@/lib/workspace/autosave";
import { readVimMode, writeVimMode } from "@/lib/workspace/browser-store";
import type { SaveResult } from "@/lib/workspace/drafts";
import { copyToClipboard, handOffToUserscript } from "@/lib/workspace/handoff";
import { requestRun } from "@/lib/workspace/run-request";
import {
  announce,
  customTest,
  firstToShow,
  orWhenUnreachable,
  oversized,
  sampleTests,
  toRunView,
  type RunTarget,
  type RunView,
  type TestInput,
} from "@/lib/workspace/run-view";
import { readShortcut, type Shortcut } from "@/lib/workspace/shortcuts";
import { submitRefusal } from "@/lib/workspace/verdict-watch";
import type { EditorControls } from "./editor-pane";
import {
  CustomContent,
  SamplesContent,
  tabDirection,
  TestsPanel,
  type TabDirection,
  type TestRunState,
  type TestsTab,
} from "./tests-panel";
import { useVerdictWatch } from "./use-verdict-watch";
import { VerdictBar } from "./verdict-bar";
import { EditorSkeleton } from "./workspace-states";

/** CodeMirror, its languages and Vim load on their own, behind a skeleton (decision 11). */
const EditorPane = dynamic(() => import("./editor-pane").then((module) => module.EditorPane), {
  ssr: false,
  loading: () => <EditorSkeleton />,
});

/** Tells this page that the Vim setting changed; other tabs hear the "storage" event. */
const VIM_MODE_EVENT = "cp-vim-mode";

function subscribeToVimMode(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(VIM_MODE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(VIM_MODE_EVENT, onChange);
  };
}

const vimModeInBrowser = () => readVimMode(localStorage);
const vimModeOnServer = () => false;

const UNREACHABLE_RUN: RunCodeResult = {
  ok: false,
  error: "The run didn't reach the server. Check your connection and run again.",
};
const UNREACHABLE_DRAFT: SaveResult = { ok: false, error: "Couldn't reach the server. Your code is kept in this browser." };
const UNREACHABLE_TEMPLATE: SaveResult = { ok: false, error: "Couldn't reach the server. Try again." };
/** A deploy gives Server Actions new ids, so an open page's saves stop working until it reloads. */
const STALE_DRAFT: SaveResult = {
  ok: false,
  error: "The dashboard was updated: reload the page to keep saving. Your code is kept in this browser.",
};
const STALE_TEMPLATE: SaveResult = { ok: false, error: "The dashboard was updated: reload the page, then try again." };

function whenStale(result: SaveResult): (error: unknown) => SaveResult | null {
  return (error) => (unstable_isUnrecognizedActionError(error) ? result : null);
}

/** A double-click, or a second press of Submit this soon after the first, does nothing. */
const SUBMIT_GAP_MS = 1_000;

const TAB_SHORTCUTS: Readonly<Partial<Record<Shortcut, TestsTab>>> = {
  "tab-samples": "samples",
  "tab-custom": "custom",
  "tab-submissions": "submissions",
};

/** The Server Actions the workspace calls, passed down from its page. Runs go to the run route instead. */
export interface WorkspaceActions {
  saveDraft: (input: unknown) => Promise<SaveResult>;
  saveTemplate: (input: unknown) => Promise<SaveResult>;
}

export interface WorkspaceProps {
  problemId: string;
  /** The top bar's title block, drawn on the server. */
  heading: ReactNode;
  /** The statement pane, drawn on the server. */
  statement: ReactNode;
  /** The Submissions tab, drawn on the server. */
  submissions: ReactNode;
  samples: readonly Sample[];
  /** The problem's time limit, when the statement gave one: runs may take twice it. */
  timeLimitMs: number | null;
  drafts: Partial<Record<LanguageId, ServerDraft>>;
  templates: Partial<Record<LanguageId, string>>;
  actions: WorkspaceActions;
}

/**
 * The solving workspace (docs/design/workspace.mockup.html): a top bar, the
 * statement on the left, the editor on the right with the tests panel under
 * it. At phone width they stack: statement, editor, tests. Each language you
 * switch to keeps its own editor open, so its code and undo history stay.
 */
export function Workspace({
  problemId,
  heading,
  statement,
  submissions,
  samples,
  timeLimitMs,
  drafts,
  templates,
  actions,
}: WorkspaceProps) {
  const send = useMemo(
    () => ({
      runCode: orWhenUnreachable(requestRun, UNREACHABLE_RUN, "a run"),
      saveDraft: orWhenUnreachable(actions.saveDraft, UNREACHABLE_DRAFT, "saving the draft", whenStale(STALE_DRAFT)),
      saveTemplate: orWhenUnreachable(
        actions.saveTemplate,
        UNREACHABLE_TEMPLATE,
        "saving the template",
        whenStale(STALE_TEMPLATE),
      ),
    }),
    [actions],
  );
  const [language, setLanguage] = useState<LanguageId>(() => pickLanguage(drafts));
  const [opened, setOpened] = useState<readonly LanguageId[]>(() => [language]);
  const [ready, setReady] = useState<ReadonlySet<LanguageId>>(() => new Set());
  const editors = useRef<Partial<Record<LanguageId, EditorControls>>>({});
  const vimMode = useSyncExternalStore(subscribeToVimMode, vimModeInBrowser, vimModeOnServer);
  const [tabs, setTabs] = useState<{ tab: TestsTab; direction: TabDirection | null }>({
    tab: "samples",
    direction: null,
  });
  const [samplesRun, setSamplesRun] = useState<TestRunState | null>(null);
  const [customRun, setCustomRun] = useState<TestRunState | null>(null);
  const [selectedSample, setSelectedSample] = useState(0);
  const [customInput, setCustomInput] = useState("");
  const [customExpected, setCustomExpected] = useState("");
  const [running, setRunning] = useState<RunTarget | null>(null);
  // State lags a render behind: this stops a second run that starts in the same moment.
  const runningNow = useRef(false);
  /** What the tests panel's live region says: a run starting, then how it went. */
  const [announcement, setAnnouncement] = useState("");
  const testsPanel = useRef<HTMLDivElement>(null);
  /** Set when a tab switch takes away the control that had focus, so focus moves to the new tab. */
  const refocusTab = useRef(false);
  /** When Submit last went: a double-click or a second press right after it does nothing. */
  const lastSubmitAt = useRef(Number.NEGATIVE_INFINITY);
  /** Set when the browser blocked the submit tab, so the bar's link to it takes focus and Enter opens it. */
  const focusSubmitLink = useRef(false);
  const submitLink = useCallback((link: HTMLAnchorElement | null) => {
    if (link === null || !focusSubmitLink.current) return;
    focusSubmitLink.current = false;
    link.focus();
  }, []);
  const router = useRouter();
  // A verdict is saved by the time it shows: re-reading the page lists it under Submissions.
  const verdicts = useVerdictWatch(problemId, () => router.refresh());

  const registerEditor = useCallback((id: LanguageId, controls: EditorControls | null) => {
    editors.current = { ...editors.current, [id]: controls ?? undefined };
    setReady((current) => {
      const next = new Set(current);
      if (controls) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const toggleVim = useCallback(() => {
    writeVimMode(localStorage, !readVimMode(localStorage));
    window.dispatchEvent(new Event(VIM_MODE_EVENT));
  }, []);

  function chooseTab(next: TestsTab) {
    // The panel's content remounts on a switch: if focus was in it, it would fall to the page.
    if (next !== tabs.tab && testsPanel.current?.contains(document.activeElement)) refocusTab.current = true;
    setTabs((current) => (current.tab === next ? current : { tab: next, direction: tabDirection(current.tab, next) }));
  }

  useEffect(() => {
    if (!refocusTab.current) return;
    refocusTab.current = false;
    testsPanel.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }, [tabs.tab]);

  function chooseLanguage(value: string) {
    if (!isLanguageId(value)) return;
    setLanguage(value);
    setOpened((current) => (current.includes(value) ? current : [...current, value]));
  }

  async function run(target: RunTarget) {
    if (runningNow.current) return;
    chooseTab(target);
    const tests: TestInput[] = target === "samples" ? sampleTests(samples) : [customTest(customInput, customExpected)];
    const editor = editors.current[language];
    // No samples: the tab says how to add one. No editor yet: it's still loading.
    if (tests.length === 0 || !editor) return;

    const show = (view: RunView) => {
      (target === "samples" ? setSamplesRun : setCustomRun)({ view, expected: tests.map((test) => test.expected) });
      setAnnouncement(announce(target, view, tests.length));
    };
    const code = editor.code();
    // Over a cap, the server would only turn it down: say which, here and now.
    const tooBig = oversized(code, tests, target);
    if (tooBig !== null) {
      show({ kind: "failed", error: tooBig });
      return;
    }
    runningNow.current = true;
    setRunning(target);
    show({ kind: "running" });
    void editor.flush();
    try {
      const view = toRunView(await send.runCode({ language, code, tests, timeLimitMs }));
      show(view);
      if (target === "samples" && view.kind === "ran") setSelectedSample(firstToShow(view.results));
    } finally {
      runningNow.current = false;
      setRunning(null);
    }
  }

  /**
   * Submit (milestone 6): copies the code, offers it to the userscript to
   * fill Codeforces' form, and opens the submit page, all within the press,
   * as the clipboard and a new tab need; then saves the draft and watches for
   * the verdict. Codeforces gets the final click, never this page.
   */
  function submit() {
    const editor = editors.current[language];
    if (!editor) return;
    const pressedAt = Date.now();
    if (pressedAt - lastSubmitAt.current < SUBMIT_GAP_MS) return;
    lastSubmitAt.current = pressedAt;
    const code = editor.code();
    const refusal = submitRefusal(code);
    if (refusal !== null) {
      verdicts.refuse(refusal);
      return;
    }
    const copying = copyToClipboard(code);
    const filled = handOffToUserscript({ problemId, language, code });
    const tab = window.open(submitPageUrl(problemId), "_blank");
    // The Codeforces tab gets no hold on this one (what noopener would do, but this way a blocked tab shows).
    if (tab) tab.opener = null;
    // Firefox lets a page open a tab on a click, not on a key: after Ctrl+Shift+S the bar's link takes focus.
    else focusSubmitLink.current = true;
    const startedAt = verdicts.start(filled ? "filled" : "copied", tab !== null, { language, code });
    void editor.flush();
    void copying.then((copied) => {
      if (!copied && !filled) verdicts.noteHandoff("not_copied", startedAt);
    });
  }

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    const read = readShortcut(event);
    if (read === null) return;
    event.preventDefault();
    // A key held down runs its shortcut once: the repeats are swallowed, not passed on to the browser.
    if (read.repeat) return;
    const { shortcut } = read;
    if (shortcut === "run-samples") void run("samples");
    else if (shortcut === "run-custom") void run("custom");
    else if (shortcut === "submit") submit();
    else if (shortcut === "save") void editors.current[language]?.flush();
    else {
      const tab = TAB_SHORTCUTS[shortcut];
      if (tab) chooseTab(tab);
    }
  });

  useEffect(() => {
    const listen = (event: KeyboardEvent) => onShortcut(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const runningSamples = running === "samples";

  return (
    <div className="flex min-h-svh flex-col lg:h-svh">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-border px-4 py-3.5 md:px-6">
        <Link
          href="/problems"
          aria-label="Back to Problems"
          className="grid size-9 shrink-0 place-items-center rounded-control border border-border-strong hover:bg-surface-hover"
        >
          <BackIcon />
        </Link>
        <div className="min-w-0 flex-[1_1_260px]">{heading}</div>
        {/* At phone width the gaps and padding are a little tighter, so the select and both buttons share a row. */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <label className="flex items-center gap-2 text-meta text-text-muted">
            {/* At phone width the select names itself, so it fits on Run samples' row. */}
            <span className="sr-only sm:not-sr-only">Language</span>
            <select
              value={language}
              onChange={(event) => chooseLanguage(event.target.value)}
              className="h-9 rounded-control border border-border-strong bg-surface px-2.5 text-sm text-text"
            >
              {LANGUAGE_IDS.map((id) => (
                <option key={id} value={id}>
                  {LANGUAGES[id].label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void run("samples")}
            aria-disabled={running !== null || !ready.has(language)}
            aria-keyshortcuts="Control+Enter"
            className="grid h-10 place-items-center rounded-button border border-border-strong bg-surface px-3 font-medium whitespace-nowrap text-text hover:bg-surface-hover aria-disabled:cursor-wait sm:px-4"
          >
            <span
              aria-hidden={runningSamples || undefined}
              className={`col-start-1 row-start-1 ${FADE} ${runningSamples ? GONE : SHOWN}`}
            >
              Run samples{" "}
              <span className="hidden font-mono text-xs font-normal text-text-muted sm:inline">Ctrl Enter</span>
            </span>
            <span
              aria-hidden={!runningSamples || undefined}
              className={`col-start-1 row-start-1 ${FADE} ${runningSamples ? SHOWN : GONE}`}
            >
              Running…
            </span>
          </button>
          <button
            type="button"
            onClick={submit}
            aria-disabled={!ready.has(language)}
            aria-keyshortcuts="Control+Shift+S"
            className="h-10 rounded-button bg-accent px-3.5 font-semibold whitespace-nowrap text-accent-ink aria-disabled:cursor-wait sm:px-4.5"
          >
            Submit <span className="hidden font-mono text-xs font-normal opacity-75 sm:inline">Ctrl Shift S</span>
          </button>
        </div>
      </header>

      {/*
       * The two scrolling areas are `relative`, so the visually hidden labels
       * inside them (absolutely positioned) scroll with them rather than
       * stretching the page past the screen.
       */}
      <main className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        <section
          aria-label="Statement"
          className="relative border-b border-border px-5 py-6 leading-relaxed md:px-7 lg:w-2/5 lg:max-w-150 lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-b-0"
        >
          {statement}
        </section>
        <section aria-label="Editor and tests" className="flex min-w-0 flex-1 flex-col lg:min-h-0">
          <div className="flex h-[70svh] min-h-0 flex-col lg:h-auto lg:flex-1">
            {opened.map((id) => (
              <div key={id} hidden={id !== language} className="flex min-h-0 flex-1 flex-col">
                <EditorPane
                  problemId={problemId}
                  language={id}
                  serverDraft={drafts[id] ?? null}
                  template={templates[id] ?? null}
                  vimMode={vimMode}
                  onToggleVim={toggleVim}
                  saveDraft={send.saveDraft}
                  saveTemplate={send.saveTemplate}
                  onControls={registerEditor}
                  onRun={() => void run("samples")}
                  onRunCustom={() => void run("custom")}
                  onSubmit={submit}
                />
              </div>
            ))}
          </div>
          <div ref={testsPanel} className="relative border-t border-border lg:max-h-[45%] lg:overflow-y-auto">
            <TestsPanel tab={tabs.tab} direction={tabs.direction} onTab={chooseTab} announcement={announcement}>
              {tabs.tab === "samples" ? (
                <SamplesContent
                  samples={samples}
                  run={samplesRun}
                  selected={selectedSample}
                  onSelect={setSelectedSample}
                />
              ) : null}
              {tabs.tab === "custom" ? (
                <CustomContent
                  input={customInput}
                  expected={customExpected}
                  onInput={setCustomInput}
                  onExpected={setCustomExpected}
                  run={customRun}
                  busy={running !== null}
                  onRun={() => void run("custom")}
                />
              ) : null}
              {tabs.tab === "submissions" ? submissions : null}
            </TestsPanel>
          </div>
          <VerdictBar
            watch={verdicts.watch}
            onCheckAgain={verdicts.checkAgain}
            onRetrySave={verdicts.retrySave}
            linkRef={submitLink}
          />
        </section>
      </main>
    </div>
  );
}
