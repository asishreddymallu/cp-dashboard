import { describe, expect, test } from "vitest";
import { allClasses, classesAround, renderHtml, rootClasses, textOf } from "@/test/render";
import { VerdictChip } from "./verdict-chip";

function animationClasses(html: string): string[] {
  return allClasses(html).filter((name) => name.includes("animate-"));
}

describe("VerdictChip", () => {
  test("an ok verdict shows a check and its words in the ok colours", () => {
    const html = renderHtml(<VerdictChip verdict="ok" label="Sample 1 passed" />);

    expect(textOf(html)).toBe("Sample 1 passed");
    expect(html).toContain('data-icon="check"');
    expect(rootClasses(html)).toEqual(expect.arrayContaining(["text-ok", "border-ok-border"]));
  });

  test("a bad verdict shows a cross and its words in the bad colours", () => {
    const html = renderHtml(<VerdictChip verdict="bad" label="Wrong answer" />);

    expect(textOf(html)).toBe("Wrong answer");
    expect(html).toContain('data-icon="cross"');
    expect(rootClasses(html)).toEqual(expect.arrayContaining(["text-bad", "border-bad-border"]));
  });

  test("a neutral verdict is its words alone, in a quiet outline", () => {
    const html = renderHtml(<VerdictChip verdict="neutral" label="Sample 3 not run" />);

    expect(textOf(html)).toBe("Sample 3 not run");
    expect(html).not.toContain("<svg");
    expect(rootClasses(html)).toEqual(expect.arrayContaining(["text-text-soft", "border-border-strong"]));
  });

  test("hides the icon from screen readers, since the words carry the meaning", () => {
    const html = renderHtml(<VerdictChip verdict="bad" label="Wrong answer" />);

    expect(html).toMatch(/<svg[^>]*\saria-hidden="true"/);
  });

  test("adds the run time in muted mono after the words", () => {
    const html = renderHtml(<VerdictChip verdict="ok" label="Sample 1 passed" timeMs={12} />);

    expect(textOf(html)).toBe("Sample 1 passed 12 ms");
    expect(classesAround(html, "12 ms")).toEqual(
      expect.arrayContaining(["font-mono", "text-text-muted"]),
    );
  });

  test("celebrates an ok verdict with animations that run only when motion is allowed", () => {
    const html = renderHtml(<VerdictChip verdict="ok" label="Accepted" celebrate />);

    expect(animationClasses(html)).toEqual(
      expect.arrayContaining(["motion-safe:animate-chip-in", "motion-safe:animate-check-reveal"]),
    );
    expect(animationClasses(html).every((name) => name.startsWith("motion-safe:"))).toBe(true);
  });

  test("reveals the check through a mask it points at by id", () => {
    const html = renderHtml(<VerdictChip verdict="ok" label="Accepted" celebrate />);
    const maskId = html.match(/<mask id="([^"]+)"/)?.[1];

    expect(maskId).toBeDefined();
    expect(html).toContain(`mask="url(#${maskId})"`);
  });

  test("does not animate a bad verdict, or an ok one that isn't celebrating", () => {
    const bad = renderHtml(<VerdictChip verdict="bad" label="Wrong answer" celebrate />);
    const quiet = renderHtml(<VerdictChip verdict="ok" label="Sample 1 passed" />);

    expect(animationClasses(bad)).toEqual([]);
    expect(animationClasses(quiet)).toEqual([]);
    expect(quiet).not.toContain("<mask");
  });
});
