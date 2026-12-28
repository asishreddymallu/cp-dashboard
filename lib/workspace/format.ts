import type { TestRun } from "@/lib/run/harness";
import type { Verdict } from "@/lib/run/judge";

/** How a verdict looks. ok and bad also carry a check or a cross, never colour alone. */
export type Tone = "ok" | "bad" | "neutral";

export interface VerdictView {
  tone: Tone;
  label: string;
}

const MS_PER_SECOND = 1000;

/** A time limit as Codeforces shows it: "2 s", "1.5 s". */
export function formatTimeLimit(ms: number): string {
  return `${ms / MS_PER_SECOND} s`;
}

/** A memory limit as Codeforces shows it: "256 MB". */
export function formatMemoryLimit(mb: number): string {
  return `${mb} MB`;
}

/** The problem's name in a statement's title: "F. Final Boss" is "Final Boss". */
export function nameFromTitle(title: string): string {
  return title.replace(/^[A-Z][A-Z0-9]{0,3}\.\s+/, "");
}

const RUN_VERDICTS: Readonly<Record<Verdict, VerdictView>> = {
  passed: { tone: "ok", label: "passed" },
  wrong_answer: { tone: "bad", label: "wrong answer" },
  runtime_error: { tone: "bad", label: "runtime error" },
  time_limit: { tone: "bad", label: "time limit exceeded" },
  output_limit: { tone: "bad", label: "output limit exceeded" },
  ran: { tone: "neutral", label: "ran" },
  not_run: { tone: "neutral", label: "not run" },
};

/** A run's verdict in words after what ran, such as "Sample 2 wrong answer". */
export function runVerdict(subject: string, verdict: Verdict): VerdictView {
  const { tone, label } = RUN_VERDICTS[verdict];
  return { tone, label: `${subject} ${label}` };
}

/** What the signals a crashing solution usually gets mean. */
const SIGNALS: Readonly<Partial<Record<number, string>>> = {
  6: "Aborted",
  8: "Arithmetic error, such as dividing by zero",
  9: "Killed",
  11: "Segmentation fault",
};

/** Why a run ended in a runtime error: "Segmentation fault (signal 11)" or "Exited with code 3". */
export function crashReason(run: Pick<TestRun, "exitCode" | "signal">): string | null {
  if (run.signal !== null) {
    const name = SIGNALS[run.signal];
    return name ? `${name} (signal ${run.signal})` : `Stopped by signal ${run.signal}`;
  }
  if (run.exitCode !== null && run.exitCode !== 0) return `Exited with code ${run.exitCode}`;
  return null;
}

/** Verdicts Codeforces reports with the test they failed on. */
const ON_TEST: Readonly<Partial<Record<string, string>>> = {
  WRONG_ANSWER: "Wrong answer",
  TIME_LIMIT_EXCEEDED: "Time limit exceeded",
  MEMORY_LIMIT_EXCEEDED: "Memory limit exceeded",
  RUNTIME_ERROR: "Runtime error",
  IDLENESS_LIMIT_EXCEEDED: "Idleness limit exceeded",
  PRESENTATION_ERROR: "Presentation error",
};

const WHOLE: Readonly<Partial<Record<string, VerdictView>>> = {
  OK: { tone: "ok", label: "Accepted" },
  COMPILATION_ERROR: { tone: "bad", label: "Compilation error" },
  CHALLENGED: { tone: "bad", label: "Hacked" },
  TESTING: { tone: "neutral", label: "Testing" },
  PARTIAL: { tone: "neutral", label: "Partial" },
  SKIPPED: { tone: "neutral", label: "Skipped" },
};

/**
 * A Codeforces verdict as Codeforces words it, such as "Wrong answer on test
 * 3". During a live round a verdict may be on pretests only: "Pretests
 * passed", "Wrong answer on pretest 3".
 */
export function submissionVerdict(verdict: string, passedTestCount: number | null, pretests = false): VerdictView {
  if (pretests && verdict === "OK") return { tone: "ok", label: "Pretests passed" };
  const whole = WHOLE[verdict];
  if (whole) return whole;
  const onTest = ON_TEST[verdict];
  if (!onTest) return { tone: "bad", label: sentenceCase(verdict) };
  if (passedTestCount === null) return { tone: "bad", label: onTest };
  return { tone: "bad", label: `${onTest} on ${pretests ? "pretest" : "test"} ${passedTestCount + 1}` };
}

/** SECURITY_VIOLATED as "Security violated". */
function sentenceCase(code: string): string {
  const words = code.toLowerCase().replaceAll("_", " ");
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}
