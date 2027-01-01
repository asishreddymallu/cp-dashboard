import { describe, expect, test } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { GoogleSteps } from "./google-steps";

const connect = async () => ({ error: "" });
const NONE = { connect: false, calendar: false, freebusy: false, classroom: false };

/** Every button's opening tag. */
const buttons = (html: string) => html.match(/<button[^>]*>/g) ?? [];

describe("GoogleSteps", () => {
  test("lists the four steps with what each lets Kernel do", () => {
    const text = textOf(renderHtml(<GoogleSteps allowed={null} off={false} connect={connect} />));

    for (const label of ["Connect", "Kernel calendar", "Free/busy", "Classroom"]) expect(text).toContain(label);
    expect(text).toContain("See when you're busy on your main calendar, never what.");
  });

  test("before connecting, Connect Google is the page's one accent button, and the rest wait for it", () => {
    const html = renderHtml(<GoogleSteps allowed={null} off={false} connect={connect} />);

    expect(buttons(html).filter((tag) => tag.includes("bg-accent"))).toHaveLength(1);
    expect(textOf(html)).toContain("Connect Google");
    expect(buttons(html).filter((tag) => tag.includes('aria-disabled="true"'))).toHaveLength(3);
    expect(textOf(html)).toContain("Connect first");
  });

  test("once connected, a step allowed says so, and one not allowed has a plain Allow button", () => {
    const html = renderHtml(
      <GoogleSteps allowed={{ ...NONE, connect: true, calendar: true }} off={false} connect={connect} />,
    );

    expect(textOf(html).match(/Allowed/g)).toHaveLength(2);
    expect(buttons(html)).toHaveLength(2);
    for (const tag of buttons(html)) {
      expect(tag).toContain('type="button"');
      expect(tag).not.toContain("bg-accent");
    }
  });

  test("with Google not set up here, every button is off, and looks it: no accent, muted, not-allowed", () => {
    const html = renderHtml(<GoogleSteps allowed={null} off connect={connect} />);

    for (const tag of buttons(html)) {
      expect(tag).toContain('aria-disabled="true"');
      expect(tag).not.toContain("bg-accent");
      expect(tag).toContain("text-text-muted");
      expect(tag).toContain("cursor-not-allowed");
    }
  });

  test("the steps waiting for Connect look off too, beside an accent Connect Google", () => {
    const html = renderHtml(<GoogleSteps allowed={null} off={false} connect={connect} />);
    const waiting = buttons(html).filter((tag) => tag.includes('aria-disabled="true"'));

    expect(waiting).toHaveLength(3);
    for (const tag of waiting) expect(tag).toContain("cursor-not-allowed");
    expect(buttons(html).filter((tag) => tag.includes("bg-accent"))).toHaveLength(1);
  });
});
