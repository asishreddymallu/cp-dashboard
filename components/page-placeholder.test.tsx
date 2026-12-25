import { describe, expect, test } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { PagePlaceholder } from "./page-placeholder";

const COMING_IN = "Contest calendar and live contest mode arrive in milestone 7.";

describe("PagePlaceholder", () => {
  test("shows the page title, then a 'Not built yet' card saying what comes and when", () => {
    const html = renderHtml(<PagePlaceholder title="Contests" comingIn={COMING_IN} />);

    expect(html).toMatch(/<h1[^>]*>Contests<\/h1>/);
    expect(html).toMatch(/<h2[^>]*>Not built yet<\/h2>/);
    expect(textOf(html)).toBe(`ContestsNot built yet${COMING_IN}`);
  });

  test("passes the meta line to the page header", () => {
    const html = renderHtml(
      <PagePlaceholder title="Today" meta="Thursday, 24 December" comingIn={COMING_IN} />,
    );

    expect(textOf(html)).toBe(`Thursday, 24 DecemberTodayNot built yet${COMING_IN}`);
  });
});
