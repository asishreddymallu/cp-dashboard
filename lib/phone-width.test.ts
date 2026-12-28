import { createElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderHtml } from "@/test/render";
import { isPhoneWidth, PHONE_WIDTH_QUERY, subscribeToPhoneWidth, usePhoneWidth } from "./phone-width";

/** A window whose media query answers `matches`, recording its listeners. */
function windowWhere(matches: boolean) {
  const query = { matches, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const matchMedia = vi.fn(() => query);
  vi.stubGlobal("window", { matchMedia });
  return { query, matchMedia };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PHONE_WIDTH_QUERY", () => {
  test("is the width below Tailwind's sm breakpoint, where the layouts widen", () => {
    expect(PHONE_WIDTH_QUERY).toBe("(width < 40rem)");
  });
});

describe("isPhoneWidth", () => {
  test.each([true, false])("answers the window's media query (%s)", (matches) => {
    const { matchMedia } = windowWhere(matches);

    expect(isPhoneWidth()).toBe(matches);
    expect(matchMedia).toHaveBeenCalledWith(PHONE_WIDTH_QUERY);
  });
});

describe("subscribeToPhoneWidth", () => {
  test("listens for the width crossing the breakpoint, until unsubscribed", () => {
    const { query } = windowWhere(false);
    const onChange = vi.fn();

    const unsubscribe = subscribeToPhoneWidth(onChange);
    expect(query.addEventListener).toHaveBeenCalledWith("change", onChange);

    unsubscribe();
    expect(query.removeEventListener).toHaveBeenCalledWith("change", onChange);
  });
});

describe("usePhoneWidth", () => {
  test("renders the wide layout on the server, whatever the window says", () => {
    windowWhere(true);
    function Layout() {
      return usePhoneWidth() ? "phone" : "wide";
    }

    expect(renderHtml(createElement(Layout))).toBe("wide");
  });
});
