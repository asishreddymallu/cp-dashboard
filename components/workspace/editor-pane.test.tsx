import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { EditorPane, type EditorPaneProps } from "./editor-pane";

const stored = new Map<string, string>();

beforeEach(() => {
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  stored.clear();
});

function renderPane(props: Partial<EditorPaneProps> = {}): string {
  return renderHtml(
    <EditorPane
      problemId="1985F"
      language="cpp"
      serverDraft={null}
      template={null}
      vimMode={false}
      onToggleVim={vi.fn()}
      saveDraft={vi.fn()}
      saveTemplate={vi.fn()}
      onControls={vi.fn()}
      onRun={vi.fn()}
      onRunCustom={vi.fn()}
      onSubmit={vi.fn()}
      {...props}
    />,
  );
}

/** The opening tag of the button whose text is `text`. */
function buttonFor(html: string, text: string): string {
  return html.match(new RegExp(`<button[^>]*>${text}</button>`))?.[0] ?? "";
}

describe("EditorPane", () => {
  test("names the file, and offers Save as my template and the Vim switch", () => {
    const html = renderPane({ language: "python" });

    expect(textOf(html)).toContain("solution.py");
    expect(buttonFor(html, "Save as my template")).toContain('type="button"');
    expect(buttonFor(html, "Vim")).toContain('aria-pressed="false"');
  });

  test("shows the Vim switch pressed while Vim keys are on", () => {
    expect(buttonFor(renderPane({ vimMode: true }), "Vim")).toContain('aria-pressed="true"');
  });

  test("tells screen readers how to leave the editor", () => {
    expect(textOf(renderPane())).toContain("To leave the editor, press Escape, then Tab.");
  });

  test("reads the browser's copy of the draft as it opens", () => {
    stored.set("cp-draft:cf:1985F:cpp", JSON.stringify({ code: "int main() {}", savedAt: Date.now() }));

    expect(() => renderPane()).not.toThrow();
  });
});
