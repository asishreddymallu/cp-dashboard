import { describe, expect, test } from "vitest";
import { cleanSectionHtml, parseMemoryLimitMb, parseTimeLimitMs, problemFromUrl } from "./clean";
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

describe("problemFromUrl", () => {
  test.each([
    ["https://codeforces.com/problemset/problem/1985/F", "1985F"],
    ["https://codeforces.com/contest/1985/problem/F?locale=en#statement", "1985F"],
    ["https://codeforces.com/gym/102035/problem/A", "102035A"],
    ["https://codeforces.com/problemset/problem/4/A1", "4A1"],
  ])("finds the problem in %s", (url, problemId) => {
    expect(problemFromUrl(url)).toEqual({ problemId, url: url.split(/[?#]/)[0] });
  });

  test.each([
    "https://evil.example/problemset/problem/1985/F",
    "http://codeforces.com/problemset/problem/1985/F",
    "https://codeforces.com/blog/entry/1",
    "not a url",
  ])("turns down %s", (url) => {
    expect(problemFromUrl(url)).toBeNull();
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
});
