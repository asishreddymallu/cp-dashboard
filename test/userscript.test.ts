import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { HANDOFF_EVENT, handOffToUserscript } from "@/lib/workspace/handoff";

// public/capture.user.js runs in the owner's browser under Violentmonkey. These tests run
// the real file in a Node sandbox with a page, a storage and a menu faked the way
// Violentmonkey gives them, and send Submit through the app's own sender.

const SOURCE = readFileSync(path.resolve(import.meta.dirname, "../public/capture.user.js"), "utf8");
const DEPLOYED = "https://kernel-asish.vercel.app";
/** Kernel's first address, from when it was CP Dashboard: it still serves the same deployment. */
const OLD_DEPLOYED = "https://cp-dashboard-mu.vercel.app";
const PREVIEW = "https://cp-dashboard-git-m6-submit-asish5.vercel.app";
const OTHER_PREVIEW = "https://cp-dashboard-git-m5-workspace-asish5.vercel.app";
/** A preview once the Vercel project is renamed to kernel. */
const KERNEL_PREVIEW = "https://kernel-git-m9-planner-asish5.vercel.app";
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
  /** The requests it sent to the dashboard, with what each carried. */
  requests: { url: string; headers: Record<string, string>; data: unknown }[];
}

/** A row of Codeforces' contests table: its id, its text, and the Register link it may hold. */
interface ContestRowFake {
  id: string;
  text: string;
  /** The text of its /contestRegistration/<id> link, if it has one. */
  register?: string;
}

interface PageFake {
  /** Signed in to Codeforces: the header has a Logout link. */
  signedIn?: boolean;
  rows?: ContestRowFake[];
  /** How the dashboard answers a request. */
  reply?: { status: number; responseText: string };
}

function open(url: string, stored: Record<string, unknown> = {}, fake: PageFake = {}): Opened {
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
  const requests: Opened["requests"] = [];
  const rows = (fake.rows ?? []).map((row) => ({
    getAttribute: (name: string) => (name === "data-contestid" ? row.id : null),
    textContent: row.text,
    querySelector: (selector: string) =>
      row.register !== undefined && selector === `a[href^="/contestRegistration/${row.id}"]`
        ? { textContent: row.register }
        : null,
  }));
  const document = Object.assign(new EventTarget(), {
    createElement: () => ({ textContent: "", style: { cssText: "" }, remove: () => undefined }),
    body: {
      append: (element: { textContent: string }) => {
        badges.push(element.textContent);
      },
    },
    querySelector: (selector: string) => (selector === 'a[href*="/logout"]' && fake.signedIn ? {} : null),
    querySelectorAll: (selector: string) => (selector === "tr[data-contestid]" ? rows : []),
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
    GM_xmlhttpRequest: (request: {
      url: string;
      headers: Record<string, string>;
      data: string;
      onload: (reply: { status: number; responseText: string; finalUrl: string }) => void;
    }) => {
      requests.push({ url: request.url, headers: request.headers, data: JSON.parse(request.data) as unknown });
      const reply = fake.reply ?? { status: 200, responseText: '{"ok":true}' };
      request.onload({ ...reply, finalUrl: request.url });
    },
  };
  const done = runInNewContext(SOURCE, sandbox) as Promise<unknown>;
  return { document, values, menu, badges, logs, done, requests };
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

  it("takes it on the old address too, which serves the same deployment", () => {
    const page = open(`${OLD_DEPLOYED}/problems/2227A`, { origin: PREVIEW });

    expect(submit(page)).toBe(true);
    expect(page.values.get("handoff")).toMatchObject(SUBMIT);
  });

  it("on the old address, its menu entry says the new address is the one used", () => {
    const page = open(`${OLD_DEPLOYED}/problems/2227A`, { origin: PREVIEW });

    page.menu.get("Use this site as my dashboard address")?.();

    expect(page.badges).toEqual([`Kernel: Submit and statements now go to ${DEPLOYED}`]);
  });

  it("takes it on a preview of the renamed project once that's the address", () => {
    const page = open(`${KERNEL_PREVIEW}/problems/2227A`, { origin: KERNEL_PREVIEW });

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

  it.each([
    ["https://cp-dashboard-mu.vercel.app.example.com/"],
    ["https://kernel-asish.vercel.app.example.com/"],
    // Anyone can name a Vercel project kernel-something or cp-dashboard-something; only this team's previews count.
    ["https://kernel-os.vercel.app/"],
    ["https://cp-dashboard-clone.vercel.app/"],
  ])("does nothing on %s, a lookalike of the dashboard's name", (address) => {
    const page = open(address);

    expect(submit(page)).toBe(false);
    expect(page.logs).toEqual([]);
    expect(page.menu.size).toBe(0);
  });
});

describe("where the userscript sends what it reads", () => {
  const sendRegistrations = async (stored: Record<string, unknown>) => {
    const rows: ContestRowFake[] = [{ id: "2306", text: "Hello 2027 … Register » x812", register: "Register »" }];
    const page = open("https://codeforces.com/contests", { token: "secret-token", ...stored }, { signedIn: true, rows });
    await page.done;
    return page.requests;
  };

  it("sends to the new address when the old one was saved as the address", async () => {
    const [request] = await sendRegistrations({ origin: OLD_DEPLOYED });

    expect(request?.url).toBe(`${DEPLOYED}/api/contests/registrations`);
  });

  it.each([[DEPLOYED], [OLD_DEPLOYED]])("never sends the Vercel bypass secret to %s", async (origin) => {
    const [request] = await sendRegistrations({ origin, bypass: "bypass-secret" });

    expect(request?.headers).not.toHaveProperty("x-vercel-protection-bypass");
  });

  it("sends the Vercel bypass secret to a preview set as the address", async () => {
    const [request] = await sendRegistrations({ origin: PREVIEW, bypass: "bypass-secret" });

    expect(request?.url).toBe(`${PREVIEW}/api/contests/registrations`);
    expect(request?.headers).toHaveProperty("x-vercel-protection-bypass", "bypass-secret");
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

describe("the userscript on Codeforces' contests page", () => {
  const ROWS: ContestRowFake[] = [
    { id: "2301", text: "Good Bye 2026 … Registration completed x27191", register: undefined },
    { id: "2306", text: "Hello 2027 … Register » x812", register: "Register »" },
    // Registration not open yet: the row says nothing either way.
    { id: "2307", text: "Codeforces Round (Div. 2) … Before registration 2 days" },
    { id: "abc", text: "Registration completed" },
  ];

  it("sends whether you're registered for each round that says, with the capture token", async () => {
    const page = open("https://codeforces.com/contests", { token: "secret-token" }, { signedIn: true, rows: ROWS });
    await page.done;

    expect(page.requests).toEqual([
      {
        url: `${DEPLOYED}/api/contests/registrations`,
        headers: { "content-type": "application/json", authorization: "Bearer secret-token" },
        data: {
          contests: [
            { contestId: "2301", registered: true },
            { contestId: "2306", registered: false },
          ],
        },
      },
    ]);
    expect(page.badges).toEqual(["Registrations sent to Kernel"]);
  });

  it("reads nothing while you're signed out, when every round offers Register", async () => {
    const page = open("https://codeforces.com/contests/2301", { token: "secret-token" }, { signedIn: false, rows: ROWS });
    await page.done;

    expect(page.requests).toEqual([]);
    expect(page.logs.at(-1)).toMatch(/signed out of Codeforces/);
  });

  it("sends nothing when no round says, and says so in the console", async () => {
    const page = open("https://codeforces.com/contests", { token: "secret-token" }, { signedIn: true, rows: [ROWS[2]!] });
    await page.done;

    expect(page.requests).toEqual([]);
    expect(page.logs.at(-1)).toMatch(/no round on this page says whether you're registered/);
  });

  it("leaves a round whose registration has closed alone, so the answer read before stands", async () => {
    // As the real page showed Good Bye 2026 after its start, signed in: closed for everyone, registered or not.
    const closed: ContestRowFake = { id: "2301", text: "Good Bye 2026 … Registration closed x30472" };
    const page = open("https://codeforces.com/contests", { token: "secret-token" }, { signedIn: true, rows: [closed] });
    await page.done;

    expect(page.requests).toEqual([]);
    expect(page.logs.at(-1)).toMatch(/no round on this page says whether you're registered/);
  });

  it("says why when the dashboard refuses", async () => {
    const page = open(
      "https://codeforces.com/contests",
      { token: "wrong" },
      { signedIn: true, rows: ROWS, reply: { status: 401, responseText: '{"ok":false,"error":"Wrong token."}' } },
    );
    await page.done;

    expect(page.badges).toEqual(["Kernel: Wrong token."]);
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

  it("keeps the name and namespace 1.3.0 was installed with, so Violentmonkey updates it in place", () => {
    // Violentmonkey knows a script by these two: changing either installs a second copy, without your token.
    expect(field("name")).toEqual(["CP Dashboard: save Codeforces statements"]);
    expect(field("namespace")).toEqual(["https://cp-dashboard-mu.vercel.app"]);
  });

  it("updates from the new address, and may reach both", () => {
    expect(field("updateURL")).toEqual([`${DEPLOYED}/capture.user.js`]);
    expect(field("downloadURL")).toEqual([`${DEPLOYED}/capture.user.js`]);
    expect(field("connect")).toEqual(expect.arrayContaining(["kernel-asish.vercel.app", "cp-dashboard-mu.vercel.app"]));
  });

  it("says Kernel wherever it names the app, apart from the pinned name", () => {
    // Comments may tell the history; metadata (`// @…`) and code are what you see.
    const comment = /^\s*(?:\/\/(?! @)|\/?\*)/;
    const named = SOURCE.split("\n").filter((line) => line.includes("CP Dashboard") && !comment.test(line));

    expect(named).toEqual(["// @name         CP Dashboard: save Codeforces statements"]);
  });

  it("has only match patterns Violentmonkey reads without a warning", () => {
    for (const pattern of field("match")) {
      const [, host] = /^(?:https?|\*):\/\/([^/]+)\//.exec(pattern) ?? [];
      expect(host, pattern).toMatch(/^(?:\*|(?:\*\.)?[^*/]+)$/);
    }
  });

  it.each([
    [`${DEPLOYED}/problems/2227A`],
    [`${OLD_DEPLOYED}/problems/2227A`],
    [`${PREVIEW}/problems/2227A`],
    [`${KERNEL_PREVIEW}/problems/2227A`],
    [`${OTHER_PREVIEW}/`],
    ["http://localhost:3000/problems/2227A"],
    ["https://codeforces.com/problemset/problem/2227/A"],
    ["https://codeforces.com/contest/2227/problem/A"],
    ["https://codeforces.com/gym/102035/problem/A"],
    ["https://codeforces.com/contest/2227/submit/A"],
    ["https://codeforces.com/contest/2227/submit"],
    ["https://codeforces.com/gym/102035/submit/A"],
    ["https://codeforces.com/problemset/submit"],
    ["https://codeforces.com/contests"],
    ["https://codeforces.com/contests/2301"],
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
