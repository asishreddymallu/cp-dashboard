import { describe, expect, test } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { OpenProblemForm } from "./open-problem";

const noop = () => {};

function renderForm(invalid: boolean) {
  return renderHtml(<OpenProblemForm value="F1985" invalid={invalid} onChange={noop} onSubmit={noop} />);
}

/** The opening <input> tag. */
function inputTag(html: string): string {
  return html.match(/<input[^>]*>/)?.[0] ?? "";
}

describe("OpenProblemForm", () => {
  test("labels the field and points it at the note that explains what it takes", () => {
    const html = renderForm(false);
    const input = inputTag(html);
    const inputId = input.match(/id="([^"]+)"/)?.[1];
    const noteId = input.match(/aria-describedby="([^"]+)"/)?.[1];

    expect(html).toContain(`<label for="${inputId}"`);
    expect(html).toContain(`<p id="${noteId}"`);
    expect(textOf(html)).toContain("An id like 1985F, or the problem's link from Codeforces.");
    expect(input).toContain('aria-invalid="false"');
  });

  test("keeps the hint out of the live region, so typing after a miss isn't talked over", () => {
    expect(renderForm(false)).toContain('<p role="status" class="sr-only"></p>');
    expect(renderForm(true)).toContain(
      '<p role="status" class="sr-only">That isn&#x27;t a Codeforces problem. Try an id like 1985F, or paste the problem&#x27;s link.</p>',
    );
  });

  test("offers Open as the page's one accent button", () => {
    const html = renderForm(false);

    expect(html).toMatch(/<button type="submit" class="[^"]*bg-accent[^"]*">Open<\/button>/);
  });

  test("turns red, with a cross and the reason, when it can't find a problem", () => {
    const html = renderForm(true);

    expect(inputTag(html)).toContain('aria-invalid="true"');
    expect(inputTag(html)).toContain("border-bad");
    expect(html).toContain('data-icon="cross"');
    expect(textOf(html)).toContain(
      "That isn't a Codeforces problem. Try an id like 1985F, or paste the problem's link.",
    );
  });
});
