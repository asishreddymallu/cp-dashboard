"use client";

import { useId, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { CheckIcon, CrossIcon, SpinnerIcon } from "@/components/ui/icons";
import { VerdictChip } from "@/components/ui/verdict-chip";
import { COMPILE_LIMIT_MS, KEPT_OUTPUT_BYTES, MAX_TESTS, WRITE_LIMIT_BYTES } from "@/lib/run/limits";
import type { TestResult } from "@/lib/run/run-code";
import type { Sample } from "@/lib/statements/capture";
import { crashReason, runVerdict } from "@/lib/workspace/format";
import type { RunView } from "@/lib/workspace/run-view";

export type TestsTab = "samples" | "custom" | "submissions";
export type TabDirection = "left" | "right";

export const TESTS_TABS: readonly { id: TestsTab; label: string }[] = [
  { id: "samples", label: "Samples" },
  { id: "custom", label: "Custom input" },
  { id: "submissions", label: "Submissions" },
];

/** A run's view, with the outputs its tests were compared against when it started. */
export interface TestRunState {
  view: RunView;
  expected: readonly (string | null)[];
}

/** Results arrive one after another, 30 ms apart (craft rules), at most this many steps. */
const STAGGER_MS = 30;
const STAGGER_STEPS = 10;
const KB = 1024;
const MB = 1024 * KB;

const SLIDE: Readonly<Record<TabDirection, string>> = {
  right: "motion-safe:animate-tab-from-right",
  left: "motion-safe:animate-tab-from-left",
};

function tabIndex(tab: TestsTab): number {
  return TESTS_TABS.findIndex((entry) => entry.id === tab);
}

/** The side a tab's content slides in from: the direction you travelled. */
export function tabDirection(from: TestsTab, to: TestsTab): TabDirection {
  return tabIndex(to) > tabIndex(from) ? "right" : "left";
}

/** The tab the arrow keys, Home and End move to, as in any tab list. */
function tabAfterKey(key: string, current: number): number | null {
  const last = TESTS_TABS.length - 1;
  switch (key) {
    case "ArrowRight":
      return current === last ? 0 : current + 1;
    case "ArrowLeft":
      return current === 0 ? last : current - 1;
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

function staggered(index: number): CSSProperties | undefined {
  return index === 0 ? undefined : { animationDelay: `${Math.min(index, STAGGER_STEPS) * STAGGER_MS}ms` };
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

interface TestsPanelProps {
  tab: TestsTab;
  /** The side the shown tab came from; null before the first switch. */
  direction: TabDirection | null;
  onTab: (tab: TestsTab) => void;
  /**
   * What screen readers hear: a run starting, then how it went. One live
   * region that stays put, since the panel's own text is swapped out whole.
   */
  announcement?: string;
  /** The shown tab's content. */
  children: ReactNode;
}

/** The tabs under the editor: Samples, Custom input and Submissions, also on Alt 1, 2 and 3. */
export function TestsPanel({ tab, direction, onTab, announcement = "", children }: TestsPanelProps) {
  const id = useId();

  function moveWithKeys(event: KeyboardEvent<HTMLDivElement>) {
    const next = tabAfterKey(event.key, tabIndex(tab));
    if (next === null) return;
    event.preventDefault();
    onTab(TESTS_TABS[next].id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div className="flex flex-col">
      <div
        role="tablist"
        aria-label="Tests"
        onKeyDown={moveWithKeys}
        className="flex items-center gap-1 border-b border-border-subtle px-4 py-2 text-meta"
      >
        {TESTS_TABS.map((entry, index) => {
          const selected = entry.id === tab;
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`${id}-${entry.id}`}
              aria-selected={selected}
              aria-controls={`${id}-panel`}
              aria-keyshortcuts={`Alt+${index + 1}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onTab(entry.id)}
              className={`rounded-chip px-3 py-1.5 whitespace-nowrap ${
                selected ? "bg-surface-active text-text" : "text-text-muted hover:text-text"
              }`}
            >
              {entry.label}
            </button>
          );
        })}
        <span className="ml-auto hidden text-xs whitespace-nowrap text-text-muted md:inline">Alt 1–3 switches tabs</span>
      </div>
      <div
        key={tab}
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${tab}`}
        tabIndex={0}
        className={`px-4 py-3.5 ${direction ? SLIDE[direction] : ""}`}
      >
        {children}
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

interface SamplesContentProps {
  samples: readonly Sample[];
  /** The last run of the samples, or null before the first. */
  run: TestRunState | null;
  /** The sample whose details show. */
  selected: number;
  onSelect: (index: number) => void;
}

/** The Samples tab: what to do before a run, then each sample's verdict and the details of one. */
export function SamplesContent({ samples, run, selected, onSelect }: SamplesContentProps) {
  if (samples.length === 0) {
    return (
      <p className="text-text-muted">
        No samples yet: they come with the statement. Meanwhile, paste a sample into Custom input with its
        expected output to check your code against it.
      </p>
    );
  }
  const count = Math.min(samples.length, MAX_TESTS);
  if (run === null) {
    return (
      <p className="text-text-muted">
        Run samples (Ctrl Enter) to check your code against {plural(count, "sample")}.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <RunOutcome
        run={run}
        subject={(index) => `Sample ${index + 1}`}
        runningText={`Running ${plural(count, "sample")}…`}
        selected={selected}
        onSelect={onSelect}
      />
      {samples.length > MAX_TESTS ? (
        <p className="text-meta text-text-muted">Only the first {MAX_TESTS} samples run.</p>
      ) : null}
    </div>
  );
}

interface CustomContentProps {
  input: string;
  expected: string;
  onInput: (text: string) => void;
  onExpected: (text: string) => void;
  /** The last run of the custom input, or null before the first. */
  run: TestRunState | null;
  /** True while any run is going. */
  busy: boolean;
  onRun: () => void;
}

/** The Custom input tab: your own input, and an expected output to check it against if you have one. */
export function CustomContent({ input, expected, onInput, onExpected, run, busy, onRun }: CustomContentProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-3">
        <TextField label="Input" value={input} onChange={onInput} />
        <TextField label="Expected output" note="optional" value={expected} onChange={onExpected} />
      </div>
      <div>
        <button
          type="button"
          onClick={onRun}
          aria-disabled={busy}
          aria-keyshortcuts="Control+Shift+Enter"
          className="inline-flex h-9 items-center gap-2 rounded-control border border-border-strong bg-surface px-3.5 font-medium whitespace-nowrap hover:bg-surface-hover aria-disabled:cursor-wait aria-disabled:text-text-muted"
        >
          Run custom input <span className="font-mono text-xs font-normal text-text-muted">Ctrl Shift Enter</span>
        </button>
      </div>
      {run ? (
        <RunOutcome run={run} subject={() => "Custom input"} runningText="Running your input…" selected={0} />
      ) : null}
    </div>
  );
}

interface TextFieldProps {
  label: string;
  note?: string;
  value: string;
  onChange: (text: string) => void;
}

function TextField({ label, note, value, onChange }: TextFieldProps) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1">
      <label htmlFor={id} className="text-xs text-text-muted">
        {label}
        {note ? <span> ({note})</span> : null}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={4}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        className="min-h-24 resize-y rounded-control border border-border-strong bg-surface p-3 font-mono text-meta text-text"
      />
    </div>
  );
}

interface RunOutcomeProps {
  run: TestRunState;
  /** What each test is called: "Sample 2", "Custom input". */
  subject: (index: number) => string;
  runningText: string;
  selected: number;
  /** Lets you pick which test's details show; without it, the first test's do. */
  onSelect?: (index: number) => void;
}

function RunOutcome({ run, subject, runningText, selected, onSelect }: RunOutcomeProps) {
  const { view, expected } = run;
  switch (view.kind) {
    case "running":
      return (
        <p className="flex items-center gap-2 text-accent">
          <SpinnerIcon className="shrink-0" />
          {runningText}
        </p>
      );
    case "failed":
      return (
        <p className="flex items-start gap-2 text-bad">
          <CrossIcon className="mt-0.75 shrink-0" />
          {view.error}
        </p>
      );
    case "compile_error":
      return <CompileError output={view.output} timedOut={view.timedOut} />;
    case "ran":
      return (
        <TestResults
          results={view.results}
          expected={expected}
          subject={subject}
          selected={selected}
          onSelect={onSelect}
        />
      );
  }
}

function CompileError({ output, timedOut }: { output: string; timedOut: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="w-fit">
        <VerdictChip verdict="bad" label={timedOut ? "Compilation took too long" : "Compilation error"} />
      </span>
      {timedOut ? (
        <p className="text-meta text-text-muted">The compiler was stopped after {COMPILE_LIMIT_MS / 1000} s.</p>
      ) : null}
      {output === "" ? null : (
        <pre className="max-h-72 overflow-auto rounded-control border border-border bg-surface p-3 font-mono text-meta text-text-soft">
          {output}
        </pre>
      )}
    </div>
  );
}

interface TestResultsProps {
  results: readonly TestResult[];
  expected: readonly (string | null)[];
  subject: (index: number) => string;
  selected: number;
  onSelect?: (index: number) => void;
}

function TestResults({ results, expected, subject, selected, onSelect }: TestResultsProps) {
  const shown = Math.min(Math.max(selected, 0), results.length - 1);
  const result = results[shown];
  if (!result) return <p className="text-text-muted">The run came back without results. Try again.</p>;
  const single = results.length === 1;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {results.map((entry, index) => {
          const { tone, label } = runVerdict(subject(index), entry.verdict);
          const chip = <VerdictChip verdict={tone} label={label} timeMs={entry.run.ms ?? undefined} celebrate={single} />;
          if (single || !onSelect) return <span key={index}>{chip}</span>;
          return (
            <button
              key={index}
              type="button"
              aria-pressed={index === shown}
              onClick={() => onSelect(index)}
              style={staggered(index)}
              className="rounded-control hover:bg-surface-hover motion-safe:animate-chip-in aria-pressed:bg-surface-active"
            >
              {chip}
            </button>
          );
        })}
      </div>
      {single ? null : <Summary results={results} />}
      <TestDetails result={result} expected={expected[shown] ?? null} />
    </div>
  );
}

/** How the samples went, all together: the moment to celebrate when every one passed. */
function Summary({ results }: { results: readonly TestResult[] }) {
  const passed = results.filter((result) => result.verdict === "passed").length;
  if (passed === results.length) {
    return (
      <p className="flex items-center gap-1.5 font-semibold text-ok motion-safe:animate-chip-in">
        <CheckIcon reveal className="shrink-0" />
        All {results.length} samples passed
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-bad">
      <CrossIcon className="shrink-0" />
      {passed} of {results.length} samples passed
    </p>
  );
}

/** One test's details: why it failed, what was expected, what your code wrote. */
function TestDetails({ result, expected }: { result: TestResult; expected: string | null }) {
  const { verdict, run } = result;
  if (verdict === "not_run") {
    return (
      <p className="text-meta text-text-muted">
        This test didn&apos;t run: the tests before it used up the run&apos;s time.
      </p>
    );
  }
  const reason = verdict === "runtime_error" ? crashReason(run) : null;

  return (
    <div className="flex flex-col gap-3">
      {reason ? <p className="text-meta text-bad">{reason}</p> : null}
      {verdict === "time_limit" && run.ms !== null ? (
        <p className="text-meta text-text-muted">Stopped after {run.ms} ms.</p>
      ) : null}
      {verdict === "output_limit" ? (
        <p className="text-meta text-text-muted">It wrote more than {WRITE_LIMIT_BYTES / MB} MB of output.</p>
      ) : null}
      <div className="flex flex-wrap gap-4">
        {expected === null ? null : <OutputText label="Expected" text={expected} />}
        <OutputText
          label="Your output"
          text={run.stdout}
          note={run.stdoutTruncated ? `cut at ${KEPT_OUTPUT_BYTES / KB} KB` : null}
          wrong={verdict === "wrong_answer"}
        />
      </div>
      {run.stderr === "" ? null : <OutputText label="Error output" text={run.stderr} />}
      {verdict === "wrong_answer" ? (
        <p className="text-meta text-text-muted">
          Outputs are compared word by word. If the problem accepts more than one answer, yours may still be right.
        </p>
      ) : null}
      {verdict === "ran" && expected !== null ? (
        <p className="text-meta text-text-muted">
          Your output is longer than {KEPT_OUTPUT_BYTES / KB} KB, so it couldn&apos;t be compared in full. What was
          kept matches so far.
        </p>
      ) : null}
    </div>
  );
}

interface OutputTextProps {
  label: string;
  text: string;
  note?: string | null;
  wrong?: boolean;
}

function OutputText({ label, text, note = null, wrong = false }: OutputTextProps) {
  return (
    <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1">
      <span className="text-xs text-text-muted">
        {label}
        {note ? `, ${note}` : ""}
      </span>
      <pre
        className={`max-h-60 overflow-auto rounded-control border border-border bg-surface p-3 font-mono text-meta ${
          wrong ? "text-bad" : ""
        }`}
      >
        {text === "" ? <span className="text-text-muted">(nothing)</span> : text}
      </pre>
    </div>
  );
}
