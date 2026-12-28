import { describe, expect, test } from "vitest";
import type { TestRun } from "@/lib/run/harness";
import type { TestResult } from "@/lib/run/run-code";
import { renderHtml, textOf } from "@/test/render";
import { CustomContent, SamplesContent, tabDirection, TestsPanel, type TestRunState } from "./tests-panel";

const noop = () => {};
const RUN: TestRun = { status: "ok", stdout: "3\n", stdoutTruncated: false, stderr: "", exitCode: 0, signal: null, ms: 12 };
const SAMPLES = [
  { input: "1\n", output: "3\n" },
  { input: "2\n", output: "5\n" },
];

function ran(results: TestResult[], expected: (string | null)[] = SAMPLES.map((sample) => sample.output)): TestRunState {
  return { view: { kind: "ran", results }, expected };
}

function samplesTab(run: TestRunState | null, selected = 0, samples = SAMPLES): string {
  return renderHtml(<SamplesContent samples={samples} run={run} selected={selected} onSelect={noop} />);
}

function customTab(run: TestRunState | null): string {
  return renderHtml(
    <CustomContent input="5\n" expected="" onInput={noop} onExpected={noop} run={run} busy={false} onRun={noop} />,
  );
}

/** Every opening tag of `tag` with `attribute`. */
function tags(html: string, tag: string, attribute: string): string[] {
  return [...html.matchAll(new RegExp(`<${tag}[^>]*${attribute}[^>]*>`, "g"))].map((match) => match[0]);
}

describe("TestsPanel", () => {
  const panel = (props: Partial<Parameters<typeof TestsPanel>[0]> = {}) =>
    renderHtml(
      <TestsPanel tab="custom" direction={null} onTab={noop} {...props}>
        content
      </TestsPanel>,
    );

  test("marks the shown tab selected and keeps the others out of the tab order", () => {
    const tabs = tags(panel(), "button", 'role="tab"');

    expect(tabs.map((tab) => tab.includes('aria-selected="true"'))).toEqual([false, true, false]);
    expect(tabs.map((tab) => tab.match(/tabindex="(-?\d)"/i)?.[1])).toEqual(["-1", "0", "-1"]);
  });

  test("gives each tab its Alt shortcut", () => {
    const shortcuts = tags(panel(), "button", 'role="tab"').map((tab) => tab.match(/aria-keyshortcuts="([^"]+)"/)?.[1]);

    expect(shortcuts).toEqual(["Alt+1", "Alt+2", "Alt+3"]);
  });

  test("labels the panel with its tab", () => {
    const html = panel();
    const selectedId = tags(html, "button", 'aria-selected="true"')[0]?.match(/id="([^"]+)"/)?.[1];

    expect(html).toContain(`role="tabpanel"`);
    expect(html).toContain(`aria-labelledby="${selectedId}"`);
  });

  test("slides the content in from the side it came from, when motion is allowed", () => {
    expect(panel({ direction: "right" })).toContain("motion-safe:animate-tab-from-right");
    expect(panel({ direction: "left" })).toContain("motion-safe:animate-tab-from-left");
    expect(panel()).not.toContain("animate-tab-from");
  });

  test("tells screen readers how a run went from one live region outside the swapped content", () => {
    const html = panel({ announcement: "1 of 2 samples passed" });

    expect(html).toContain('<p role="status" class="sr-only">1 of 2 samples passed</p>');
    expect(html.match(/role="status"/g)).toHaveLength(1);
  });
});

describe("tabDirection", () => {
  test("is right towards a later tab and left towards an earlier one", () => {
    expect(tabDirection("samples", "submissions")).toBe("right");
    expect(tabDirection("submissions", "custom")).toBe("left");
  });
});

describe("SamplesContent", () => {
  test("says where samples come from when there are none", () => {
    expect(textOf(samplesTab(null, 0, []))).toContain("No samples yet: they come with the statement.");
  });

  test("says what Run samples will do before the first run", () => {
    expect(textOf(samplesTab(null))).toBe("Run samples (Ctrl Enter) to check your code against 2 samples.");
  });

  test("shows a run in progress in words, with the spinner", () => {
    const html = samplesTab({ view: { kind: "running" }, expected: [] });

    expect(textOf(html)).toBe("Running 2 samples…");
    expect(html).toContain('data-icon="spinner"');
  });

  test("celebrates when every sample passed", () => {
    const html = samplesTab(ran([{ verdict: "passed", run: RUN }, { verdict: "passed", run: { ...RUN, stdout: "5\n" } }]));

    expect(textOf(html)).toContain("All 2 samples passed");
    expect(html).toContain("motion-safe:animate-check-reveal");
  });

  test("gives one sample only its own verdict, with no 'All 1 samples' line", () => {
    const html = samplesTab(ran([{ verdict: "passed", run: RUN }], ["3\n"]), 0, SAMPLES.slice(0, 1));

    expect(textOf(html)).toContain("Sample 1 passed");
    expect(textOf(html)).not.toContain("samples passed");
  });

  test("shows each sample's verdict as a button that picks whose details show", () => {
    const html = samplesTab(
      ran([{ verdict: "passed", run: RUN }, { verdict: "wrong_answer", run: { ...RUN, stdout: "4\n" } }]),
      1,
    );
    const chips = tags(html, "button", "aria-pressed");

    expect(chips.map((chip) => chip.includes('aria-pressed="true"'))).toEqual([false, true]);
    expect(textOf(html)).toContain("Sample 1 passed 12 msSample 2 wrong answer 12 ms");
    expect(textOf(html)).toContain("1 of 2 samples passed");
  });

  test("puts what was expected beside what the code wrote, and why a mismatch may still be fine", () => {
    const html = samplesTab(
      ran([{ verdict: "passed", run: RUN }, { verdict: "wrong_answer", run: { ...RUN, stdout: "4\n" } }]),
      1,
    );

    expect(textOf(html)).toContain("Expected5\n");
    expect(textOf(html)).toContain("Your output4\n");
    expect(textOf(html)).toContain("If the problem accepts more than one answer, yours may still be right.");
  });

  test("says why a crashed sample stopped, with its error output", () => {
    const crashed: TestResult = {
      verdict: "runtime_error",
      run: { ...RUN, status: "runtime_error", stdout: "", stderr: "terminate called", exitCode: null, signal: 6 },
    };

    const text = textOf(samplesTab(ran([crashed, { verdict: "passed", run: RUN }])));

    expect(text).toContain("Aborted (signal 6)");
    expect(text).toContain("Your output(nothing)");
    expect(text).toContain("Error outputterminate called");
  });

  test("says when a sample ran out of time, wrote too much, or had its output cut", () => {
    const slow: TestResult = { verdict: "time_limit", run: { ...RUN, status: "time_limit", ms: 4000 } };
    const loud: TestResult = { verdict: "output_limit", run: { ...RUN, status: "output_limit", stdoutTruncated: true } };

    expect(textOf(samplesTab(ran([slow, loud]), 0))).toContain("Stopped after 4000 ms.");
    expect(textOf(samplesTab(ran([slow, loud]), 1))).toContain("It wrote more than 4 MB of output.");
    expect(textOf(samplesTab(ran([slow, loud]), 1))).toContain("Your output, cut at 64 KB");
  });

  test("explains a sample that didn't run", () => {
    const skipped: TestResult = { verdict: "not_run", run: { ...RUN, status: "skipped", ms: null } };

    expect(textOf(samplesTab(ran([{ verdict: "passed", run: RUN }, skipped]), 1))).toContain(
      "This test didn't run: the tests before it used up the run's time.",
    );
  });

  test("shows the compiler's complaint when the code doesn't compile", () => {
    const html = samplesTab({
      view: { kind: "compile_error", output: "solution.cpp:3: error: expected ';'", timedOut: false },
      expected: [],
    });

    expect(textOf(html)).toBe("Compilation errorsolution.cpp:3: error: expected ';'");
  });

  test("says when the compiler ran out of time", () => {
    const html = samplesTab({ view: { kind: "compile_error", output: "", timedOut: true }, expected: [] });

    expect(textOf(html)).toBe("Compilation took too longThe compiler was stopped after 30 s.");
  });

  test("says why a run couldn't happen", () => {
    const html = samplesTab({ view: { kind: "failed", error: "The run didn't finish. Try again." }, expected: [] });

    expect(html).toContain('data-icon="cross"');
    expect(textOf(html)).toBe("The run didn't finish. Try again.");
  });

  test("says when output too long to compare in full still matches as far as it was kept", () => {
    const long: TestResult = { verdict: "ran", run: { ...RUN, stdoutTruncated: true } };

    expect(textOf(samplesTab(ran([long, { verdict: "passed", run: RUN }]), 0))).toContain(
      "Your output is longer than 64 KB, so it couldn't be compared in full.",
    );
  });

  test("says that only the first ten samples run", () => {
    const twelve = Array.from({ length: 12 }, (_, index) => ({ input: `${index}`, output: `${index}` }));

    expect(textOf(samplesTab(null, 0, twelve))).toContain("against 10 samples");
    expect(textOf(samplesTab(ran([{ verdict: "passed", run: RUN }], ["0"]), 0, twelve))).toContain(
      "Only the first 10 samples run.",
    );
  });
});

describe("CustomContent", () => {
  test("labels the input and the optional expected output", () => {
    const html = customTab(null);
    const labels = [...html.matchAll(/<label for="([^"]+)"[^>]*>([\s\S]*?)<\/label>/g)];

    expect(labels.map((label) => textOf(label[2] ?? ""))).toEqual(["Input", "Expected output (optional)"]);
    for (const [, id] of labels) expect(html).toContain(`<textarea id="${id}"`);
  });

  test("offers Run custom input with its shortcut", () => {
    const html = customTab(null);

    expect(html).toContain('aria-keyshortcuts="Control+Shift+Enter"');
    expect(textOf(html)).toContain("Run custom input Ctrl Shift Enter");
  });

  test("shows what the code wrote for an input with nothing to compare against", () => {
    const html = customTab(ran([{ verdict: "ran", run: RUN }], [null]));

    expect(textOf(html)).toContain("Custom input ran 12 ms");
    expect(textOf(html)).toContain("Your output3\n");
    expect(textOf(html)).not.toContain("Expected5");
    expect(html).not.toContain("aria-pressed");
  });

  test("celebrates a custom input that matched its expected output", () => {
    const html = customTab(ran([{ verdict: "passed", run: RUN }], ["3\n"]));

    expect(textOf(html)).toContain("Custom input passed 12 ms");
    expect(html).toContain("motion-safe:animate-check-reveal");
  });
});
