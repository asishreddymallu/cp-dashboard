import { describe, expect, test } from "vitest";
import { readDates } from "./dates";

const at = (iso: string) => Date.parse(iso);
const FRI_3PM = at("2027-01-01T15:00:00+05:30");
const SAT_NOON = at("2027-01-02T12:00:00+05:30");
const MON_10AM = at("2027-01-04T10:00:00+05:30");

/** The first date read from `text` at `now`, as India time and whether it's a whole day. */
function first(text: string, now: number) {
  const found = readDates(text, now)[0];
  if (!found) return null;
  const ist = new Date(found.at + 5.5 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
  return { ist, allDay: found.allDay, text: found.text };
}

describe("readDates: weekdays", () => {
  test("a bare weekday counts today: 'fri' on a Friday is today, all day", () => {
    expect(first("fri", FRI_3PM)).toEqual({ ist: "2027-01-01 23:59", allDay: true, text: "fri" });
  });

  test("a bare weekday that has passed this week means next week's", () => {
    expect(first("fri", SAT_NOON)?.ist).toBe("2027-01-08 23:59");
  });

  test("a weekday at a time still to come today is today", () => {
    expect(first("fri 11:59pm", FRI_3PM)).toEqual({ ist: "2027-01-01 23:59", allDay: false, text: "fri 11:59pm" });
  });

  test("a weekday at a time already gone today means next week", () => {
    expect(first("fri 9am", FRI_3PM)?.ist).toBe("2027-01-08 09:00");
  });

  test("'next tue' is this coming Tuesday from a Friday, and next week's from a Monday", () => {
    expect(first("next tue 9am", FRI_3PM)?.ist).toBe("2027-01-05 09:00");
    expect(first("next tue 9am", MON_10AM)?.ist).toBe("2027-01-12 09:00");
  });
});

describe("readDates: other forms", () => {
  test("a time alone that has passed today means tomorrow", () => {
    expect(first("9am", FRI_3PM)?.ist).toBe("2027-01-02 09:00");
    expect(first("6pm", FRI_3PM)?.ist).toBe("2027-01-01 18:00");
  });

  test("dates are day first, as written in India", () => {
    expect(first("quiz on 12/1", FRI_3PM)?.ist).toBe("2027-01-12 23:59");
    expect(first("submit by 12-01-2027", FRI_3PM)?.ist).toBe("2027-01-12 23:59");
  });

  test("reads month names, 'tomorrow', and IST in the text", () => {
    expect(first("tomorrow", FRI_3PM)).toEqual({ ist: "2027-01-02 23:59", allDay: true, text: "tomorrow" });
    expect(first("8 jan 5pm", FRI_3PM)?.ist).toBe("2027-01-08 17:00");
    expect(first("due on 8th January 2027 at 11:59 PM IST", FRI_3PM)?.ist).toBe("2027-01-08 23:59");
  });

  test("finds every date in a longer text, in order", () => {
    const found = readDates("Quiz on 12/1 at 9am; assignment due 15 Jan", FRI_3PM).map((date) => date.text);
    expect(found).toEqual(["12/1 at 9am", "15 Jan"]);
  });

  test.each([["mon"], ["tue"], ["wed"], ["thu"], ["fri"], ["SAT"], ["sun"], ["today"], ["tomorrow"], ["tonight"]])(
    "reads %s alone as a date, which is why it can't be a course's short name",
    (word) => {
      expect(readDates(`${word} lab 3`, FRI_3PM)[0]?.index).toBe(0);
    },
  );

  test("finds none in a line without a date", () => {
    expect(readDates("finish portfolio hero", FRI_3PM)).toEqual([]);
  });
});
