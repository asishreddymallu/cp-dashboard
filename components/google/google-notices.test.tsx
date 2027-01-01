import { describe, expect, test } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { PendingNotice, StepNotice } from "./google-notices";

describe("StepNotice", () => {
  test("a step allowed is a status", () => {
    const html = renderHtml(<StepNotice notice={{ step: "calendar", error: null, detail: null }} />);

    expect(html).toMatch(/^<p role="status"/);
    expect(textOf(html)).toBe("Kernel calendar: allowed.");
  });

  test("a step refused is an alert: what it means, Google's code, and its detail", () => {
    const html = renderHtml(<StepNotice notice={{ step: "classroom", error: "admin_policy_enforced", detail: "Blocked by admin" }} />);

    expect(html).toMatch(/^<div role="alert"/);
    expect(textOf(html)).toBe("Classroom: IITH's admins block Kernel from this.admin_policy_enforced · Blocked by admin");
  });
});

describe("PendingNotice", () => {
  test("says Google hasn't answered a step, and what an error page there would mean", () => {
    const text = textOf(renderHtml(<PendingNotice step="freebusy" />));

    expect(text).toBe(
      "Waiting for Google's answer on Free/busy. If Google showed an error page instead, such as “Access blocked … Error 400: admin_policy_enforced”, that's the answer: IITH blocks this step. If you came back without answering, press its button again.",
    );
  });
});
