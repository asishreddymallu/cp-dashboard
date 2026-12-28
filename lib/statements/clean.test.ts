import { describe, expect, test } from "vitest";
import { cleanSectionHtml, parseMemoryLimitMb, parseTimeLimitMs } from "./clean";
import { renderMath } from "./math";

describe("cleanSectionHtml", () => {
  test("keeps a statement's text, formatting and TeX as they are", () => {
    const html =
      '<p>Let $$$n \\le 10^5$$$ be <b>given</b>, in <span class="tex-font-style-tt">int</span>.</p><ul><li>x<sup>2</sup></li></ul>';

    expect(cleanSectionHtml(html)).toBe(html);
  });

  test("drops scripts, event handlers, styles and classes it doesn't know", () => {
    expect(
      cleanSectionHtml('<p onclick="steal()" style="color:red">a<script>alert(1)</script></p><span class="evil">b</span>'),
    ).toBe("<p>a</p><span>b</span>");
  });

  test("opens links in a new tab, and drops ones that aren't http", () => {
    expect(cleanSectionHtml('<a href="https://codeforces.com/blog/entry/1">blog</a>')).toBe(
      '<a href="https://codeforces.com/blog/entry/1" target="_blank" rel="noopener noreferrer">blog</a>',
    );
    expect(cleanSectionHtml('<a href="javascript:steal()">x</a>')).toBe(
      '<a target="_blank" rel="noopener noreferrer">x</a>',
    );
  });

  test("keeps Codeforces' own images and drops any from elsewhere", () => {
    const own = '<img src="https://espresso.codeforces.com/abc.png" alt="figure" />';

    expect(cleanSectionHtml(own)).toBe('<img src="https://espresso.codeforces.com/abc.png" alt="figure" />');
    expect(cleanSectionHtml('<p><img src="https://tracker.example/pixel.png" /></p>')).toBe("<p></p>");
  });

  test("points relative and protocol-relative addresses at the page they came from", () => {
    const page = "https://codeforces.com/contest/1985/problem/F";

    expect(cleanSectionHtml('<img src="/predownloaded/f.png" />', page)).toBe(
      '<img src="https://codeforces.com/predownloaded/f.png" />',
    );
    expect(cleanSectionHtml('<img src="//espresso.codeforces.com/f.png" />', page)).toBe(
      '<img src="https://espresso.codeforces.com/f.png" />',
    );
    expect(cleanSectionHtml('<a href="/blog/entry/1">editorial</a>', page)).toBe(
      '<a href="https://codeforces.com/blog/entry/1" target="_blank" rel="noopener noreferrer">editorial</a>',
    );
  });

  test("moves Codeforces' own http addresses to https, and leaves other sites' alone", () => {
    expect(cleanSectionHtml('<img src="http://codeforces.com/f.png" />')).toBe('<img src="https://codeforces.com/f.png" />');
    expect(cleanSectionHtml('<a href="http://example.org/x">x</a>')).toBe(
      '<a href="http://example.org/x" target="_blank" rel="noopener noreferrer">x</a>',
    );
  });

  test("still drops a link that isn't http, however it's written", () => {
    expect(cleanSectionHtml('<a href="javascript:alert(1)">x</a>')).toBe(
      '<a target="_blank" rel="noopener noreferrer">x</a>',
    );
  });

  test("keeps Codeforces' strikeout, which the stylesheet draws", () => {
    const html = '<span class="tex-font-style-strikeout">old</span>';

    expect(cleanSectionHtml(html)).toBe(html);
  });
});

describe("limits", () => {
  test.each([
    ["1 second", 1000],
    ["2 seconds", 2000],
    ["2.5 seconds", 2500],
    ["time limit per test 3 seconds", 3000],
    ["no limit given", null],
    [null, null],
  ])("reads %j as %s ms", (text, ms) => {
    expect(parseTimeLimitMs(text)).toBe(ms);
  });

  test.each([
    ["256 megabytes", 256],
    ["memory limit per test 512 megabytes", 512],
    ["lots", null],
  ])("reads %j as %s MB", (text, mb) => {
    expect(parseMemoryLimitMb(text)).toBe(mb);
  });
});

describe("renderMath", () => {
  test("draws inline and display TeX with KaTeX", () => {
    const html = renderMath("<p>$$$n^2$$$ and</p><p>$$$$$$\\sum_{i=1}^n i$$$$$$</p>");

    expect(html).toContain('class="katex"');
    expect(html).toContain("katex-display");
    expect(html).not.toContain("$$$");
  });

  test("reads the TeX as text, so escaped symbols come out right", () => {
    expect(renderMath("<p>$$$a &lt; b$$$</p>")).toContain('<annotation encoding="application/x-tex">a &lt; b</annotation>');
  });

  test("shows TeX it can't draw as written, without breaking the page", () => {
    const html = renderMath("<p>$$$\\frac{1$$$</p>");

    expect(html).toContain("katex-error");
    expect(html).toContain("\\frac{1");
  });

  test("leaves text without TeX alone", () => {
    expect(renderMath("<p>no math here</p>")).toBe("<p>no math here</p>");
  });

  test("reads two inline formulas back to back as inline, not as a display opener", () => {
    const html = renderMath("<p>$$$a$$$$$$b$$$, so</p><p>$$$$$$\\sum_{i=1}^n i$$$$$$</p>");

    expect(html).not.toContain("katex-error");
    expect(html).not.toContain("$$$");
    expect(html.match(/katex-display/g)).toHaveLength(1);
    expect(html).toContain(", so</p>");
  });
});
