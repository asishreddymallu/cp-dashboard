import { describe, expect, test, vi } from "vitest";
import type { SyncStatus } from "@/lib/google/sync-status";
import { renderHtml, textOf } from "@/test/render";
import { CalendarCard, ClassroomCard } from "./sync-cards";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const reply = async () => ({ ok: true as const });
const actions = { importNow: reply, decide: reply, link: reply, add: reply };
const DS = { id: "k-ds", code: "CS2233", shortName: "DS", name: "Data Structures", colour: "blue" as const, archivedAt: null };
const STATUS: SyncStatus = {
  error: null,
  courses: [
    { classroomId: "old", name: "MA 2120 - Sep 2026", section: null, decision: "auto", importing: false, reason: "An earlier semester: its name says Sep 2026", linked: null, suggestedCode: "MA2120", suggestedName: "MA 2120 - Sep 2026" },
    { classroomId: "ds", name: "CS2233: Data Structures", section: null, decision: "auto", importing: true, reason: "This semester: made in Classroom on 28 Dec 2026", linked: DS, suggestedCode: "CS2233", suggestedName: "Data Structures" },
    { classroomId: "ca", name: "CS2323 Computer Architecture", section: "Jan 2027", decision: "auto", importing: true, reason: "This semester: its name says Jan 2027", linked: null, suggestedCode: "CS2323", suggestedName: "Computer Architecture" },
  ],
  kernelCourses: [DS],
  lastImportAt: Date.parse("2027-01-05T04:30:00Z"),
  lastImport: { courses: 3, importing: 2, created: 1, updated: 0, waiting: 1, errors: ["Signals: Google refused: IITH's settings may not allow this."] },
  lastSyncAt: Date.parse("2027-01-05T04:35:00Z"),
  lastSync: { pushed: 3, pulled: 1, removed: 0, conflicts: 0, errors: [], contests: { pushed: 1, removed: 0, skipped: 0, errors: ["Codeforces Round 2091 (Div. 2): Google refused."] } },
};

const buttons = (html: string) => html.match(/<button[^>]*>[^<]*<\/button>/g) ?? [];

describe("ClassroomCard", () => {
  test("shows each course with why it's in or out, and the last import in words", () => {
    const text = textOf(renderHtml(<ClassroomCard status={STATUS} off={false} {...actions} />));

    expect(text).toContain("MA 2120 - Sep 2026");
    expect(text).toContain("An earlier semester: its name says Sep 2026");
    expect(text).toContain("This semester: made in Classroom on 28 Dec 2026");
    expect(text).toContain("Last import 5 Jan 2027, 10:00: 3 Classroom courses, 2 this semester: 1 new deadline, 0 updated, 1 waiting for a Kernel course.");
    expect(text).toContain("Signals: Google refused: IITH's settings may not allow this.");
  });

  test("a course of this semester with no Kernel course offers Add as a course and Link; one out of it offers Include", () => {
    const html = renderHtml(<ClassroomCard status={STATUS} off={false} {...actions} />);
    const labels = buttons(html).map((button) => textOf(button));

    expect(labels).toEqual(["Import from Classroom now", "Include", "Skip", "Skip", "Link", "Add as a course"]);
    expect(html).toMatch(/<select[^>]*aria-label="Kernel course for CS2323 Computer Architecture"/);
    for (const button of buttons(html)) expect(button).toContain('type="button"');
    expect(textOf(html)).toContain("DSData Structures");
  });

  test("with Google not set up here, its buttons are off", () => {
    const html = renderHtml(<ClassroomCard status={STATUS} off {...actions} />);

    for (const button of buttons(html)) expect(button).toContain('aria-disabled="true"');
  });
});

describe("CalendarCard", () => {
  test("says what the last sync did and who owns what", () => {
    const text = textOf(renderHtml(<CalendarCard status={STATUS} off={false} syncNow={reply} />));

    expect(text).toContain("Sync now");
    expect(text).toContain("Last sync 5 Jan 2027, 10:05: 3 sent to Google, 1 taken from Google, 0 taken off the calendar, 0 changes on both sides settled.");
    expect(text).toContain("Move or delete an event in Google and its task follows; change anything else in Kernel. When both sides change the same thing, the later change wins.");
    expect(text).toContain("Codeforces rounds are Kernel's: a round moved in Google is put back, since Codeforces sets the time, and one deleted in Google is skipped.");
    expect(text).toContain("Codeforces rounds: 1 sent, 0 taken off, 0 skipped after a delete in Google.");
    expect(text).toContain("Codeforces Round 2091 (Div. 2): Google refused.");
  });
});
