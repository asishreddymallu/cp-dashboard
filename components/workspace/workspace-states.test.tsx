import { describe, expect, test } from "vitest";
import { renderHtml, spokenTextOf, textOf } from "@/test/render";
import { EditorSkeleton, WorkspaceSkeleton, WorkspaceUnavailable } from "./workspace-states";

describe("EditorSkeleton", () => {
  test("holds the editor's place without being read out", () => {
    const html = renderHtml(<EditorSkeleton />);

    expect(html).toMatch(/^<div aria-hidden="true"/);
    expect(textOf(html)).toBe("");
  });
});

describe("WorkspaceSkeleton", () => {
  test("tells screen readers the problem is opening, and pulses only when motion is allowed", () => {
    const html = renderHtml(<WorkspaceSkeleton />);

    expect(spokenTextOf(html)).toBe("Opening the problem…");
    expect(html).toContain('role="status"');
    expect(html).not.toMatch(/\sanimate-pulse/);
    expect(html).toContain("motion-safe:animate-pulse");
  });
});

describe("WorkspaceUnavailable", () => {
  test("says why the problem couldn't open, and the way back", () => {
    const html = renderHtml(
      <WorkspaceUnavailable problemId="1985F" error="Couldn't read your drafts: permission denied" />,
    );

    expect(textOf(html)).toBe(
      "Couldn't open 1985FCouldn't read your drafts: permission deniedReload the page to try again.Back to Problems",
    );
    expect(html).toContain('href="/problems"');
    expect(html).toContain('data-icon="cross"');
  });
});
