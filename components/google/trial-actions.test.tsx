import { describe, expect, test, vi } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { TrialActions } from "./trial-actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const run = async () => ({ ok: true as const });
const disconnect = async () => ({ ok: true as const, note: null });

describe("TrialActions", () => {
  test("once connected, Run trial is the accent button, beside a plain Disconnect", () => {
    const html = renderHtml(<TrialActions connected off={false} run={run} disconnect={disconnect} />);

    expect(textOf(html)).toBe("Run trialDisconnect");
    expect(html).toMatch(/<button(?=[^>]*type="button")(?=[^>]*bg-accent)[^>]*>Run trial<\/button>/);
    expect(html).toMatch(/<button(?=[^>]*type="button")(?![^>]*bg-accent)[^>]*>Disconnect<\/button>/);
  });

  test("shows nothing before connecting", () => {
    expect(textOf(renderHtml(<TrialActions connected={false} off={false} run={run} disconnect={disconnect} />))).toBe("");
  });

  test("with Google not set up here (a preview, say), neither the trial nor Disconnect runs", () => {
    const html = renderHtml(<TrialActions connected off run={run} disconnect={disconnect} />);

    expect(html).toMatch(/<button[^>]*aria-disabled="true"[^>]*>Run trial<\/button>/);
    expect(html).toMatch(/<button[^>]*aria-disabled="true"[^>]*>Disconnect<\/button>/);
    // Off looks off: no accent fill, muted text, a not-allowed cursor.
    expect(html).not.toContain("bg-accent");
    expect(html).toMatch(/<button(?=[^>]*cursor-not-allowed)(?=[^>]*text-text-muted)[^>]*>Run trial<\/button>/);
  });
});
