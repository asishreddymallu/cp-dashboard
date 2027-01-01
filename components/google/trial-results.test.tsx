import { describe, expect, test } from "vitest";
import type { CheckResult } from "@/lib/google/trial";
import { renderHtml, textOf } from "@/test/render";
import { TrialResults } from "./trial-results";

const CHECKS: CheckResult[] = [
  {
    check: "calendar",
    status: "works",
    summary: "Made the Kernel calendar, then added and deleted a test event.",
    google: null,
    details: ["Test event: Tomorrow, 10:00–10:15, deleted"],
  },
  {
    check: "freebusy",
    status: "error",
    summary: "Reading free/busy: Couldn't reach Google.",
    google: { httpStatus: null, status: null, reason: "timeout", message: "No answer from Google within 8 s." },
    details: [],
  },
  {
    check: "classroom",
    status: "blocked",
    summary: "Listing your courses: Google refused: IITH's settings may not allow this.",
    google: { httpStatus: 403, status: "PERMISSION_DENIED", reason: "forbidden", message: "@ClassroomApiDisabled The user is not permitted." },
    details: [],
  },
];

describe("TrialResults", () => {
  test("names each check, says its result in a word beside an icon, and keeps Google's error exactly", () => {
    const text = textOf(renderHtml(<TrialResults checks={CHECKS} />));

    expect(text).toContain("Kernel calendarWorks");
    expect(text).toContain("Free/busyError");
    expect(text).toContain("ClassroomBlocked");
    expect(text).toContain("HTTP 403 · PERMISSION_DENIED · forbidden");
    expect(text).toContain("@ClassroomApiDisabled The user is not permitted.");
    expect(text).toContain("timeout");
    expect(text).toContain("Test event: Tomorrow, 10:00–10:15, deleted");
  });

  test("colours each result with its icon, never by colour alone", () => {
    const html = renderHtml(<TrialResults checks={CHECKS} />);

    expect(html).toMatch(/<span class="[^"]*text-ok[^"]*"><svg[\s\S]*?<\/svg>Works<\/span>/);
    expect(html).toMatch(/<span class="[^"]*text-bad[^"]*"><svg[\s\S]*?<\/svg>Blocked<\/span>/);
    expect(html).toMatch(/<span class="[^"]*text-warn[^"]*"><svg[\s\S]*?<\/svg>Error<\/span>/);
  });

  test("a step you haven't allowed reads as not allowed, muted", () => {
    const html = renderHtml(
      <TrialResults checks={[{ check: "freebusy", status: "not_allowed", summary: "Not allowed yet: press Allow for this step.", google: null, details: [] }]} />,
    );

    expect(html).toMatch(/<span class="[^"]*text-text-muted[^"]*">Not allowed<\/span>/);
  });
});
