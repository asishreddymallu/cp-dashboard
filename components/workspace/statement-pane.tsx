import "server-only";
import type { Sample, SectionKind } from "@/lib/statements/capture";
import { cleanSectionHtml } from "@/lib/statements/clean";
import { renderMath } from "@/lib/statements/math";
import type { WorkspaceStatement } from "@/lib/workspace/load";
import { CopyButton } from "./copy-button";
import { RefreshOnFocus } from "./refresh-on-focus";

/** DESIGN.md's uppercase labels: 12 px/600 with 0.06em tracking. */
const LABEL = "text-xs font-semibold tracking-[0.06em] text-text-muted uppercase";

/** Headings for sections the page gave none. */
const SECTION_TITLES: Readonly<Record<SectionKind, string | null>> = {
  legend: null,
  input: "Input",
  output: "Output",
  interaction: "Interaction",
  note: "Note",
  other: null,
};

interface StatementPaneProps {
  /** Null until the capture script sends the problem's page. */
  statement: WorkspaceStatement | null;
  /** The problem on Codeforces, opened in a new tab. */
  codeforcesUrl: string;
}

/**
 * The statement as captured from Codeforces, drawn on the server: its HTML is
 * cleaned again here, so only plain formatting ever reaches the page, then
 * KaTeX draws its TeX. Then the samples, each with copy buttons.
 */
export function StatementPane({ statement, codeforcesUrl }: StatementPaneProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className={LABEL}>Statement</h2>
        <a
          href={codeforcesUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-meta whitespace-nowrap text-text-muted hover:text-accent"
        >
          Open on Codeforces <span aria-hidden="true">↗</span>
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
      {statement ? <StatementBody statement={statement} /> : <NotCapturedYet />}
    </div>
  );
}

function StatementBody({ statement }: { statement: WorkspaceStatement }) {
  return (
    <>
      {statement.sections.map((section, index) => {
        const title = section.title ?? SECTION_TITLES[section.kind];
        return (
          <section key={index} className="flex flex-col gap-1.5">
            {title ? <h3 className={LABEL}>{title}</h3> : null}
            <div
              className={section.kind === "legend" ? "statement" : "statement text-text-soft"}
              dangerouslySetInnerHTML={{ __html: renderMath(cleanSectionHtml(section.html)) }}
            />
          </section>
        );
      })}
      {statement.samples.map((sample, index) => (
        <SampleTest key={index} sample={sample} number={index + 1} />
      ))}
    </>
  );
}

function SampleTest({ sample, number }: { sample: Sample; number: number }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className={LABEL}>Sample {number}</h3>
      <div className="flex flex-wrap gap-3">
        <SampleText label="Input" text={sample.input} what={`sample ${number} input`} />
        <SampleText label="Output" text={sample.output} what={`sample ${number} output`} />
      </div>
    </section>
  );
}

function SampleText({ label, text, what }: { label: string; text: string; what: string }) {
  return (
    <div className="flex min-w-0 flex-[1_1_140px] flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-text-muted">{label}</span>
        <CopyButton text={text} what={what} />
      </div>
      <pre className="overflow-x-auto rounded-control border border-border bg-surface p-3 font-mono text-meta">{text}</pre>
    </div>
  );
}

function NotCapturedYet() {
  return (
    <div className="flex flex-col gap-2">
      <RefreshOnFocus />
      <p>This statement isn&apos;t here yet.</p>
      <p className="text-text-muted">
        Open the problem on Codeforces with the capture script installed: the statement and its samples appear
        here when you come back. Until then, paste a sample into Custom input, with its expected output, to check
        your code against it.
      </p>
    </div>
  );
}
