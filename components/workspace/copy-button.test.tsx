import { describe, expect, test } from "vitest";
import { renderHtml, textOf, visibleTextOf } from "@/test/render";
import { CopyButton, CopyLabel } from "./copy-button";

describe("CopyButton", () => {
  test("reads Copy, and tells screen readers what it copies", () => {
    const html = renderHtml(<CopyButton text="3\n" what="sample 1 input" />);

    expect(visibleTextOf(html)).toBe("Copy");
    expect(textOf(html)).toBe("Copy sample 1 input");
    expect(html).toContain('type="button"');
  });

  test("keeps an empty status line ready to announce the copy", () => {
    const html = renderHtml(<CopyButton text="3\n" what="sample 1 input" />);

    expect(html).toContain('<span role="status" class="sr-only"></span>');
  });
});

describe("CopyLabel", () => {
  test("confirms a copy with a check", () => {
    const html = renderHtml(<CopyLabel state="copied" what="sample 1 input" />);

    expect(textOf(html)).toBe("Copied");
    expect(html).toContain('data-icon="check"');
    expect(html).toContain("text-ok");
  });

  test("says so when the clipboard refused", () => {
    const html = renderHtml(<CopyLabel state="failed" what="sample 1 input" />);

    expect(textOf(html)).toBe("Couldn't copy");
    expect(html).toContain("text-bad");
    expect(html).toContain('data-icon="cross"');
  });
});
