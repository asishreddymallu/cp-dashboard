import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { HANDOFF_EVENT, handOffToUserscript } from "@/lib/workspace/handoff";

// public/capture.user.js runs in the owner's browser under Violentmonkey. These tests run
// the real file in a Node sandbox with a page, a storage and a menu faked the way
// Violentmonkey gives them, and send Submit through the app's own sender.

const SOURCE = readFileSync(path.resolve(import.meta.dirname, "../public/capture.user.js"), "utf8");
const DEPLOYED = "https://cp-dashboard-mu.vercel.app";
const PREVIEW = "https://cp-dashboard-git-m6-submit-asish5.vercel.app";
const OTHER_PREVIEW = "https://cp-dashboard-git-m5-workspace-asish5.vercel.app";
const SUBMIT = { problemId: "2227A", language: "cpp", code: "int main() {}\n" } as const;

interface Opened {
  document: EventTarget;
  /** Violentmonkey's GM_getValue / GM_setValue store for this script. */
  values: Map<string, unknown>;
  /** The Violentmonkey menu entries the script registered on this page. */
  menu: Map<string, () => void>;
  /** What the script showed on the page. */
  badges: string[];
  /** What it wrote to the console, each with its level. */
  logs: string[];
  /** The script's own run, which has ended once it has set the page up. */
  done: Promise<unknown>;
}

function open(url: string, stored: Record<string, unknown> = {}): Opened {
  const { origin, hostname, pathname } = new URL(url);
  const values = new Map<string, unknown>(Object.entries(stored));
  const menu = new Map<string, () => void>();
  const badges: string[] = [];
  const logs: string[] = [];
  const write =
    (level: string) =>
    (...parts: unknown[]) => {
      logs.push(`${level} ${parts.join(" ")}`);
    };
  const document = Object.assign(new EventTarget(), {
    createElement: () => ({ textContent: "", style: { cssText: "" }, remove: () => undefined }),
    body: {
      append: (element: { textContent: string }) => {
        badges.push(element.textContent);
      },
    },
  });
  const sandbox = {
    location: { origin, hostname, pathname, href: url },
    document,
    window: { prompt: () => null },
    console: { info: write("info"), warn: write("warn"), error: write("error") },
    setTimeout: () => 0,
    GM_getValue: (key: string, fallback?: unknown) => (values.has(key) ? values.get(key) : fallback),
    GM_setValue: (key: string, value: unknown) => {
      values.set(key, value);
    },
    GM_deleteValue: (key: string) => {
      values.delete(key);
    },
    GM_registerMenuCommand: (name: string, run: () => void) => {
      menu.set(name, run);
    },
  };
  const done = runInNewContext(SOURCE, sandbox) as Promise<unknown>;
  return { document, values, menu, badges, logs, done };
}

/** Submit pressed in the workspace: true when the userscript took the code. */
const submit = (page: Opened) => handOffToUserscript(SUBMIT, page.document);

describe("the userscript on a dashboard page", () => {
  it("takes the code Submit hands over, and says so", () => {
    const page = open(`${DEPLOYED}/problems/2227A`);

    expect(submit(page)).toBe(true);

    expect(page.values.get("handoff")).toMatchObject(SUBMIT);
    expect(page.logs.at(-1)).toContain("took the code for 2227A");
  });

  it("takes it on a preview once the dashboard address is that preview", () => {
    const page = open(`${PREVIEW}/problems/2227A`, { origin: PREVIEW });

    expect(submit(page)).toBe(true);
    expect(page.values.get("handoff")).toMatchObject(SUBMIT);
  });

  it("reads the dashboard address when Submit is pressed, not when the page loaded", () => {
    // The page was open before the address was set to this preview: 1.2.0 had decided by then and stayed deaf.
    const page = open(`${PREVIEW}/problems/2227A`);
    page.values.set("origin", PREVIEW);

    expect(submit(page)).toBe(true);
    expect(page.values.get("handoff")).toMatchObject(SUBMIT);
  });

  it("takes it from the deployed dashboard whatever address is set", () => {
    const page = open(`${DEPLOYED}/problems/2227A`, { origin: PREVIEW });

    expect(submit(page)).toBe(true);
  });

  it("says why, on the page and in the console, when this isn't the dashboard address", () => {
    const page = open(`${PREVIEW}/problems/2227A`, { origin: OTHER_PREVIEW });

    expect(submit(page)).toBe(false);

    expect(page.values.has("handoff")).toBe(false);
    expect(page.badges).toHaveLength(1);
    expect(page.badges[0]).toContain(OTHER_PREVIEW);
    expect(page.badges[0]).toContain("Use this site as my dashboard address");
    expect(page.logs.at(-1)).toMatch(/^warn .*ignored Submit from .*your dashboard address is /);
  });

  it("makes this site the dashboard address from its own menu entry", () => {
    const page = open(`${PREVIEW}/problems/2227A`, { origin: OTHER_PREVIEW });
    expect(submit(page)).toBe(false);

    page.menu.get("Use this site as my dashboard address")?.();

    expect(page.values.get("origin")).toBe(PREVIEW);
    expect(submit(page)).toBe(true);
    expect(page.values.get("handoff")).toMatchObject(SUBMIT);
  });

  it.each([
    ["a detail that isn't a string", { problemId: "2227A", language: "cpp", code: "x" }],
    ["JSON that isn't an object", "42"],
    ["a problem id Codeforces doesn't have", JSON.stringify({ ...SUBMIT, problemId: "CF-2227A" })],
    ["a language it can't pick", JSON.stringify({ ...SUBMIT, language: "rust" })],
    ["no code", JSON.stringify({ ...SUBMIT, code: "  \n" })],
    ["code over Codeforces' limit", JSON.stringify({ ...SUBMIT, code: "x".repeat(65_537) })],
  ])("leaves %s alone, and says so", (_, detail) => {
    const page = open(`${DEPLOYED}/problems/2227A`);

    const taken = !page.document.dispatchEvent(new CustomEvent(HANDOFF_EVENT, { detail, cancelable: true }));

    expect(taken).toBe(false);
    expect(page.values.has("handoff")).toBe(false);
    expect(page.logs.at(-1)).toMatch(/^warn .*ignored Submit/);
  });

  it("doesn't claim the code when keeping it failed", () => {
    const page = open(`${DEPLOYED}/problems/2227A`);
    page.values.set = () => {
      throw new Error("the extension's storage is full");
    };

    expect(submit(page)).toBe(false);
    expect(page.logs.at(-1)).toMatch(/^error .*couldn't keep the code/);
  });

  it("does nothing on other vercel.app sites", () => {
    const page = open("https://someone-elses-app.vercel.app/");

    expect(submit(page)).toBe(false);
    expect(page.logs).toEqual([]);
    expect(page.menu.size).toBe(0);
  });

  it("does nothing on a lookalike of the dashboard's name", () => {
    const page = open("https://cp-dashboard-mu.vercel.app.example.com/");

    expect(submit(page)).toBe(false);
    expect(page.logs).toEqual([]);
  });
});

describe("the userscript on Codeforces' submit page", () => {
  it("stays quiet when no Submit is waiting, and the console says why", async () => {
    const page = open("https://codeforces.com/contest/2227/submit/A");
    await page.done;

    expect(page.badges).toEqual([]);
    expect(page.logs.at(-1)).toMatch(/^info .*nothing to fill in: no Submit from the dashboard is waiting/);
  });

  it("leaves a waiting Submit for another problem's page alone, and the console says so", async () => {
    const page = open("https://codeforces.com/contest/1900/submit/B", { handoff: { ...SUBMIT, at: Date.now() } });
    await page.done;

    expect(page.badges).toEqual([]);
    expect(page.values.has("handoff")).toBe(true);
    expect(page.logs.at(-1)).toContain("another problem's page");
  });
});

describe("the userscript's metadata", () => {
  const field = (key: string) =>
    [...SOURCE.matchAll(new RegExp(`^// @${key}\\s+(.+)$`, "gm"))].map((found) => found[1].trim());

  /** A Chrome-style match pattern, as Violentmonkey reads it: the scheme, the host (`*.` at the front only), the path. */
  function matches(pattern: string, address: string): boolean {
    const parts = /^(https?|\*):\/\/([^/]+)(\/.*)$/.exec(pattern);
    if (!parts) throw new Error(`Not a match pattern: ${pattern}`);
    const [, scheme, hostRule, pathRule] = parts;
    const url = new URL(address);
    const [host, port = ""] = hostRule.split(":");
    const schemeFits = scheme === "*" ? /^https?:$/.test(url.protocol) : url.protocol === `${scheme}:`;
    const hostFits =
      host === "*" || (host.startsWith("*.") ? url.hostname.endsWith(host.slice(1)) : url.hostname === host);
    const portFits = port === "" || port === "*" || url.port === port;
    const glob = pathRule
      .split("*")
      .map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*");
    return schemeFits && hostFits && portFits && new RegExp(`^${glob}$`).test(url.pathname + url.search);
  }

  const covered = (address: string) => field("match").some((pattern) => matches(pattern, address));

  it("is the version the script reports", () => {
    expect(field("version")).toEqual([/const VERSION = "([^"]+)"/.exec(SOURCE)?.[1]]);
  });

  it("has only match patterns Violentmonkey reads without a warning", () => {
    for (const pattern of field("match")) {
      const [, host] = /^(?:https?|\*):\/\/([^/]+)\//.exec(pattern) ?? [];
      expect(host, pattern).toMatch(/^(?:\*|(?:\*\.)?[^*/]+)$/);
    }
  });

  it.each([
    [`${DEPLOYED}/problems/2227A`],
    [`${PREVIEW}/problems/2227A`],
    [`${OTHER_PREVIEW}/`],
    ["http://localhost:3000/problems/2227A"],
    ["https://codeforces.com/problemset/problem/2227/A"],
    ["https://codeforces.com/contest/2227/problem/A"],
    ["https://codeforces.com/gym/102035/problem/A"],
    ["https://codeforces.com/contest/2227/submit/A"],
    ["https://codeforces.com/contest/2227/submit"],
    ["https://codeforces.com/gym/102035/submit/A"],
    ["https://codeforces.com/problemset/submit"],
  ])("runs on %s", (address) => {
    expect(covered(address)).toBe(true);
  });

  it.each([["https://example.com/"], ["http://codeforces.com/contest/2227/submit/A"], ["https://codeforces.com/contest/2227"]])(
    "doesn't run on %s",
    (address) => {
      expect(covered(address)).toBe(false);
    },
  );
});
