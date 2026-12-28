import type { FocusEvent, KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { describe, expect, test, vi } from "vitest";
import { buildActivity } from "@/lib/analytics/activity";
import { renderHtml, textOf, visibleTextOf } from "@/test/render";
import { ActivityHeatmap, dayGridEvents } from "./activity-heatmap";

// Friday 25 December 2026, 16:00 in India: 52 full weeks, then Monday to Friday.
const NOW = Date.parse("2026-12-25T10:30:00.000Z");
const LAST = 52 * 7 + 4;
const ACTIVITY = buildActivity(
  [
    { day: "2026-05-12", accepted: 9 },
    { day: "2026-12-24", accepted: 3 },
    { day: "2026-12-25", accepted: 5 },
  ],
  NOW,
);

function heatmap(): string {
  return renderHtml(
    <ActivityHeatmap days={ACTIVITY.days} months={ACTIVITY.months} legend={<p>The legend</p>} />,
  );
}

function tables(html: string): string[] {
  return [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map(([table]) => table);
}

function attribute(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
}

function bodyRows(table: string): string[] {
  const body = table.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? "";
  return [...body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, row]) => row ?? "");
}

function rowHeader(row: string): string | undefined {
  return row.match(/<th[^>]*>[\s\S]*?<\/th>/)?.[0];
}

/** The opening tags of the day cells in some markup. */
function dayCells(markup: string): string[] {
  return [...markup.matchAll(/<td[^>]*\sdata-index="\d+"[^>]*>/g)].map(([cell]) => cell);
}

describe("ActivityHeatmap", () => {
  test("draws the weeks across on wide cards: a row per weekday, a column per week", () => {
    const [across = ""] = tables(heatmap());
    const rows = bodyRows(across);

    expect(attribute(across, "role")).toBe("grid");
    expect(attribute(across, "aria-label")).toBe("Accepted per day since Mon 22 Dec 2025");
    expect(attribute(across, "class")).toMatch(/^hidden .*@2xl:table/);
    expect(rows.map((row) => visibleTextOf(rowHeader(row) ?? ""))).toEqual(["Mon", "", "Wed", "", "Fri", "", ""]);
    expect(rows.map((row) => textOf(rowHeader(row) ?? ""))).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ]);
    // Today is a Friday: this week's Saturday and Sunday are still to come.
    expect(rows.map((row) => dayCells(row).length)).toEqual([53, 53, 53, 53, 53, 52, 52]);
  });

  test("labels the months over the weeks they span", () => {
    const [across = ""] = tables(heatmap());
    const head = across.match(/<thead>[\s\S]*?<\/thead>/)?.[0] ?? "";
    const labels = [...head.matchAll(/<th colSpan="(\d+)"[^>]*>([^<]*)<\/th>/gi)].map(
      ([, span, label]) => `${label} ${span}`,
    );

    expect(labels).toHaveLength(12);
    expect(labels.slice(0, 3)).toEqual(["Jan 4", "Feb 4", "Mar 5"]);
    expect(head).toMatch(/<tr><td><\/td><td colSpan="1"><\/td><th/i);
  });

  test("draws the weeks down on narrow cards: a row per week, a column per weekday", () => {
    const [, down = ""] = tables(heatmap());
    const head = down.match(/<thead>[\s\S]*?<\/thead>/)?.[0] ?? "";
    const rows = bodyRows(down);

    expect(attribute(down, "role")).toBe("grid");
    expect(attribute(down, "class")).toMatch(/@2xl:hidden/);
    expect([...head.matchAll(/<th[^>]*aria-label="([^"]+)"[^>]*>([^<]*)<\/th>/g)].map(([, name, letter]) => `${name} ${letter}`)).toEqual([
      "Mon M",
      "Tue T",
      "Wed W",
      "Thu T",
      "Fri F",
      "Sat S",
      "Sun S",
    ]);
    expect(rows.map((row) => dayCells(row).length)).toEqual([...Array<number>(52).fill(7), 5]);
    // Months label the week holding their 1st: 1 January 2026 is in the second.
    expect(rowHeader(rows[0] ?? "")).toBeUndefined();
    expect(textOf(rowHeader(rows[1] ?? "") ?? "")).toBe("Jan");
  });

  test("keeps the weeks-down grid at its own width instead of stretching it across the card", () => {
    const [, down = ""] = tables(heatmap());

    expect(attribute(down, "class")?.split(" ")).toContain("self-start");
  });

  test("spaces the days with their own padding, so every point of the grid belongs to a day", () => {
    const [across = "", down = ""] = tables(heatmap());
    const padded = (table: string, padding: string) =>
      dayCells(table).every((cell) => attribute(cell, "class")?.split(" ").includes(padding));

    for (const table of [across, down]) expect(attribute(table, "class")).not.toMatch(/border-(spacing|separate)/);
    expect(padded(across, "p-px")).toBe(true);
    expect(padded(down, "p-[1.5px]")).toBe(true);
  });

  test("keeps a focused day on the narrow grid clear of the line stuck under it", () => {
    const [, down = ""] = tables(heatmap());

    expect(dayCells(down).every((cell) => attribute(cell, "class")?.split(" ").includes("scroll-mb-20"))).toBe(true);
  });

  test("names every day for screen readers and shades it by how much was accepted", () => {
    const html = heatmap();
    const shade = (label: string) =>
      [...html.matchAll(new RegExp(`aria-label="${label}"[^>]*><span class="([^"]*)"`, "g"))].map(
        ([, classes]) => classes,
      );

    expect(shade("Tue 12 May 2026: 9 accepted")).toHaveLength(2);
    expect(shade("Tue 12 May 2026: 9 accepted").every((classes) => classes?.includes("bg-heat-4"))).toBe(true);
    expect(shade("Thu 24 Dec 2026: 3 accepted")[0]).toContain("bg-heat-2");
    expect(shade("Wed 13 May 2026: 0 accepted")[0]).toContain("bg-heat-0");
  });

  test("starts on today: the grid's one tab stop, selected, and named on the line under it", () => {
    const html = heatmap();
    const cells = dayCells(html);
    const tabStops = cells.filter((cell) => attribute(cell, "tabindex") === "0");

    expect(tabStops).toHaveLength(2);
    for (const cell of tabStops) {
      expect(attribute(cell, "data-index")).toBe(String(LAST));
      expect(attribute(cell, "aria-selected")).toBe("true");
    }
    expect(cells.filter((cell) => attribute(cell, "aria-selected") === "true")).toHaveLength(2);
    expect(textOf(html)).toContain("Fri 25 Dec 2026, today: 5 accepted");
    expect(textOf(html)).toContain("The legend");
  });
});

function fakeTarget(index: number | null) {
  return { closest: () => (index === null ? null : { getAttribute: () => String(index) }) };
}

interface Modifiers {
  altKey?: boolean;
  metaKey?: boolean;
}

function keyDown(key: string, from: number | null, vertical = false, modifiers: Modifiers = {}) {
  const focus = vi.fn();
  const scrollIntoView = vi.fn();
  const querySelector = vi.fn(() => ({ focus, scrollIntoView }));
  const preventDefault = vi.fn();
  const events = dayGridEvents({ vertical, lastIndex: LAST, onSelect: vi.fn(), onHover: vi.fn() });

  events.onKeyDown({
    key,
    altKey: false,
    metaKey: false,
    ...modifiers,
    target: fakeTarget(from),
    currentTarget: { querySelector },
    preventDefault,
  } as unknown as KeyboardEvent<HTMLTableElement>);
  return { querySelector, focus, scrollIntoView, preventDefault };
}

describe("dayGridEvents", () => {
  test("moves focus a week at a time across the wide grid, and a day at a time across the narrow one", () => {
    const across = keyDown("ArrowRight", 10);
    const down = keyDown("ArrowRight", 10, true);

    expect(across.querySelector).toHaveBeenCalledWith('[data-index="17"]');
    expect(across.focus).toHaveBeenCalledOnce();
    expect(across.preventDefault).toHaveBeenCalledOnce();
    expect(down.querySelector).toHaveBeenCalledWith('[data-index="11"]');
  });

  test("scrolls the day it moves to into view itself, so its scroll margin keeps it clear of the stuck line", () => {
    const { focus, scrollIntoView } = keyDown("ArrowDown", 10, true);

    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  test("leaves Alt and Cmd with an arrow to the browser, which goes back or forward", () => {
    for (const modifiers of [{ altKey: true }, { metaKey: true }]) {
      const { preventDefault, focus } = keyDown("ArrowLeft", 10, false, modifiers);

      expect(preventDefault).not.toHaveBeenCalled();
      expect(focus).not.toHaveBeenCalled();
    }
  });

  test("keeps the page from scrolling at an edge, where focus stays put", () => {
    const sunday = keyDown("ArrowDown", 6);

    expect(sunday.preventDefault).toHaveBeenCalledOnce();
    expect(sunday.focus).not.toHaveBeenCalled();
  });

  test("leaves other keys alone, and keys from outside the days", () => {
    for (const { preventDefault, focus } of [keyDown("Tab", 10), keyDown("ArrowRight", null)]) {
      expect(preventDefault).not.toHaveBeenCalled();
      expect(focus).not.toHaveBeenCalled();
    }
  });

  test("selects the day that gets focus or a click", () => {
    const onSelect = vi.fn();
    const events = dayGridEvents({ vertical: false, lastIndex: LAST, onSelect, onHover: vi.fn() });

    events.onFocus({ target: fakeTarget(12) } as unknown as FocusEvent<HTMLTableElement>);
    events.onClick({ target: fakeTarget(40) } as unknown as MouseEvent<HTMLTableElement>);
    events.onFocus({ target: fakeTarget(null) } as unknown as FocusEvent<HTMLTableElement>);

    expect(onSelect.mock.calls).toEqual([[12], [40]]);
  });

  test("lets a day that gets focus take over from the one under a resting pointer", () => {
    const onHover = vi.fn();
    const events = dayGridEvents({ vertical: false, lastIndex: LAST, onSelect: vi.fn(), onHover });

    events.onFocus({ target: fakeTarget(12) } as unknown as FocusEvent<HTMLTableElement>);

    expect(onHover).toHaveBeenCalledWith(null);
  });

  test("shows the day under the pointer, and the selected day again once the pointer leaves", () => {
    const onHover = vi.fn();
    const events = dayGridEvents({ vertical: false, lastIndex: LAST, onSelect: vi.fn(), onHover });

    events.onPointerOver({ target: fakeTarget(30) } as unknown as PointerEvent<HTMLTableElement>);
    events.onPointerOver({ target: fakeTarget(null) } as unknown as PointerEvent<HTMLTableElement>);
    events.onPointerLeave({} as PointerEvent<HTMLTableElement>);

    expect(onHover.mock.calls).toEqual([[30], [null], [null]]);
  });
});
