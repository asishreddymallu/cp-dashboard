import { describe, expect, test, vi } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { Workspace, type WorkspaceActions, type WorkspaceProps } from "./workspace";

// The editor loads only in the browser; a static render gets a marker in its place.
vi.mock("next/dynamic", async () => {
  const { createElement } = await import("react");
  return {
    default: () =>
      function EditorStandIn({ language }: { language: string }) {
        return createElement("div", { "data-editor": language });
      },
  };
});

// A verdict refreshes the page; a static render has no router to do it with.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));

const actions: WorkspaceActions = {
  saveDraft: vi.fn(),
  saveTemplate: vi.fn(),
};

function renderWorkspace(props: Partial<WorkspaceProps> = {}): string {
  return renderHtml(
    <Workspace
      problemId="1985F"
      heading={<h1>1985F Final Boss</h1>}
      statement={<p>The statement.</p>}
      submissions={<p>No submissions.</p>}
      samples={[{ input: "1\n", output: "3\n" }]}
      timeLimitMs={2000}
      drafts={{}}
      templates={{}}
      actions={actions}
      {...props}
    />,
  );
}

describe("Workspace", () => {
  test("has a top bar with the way back, the problem, the language and Run samples", () => {
    const html = renderWorkspace();
    const back = html.match(/<a[^>]*>/)?.[0] ?? "";

    expect(back).toContain('href="/problems"');
    expect(back).toContain('aria-label="Back to Problems"');
    expect(textOf(html)).toContain("1985F Final Boss");
    expect(textOf(html)).toContain("LanguageC++20 (GCC)Python 3");
    expect(html).toContain('aria-keyshortcuts="Control+Enter"');
    expect(textOf(html)).toContain("Run samples Ctrl Enter");
  });

  test("keeps Run samples unavailable until the editor has loaded", () => {
    const button = renderWorkspace().match(/<button[^>]*aria-keyshortcuts="Control\+Enter"[^>]*>/)?.[0] ?? "";

    expect(button).toContain('aria-disabled="true"');
  });

  test("makes Submit the accent button, with its shortcut, and Run samples the secondary one", () => {
    const html = renderWorkspace();
    const submit = html.match(/<button[^>]*aria-keyshortcuts="Control\+Shift\+S"[^>]*>/)?.[0] ?? "";
    const run = html.match(/<button[^>]*aria-keyshortcuts="Control\+Enter"[^>]*>/)?.[0] ?? "";

    expect(textOf(html)).toContain("Submit Ctrl Shift S");
    expect(submit).toContain("bg-accent");
    expect(run).not.toContain("bg-accent");
    expect(run).toContain("border-border-strong");
  });

  test("keeps Submit unavailable until the editor has loaded", () => {
    const button = renderWorkspace().match(/<button[^>]*aria-keyshortcuts="Control\+Shift\+S"[^>]*>/)?.[0] ?? "";

    expect(button).toContain('aria-disabled="true"');
  });

  test("shows no verdict bar before the first Submit", () => {
    expect(textOf(renderWorkspace())).not.toContain("Waiting for verdict");
  });

  test("opens in C++, or in the language of the newest draft", () => {
    const python = { code: "print(3)", updatedAt: "2026-12-28T05:00:00Z" };

    expect(renderWorkspace()).toContain('data-editor="cpp"');
    expect(renderWorkspace({ drafts: { python } })).toContain('data-editor="python"');
    expect(renderWorkspace({ drafts: { python } })).toMatch(/<option value="python" selected="">/);
  });

  test("lays out the statement, then the editor with the tests panel under it", () => {
    const html = renderWorkspace();
    const statement = html.indexOf('aria-label="Statement"');
    const editor = html.indexOf('aria-label="Editor and tests"');

    expect(statement).toBeGreaterThan(-1);
    expect(editor).toBeGreaterThan(statement);
    expect(textOf(html)).toContain("The statement.");
    expect(textOf(html)).toContain("Run samples (Ctrl Enter) to check your code against 1 sample.");
  });
});
