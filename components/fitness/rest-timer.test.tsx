import { describe, expect, test, vi } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { FitnessTabs } from "./fitness-tabs";
import { RestBar, RestTimerProvider } from "./rest-timer";

vi.mock("next/navigation", () => ({ usePathname: () => "/fitness/split" }));

const END = Date.parse("2027-01-04T12:31:30Z");
const TIMER = { kind: "resting" as const, endsAt: END, label: "Bench press · set 3 of 4" };
const none = () => {};

function bar(now: number, sound = true) {
  return renderHtml(<RestBar timer={TIMER} sound={sound} onAdjust={none} onSkip={none} onSound={none} onZero={none} serverNow={now} />);
}

describe("RestBar", () => {
  test("counts down in a timer, says what's next, and offers −15 s, +15 s, Skip and Sound", () => {
    const html = bar(END - 83_000);
    expect(textOf(html)).toBe("Rest1:23Next: Bench press · set 3 of 4−15 s+15 sSkipSound on");
    expect(html).toContain('role="timer"');
    expect(html).toContain('aria-label="15 seconds less"');
    expect(html).toContain('aria-pressed="true"');
  });

  test("after zero, says the rest is over and counts the overtime", () => {
    const text = textOf(bar(END + 12_000, false));
    expect(text).toContain("Rest over+0:12");
    expect(text).toContain("Done");
    expect(text).toContain("Sound off");
  });

  test("goes once the overtime passes 10 minutes", () => {
    expect(bar(END + 11 * 60_000)).toBe("");
  });
});

describe("RestTimerProvider", () => {
  test("renders its page, and no bar before the browser has a timer", () => {
    expect(
      renderHtml(
        <RestTimerProvider enabled keepAwake>
          <p>Workout</p>
        </RestTimerProvider>,
      ),
    ).toBe("<p>Workout</p>");
  });
});

describe("FitnessTabs", () => {
  test("links Today, Split and Progress, marking the current one", () => {
    const html = renderHtml(<FitnessTabs />);
    expect(textOf(html)).toBe("TodaySplitProgress");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page"[^>]*href="\/fitness\/split"|href="\/fitness\/split"[^>]*aria-current="page"/);
  });
});
