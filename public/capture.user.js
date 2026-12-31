// ==UserScript==
// @name         CP Dashboard: save Codeforces statements
// @namespace    https://cp-dashboard-mu.vercel.app
// @version      1.4.0
// @description  When you open a Codeforces problem, saves its statement to Kernel; when you submit from Kernel, fills in Codeforces' submit form for you to check and send.
// @match        https://codeforces.com/problemset/problem/*
// @match        https://codeforces.com/contest/*/problem/*
// @match        https://codeforces.com/gym/*/problem/*
// @match        https://codeforces.com/contest/*/submit*
// @match        https://codeforces.com/gym/*/submit*
// @match        https://codeforces.com/problemset/submit*
// @match        https://codeforces.com/contests*
// @match        https://kernel-asish.vercel.app/*
// @match        https://cp-dashboard-mu.vercel.app/*
// @match        https://*.vercel.app/*
// @match        http://localhost:3000/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      kernel-asish.vercel.app
// @connect      cp-dashboard-mu.vercel.app
// @connect      vercel.app
// @connect      localhost
// @run-at       document-idle
// @downloadURL  https://kernel-asish.vercel.app/capture.user.js
// @updateURL    https://kernel-asish.vercel.app/capture.user.js
// ==/UserScript==

/* global GM_xmlhttpRequest, GM_getValue, GM_setValue, GM_deleteValue, GM_registerMenuCommand, unsafeWindow */

// Runs in your own browser on pages you open. On a Codeforces problem it
// reads the problem and sends it to Kernel with your capture token. On
// Kernel it takes the code Submit hands over, and on Codeforces' submit page
// it fills that code in for you to check; it never clicks Submit.
//
// Kernel was called CP Dashboard. The @name and @namespace above are the ones
// the script was installed with: Violentmonkey knows a script by those two,
// so they stay, and each update replaces the installed copy, token and all.
(async () => {
  "use strict";

  const VERSION = "1.4.0";
  const LOG = "[Kernel]";
  const DASHBOARD = "https://kernel-asish.vercel.app";
  /**
   * Kernel's first address, from when it was CP Dashboard. It serves the same
   * deployment, so its pages count as the deployed dashboard's, and an address
   * saved as it means the new one.
   */
  const OLD_DASHBOARD = "https://cp-dashboard-mu.vercel.app";
  const isDeployed = (origin) => origin === DASHBOARD || origin === OLD_DASHBOARD;
  /**
   * The dashboard's pages besides the deployed one: a Vercel preview, or `npm run dev`.
   * Previews are this team's (asish5), under the project's old name or its new one.
   */
  const PREVIEW_SITE = /^https:\/\/(?:cp-dashboard|kernel)-[a-z0-9-]+-asish5\.vercel\.app$/;
  const LOCAL_SITE = "http://localhost:3000";
  /** Read when it's used, never kept: the menu changes it while pages are open. */
  const dashboardAddress = () => {
    const saved = GM_getValue("origin", DASHBOARD);
    return saved === OLD_DASHBOARD ? DASHBOARD : saved;
  };
  const KINDS = { "input-specification": "input", "output-specification": "output", interaction: "interaction", note: "note" };
  /** The workspace's Submit hands over its code with this event (lib/workspace/handoff.ts). */
  const HANDOFF_EVENT = "cp-dashboard:submit";
  const HANDOFF_KEY = "handoff";
  /** A handoff this old fills nothing in: that Submit was a while ago, and the workspace has stopped watching it. */
  const HANDOFF_TTL_MS = 10 * 60_000;
  const PROBLEM_ID = /^(\d{1,6})([A-Z][A-Z0-9]{0,3})$/;
  /**
   * Codeforces' language for each of the workspace's, best first (milestone 6,
   * decision 5), in its older and newer names ("GNU G++20 13.2 (64 bit,
   * winlibs)", "C++20 (GCC 13-64)"). Anchored, so a Clang build never matches.
   */
  const LANGUAGE_PICKS = {
    cpp: [
      /^GNU G\+\+20\b.*64/i,
      /^C\+\+20 \(GCC\b.*64/i,
      /^GNU G\+\+20\b/i,
      /^C\+\+20 \(GCC\b/i,
      /^GNU G\+\+2\d/i,
      /^C\+\+2\d \(GCC\b/i,
      /^GNU G\+\+/i,
      /^C\+\+\d* \(GCC\b/i,
    ],
    python: [/PyPy 3.*64/i, /PyPy 3/i, /^Python 3/i],
  };

  // The script is matched on every vercel.app site, so this is where it decides the page is none of its business.
  if (location.hostname !== "codeforces.com") {
    if (isDeployed(location.origin) || location.origin === LOCAL_SITE || PREVIEW_SITE.test(location.origin)) takeHandoffs();
    return;
  }

  const ORIGIN = dashboardAddress();
  const ENDPOINT = `${ORIGIN}/api/statements`;

  GM_registerMenuCommand("Set the Kernel capture token", () => {
    const token = window.prompt("Paste your STATEMENT_CAPTURE_TOKEN");
    if (token) GM_setValue("token", token.trim());
  });
  // For a dashboard that isn't the deployed one: a Vercel preview, or http://localhost:3000.
  // Any link on that site will do; empty goes back to the deployed dashboard.
  GM_registerMenuCommand("Send to another dashboard address", () => {
    const answer = window.prompt("Dashboard address (empty for the deployed one)", dashboardAddress());
    if (answer === null) return;
    GM_setValue("origin", originOf(answer.trim()) ?? DASHBOARD);
    badge(`Kernel: statements go to ${dashboardAddress()}`, true);
  });
  // Vercel keeps preview deployments behind its login. A "Protection Bypass for Automation"
  // secret lets these requests through; it is sent only to an address set above, never to
  // the deployed dashboard. Empty removes it.
  GM_registerMenuCommand("Set a Vercel bypass secret (previews only)", () => {
    const secret = window.prompt("Paste a Protection Bypass for Automation secret (empty removes it)", "");
    if (secret !== null) GM_setValue("bypass", secret.trim());
  });

  if (/^\/(?:contest\/\d+|gym\/\d+|problemset)\/submit(?:\/|$)/.test(location.pathname)) return fillSubmitForm();

  const token = GM_getValue("token", "");
  if (!token) return badge("Kernel: set the capture token in the Violentmonkey menu.", false);

  const headers = { "content-type": "application/json", authorization: `Bearer ${token}` };
  const bypass = isDeployed(ORIGIN) ? "" : GM_getValue("bypass", "");
  if (bypass) headers["x-vercel-protection-bypass"] = bypass;

  if (/^\/contests(?:\/|$)/.test(location.pathname)) return sendRegistrations();

  // The page as Codeforces sent it, before MathJax drew the math, so its TeX is still $$$…$$$.
  let page;
  try {
    const response = await fetch(location.href, { credentials: "include" });
    if (!response.ok) return badge(`Kernel: couldn't re-read this page (HTTP ${response.status}).`, false);
    page = new DOMParser().parseFromString(await response.text(), "text/html");
  } catch {
    return badge("Kernel: couldn't re-read this page. Reload it to try again.", false);
  }
  const statement = page.querySelector(".problem-statement");
  if (!statement) return badge("Kernel: no statement on this page to save.", false);

  const header = statement.querySelector(".header");
  const sections = [...statement.children]
    .filter((part) => !part.classList.contains("header") && !part.classList.contains("sample-tests"))
    .map(section);
  // The samples from the page on screen, where each line is laid out.
  const samples = [...document.querySelectorAll(".problem-statement .sample-test")].flatMap((test) => {
    const outputs = test.querySelectorAll(".output pre");
    return [...test.querySelectorAll(".input pre")].map((pre, k) => ({
      input: lines(pre),
      output: outputs[k] ? lines(outputs[k]) : "",
    }));
  });

  GM_xmlhttpRequest({
    method: "POST",
    url: ENDPOINT,
    headers,
    data: JSON.stringify({
      url: location.href,
      title: text(header?.querySelector(".title")),
      timeLimit: property(".time-limit"),
      memoryLimit: property(".memory-limit"),
      sections,
      samples,
    }),
    onload: report,
    onerror: () => badge("Kernel: couldn't reach the dashboard.", false),
  });
  return undefined;

  /**
   * On Codeforces' contests page: whether you're registered for each upcoming
   * round, as the page shows it to you signed in, sent to the dashboard so its
   * banner can say so (Codeforces' API can't tell). "Registration completed"
   * means registered; a "Register »" link means not; anything else
   * (registration not open yet, or closed) says nothing. Signed out, every
   * round offers Register », so nothing is read then.
   */
  function sendRegistrations() {
    if (!document.querySelector('a[href*="/logout"]')) {
      return log("you're signed out of Codeforces, so your registrations weren't read.");
    }
    const contests = readRegistrations();
    if (contests.length === 0) return log("no round on this page says whether you're registered.");
    GM_xmlhttpRequest({
      method: "POST",
      url: `${ORIGIN}/api/contests/registrations`,
      headers,
      data: JSON.stringify({ contests }),
      onload: (reply) => {
        const body = parseJson(reply.responseText);
        if (reply.status === 200 && body?.ok === true) {
          log(`sent your registration for ${contests.length} round(s).`);
          return badge("Registrations sent to Kernel", true);
        }
        return report(reply);
      },
      onerror: () => badge("Kernel: couldn't reach the dashboard.", false),
    });
    return undefined;
  }

  /** Each round row's registration, as { contestId, registered }; rows that don't say are left out. */
  function readRegistrations() {
    return [...document.querySelectorAll("tr[data-contestid]")].flatMap((row) => {
      const contestId = row.getAttribute("data-contestid") ?? "";
      if (!/^\d{1,6}$/.test(contestId)) return [];
      if (/Registration completed/i.test(row.textContent ?? "")) return [{ contestId, registered: true }];
      const link = row.querySelector(`a[href^="/contestRegistration/${contestId}"]`);
      if (link && /Register/i.test(link.textContent ?? "")) return [{ contestId, registered: false }];
      return [];
    });
  }

  /**
   * Saved only when the dashboard itself says so. Vercel's login answers a
   * protected preview with a redirect to its own page, which can end in a
   * 200 that has nothing to do with the dashboard.
   */
  function report(reply) {
    const body = parseJson(reply.responseText);
    if (reply.status === 200 && body?.ok === true) return badge("Saved to Kernel", true);
    if (typeof body?.error === "string") return badge(`Kernel: ${body.error}`, false);
    const leftTheDashboard = typeof reply.finalUrl === "string" && !reply.finalUrl.startsWith(ORIGIN);
    if (leftTheDashboard || reply.status === 401 || reply.status === 403) {
      return badge("Kernel: Vercel's login stopped this. Set a bypass secret in the Violentmonkey menu.", false);
    }
    return badge(`Kernel: HTTP ${reply.status}`, false);
  }

  /**
   * On a dashboard page: keeps the code Submit hands over, for the submit page
   * to fill in. Cancelling the event tells the page it was taken. Anyone can
   * name a site kernel-something, so only your own dashboard is taken from:
   * the deployed one (at either address), and the address set in the menu,
   * checked at the press (the page may have loaded before you set it).
   */
  function takeHandoffs() {
    // For a preview or localhost not yet set as the address: one click, on the page itself.
    GM_registerMenuCommand("Use this site as my dashboard address", () => {
      GM_setValue("origin", location.origin);
      badge(`Kernel: Submit and statements now go to ${dashboardAddress()}`, true);
    });
    log(`${VERSION} is listening for Submit on ${location.origin}; your dashboard address is ${dashboardAddress()}.`);

    document.addEventListener(HANDOFF_EVENT, (event) => {
      const address = dashboardAddress();
      if (!isDeployed(location.origin) && location.origin !== address) {
        warn(`ignored Submit from ${location.origin}: your dashboard address is ${address}.`);
        badge(
          `Kernel: this site isn't your dashboard address (${address}), so Submit wasn't filled in. ` +
            'Choose "Use this site as my dashboard address" in the Violentmonkey menu, then Submit again.',
          false,
        );
        return;
      }
      const handoff = parseHandoff(event.detail);
      if (!handoff) {
        warn(`ignored Submit: it wasn't a problem id, a language and its code (detail is ${describe(event.detail)}).`);
        return;
      }
      try {
        GM_setValue(HANDOFF_KEY, { ...handoff, at: Date.now() });
      } catch (error) {
        console.error(LOG, "couldn't keep the code for Codeforces' submit page:", error);
        return;
      }
      event.preventDefault();
      log(`took the code for ${handoff.problemId}; Codeforces' submit page fills it in for the next 10 minutes.`);
    });
  }

  /** What Submit handed over, if it's what Submit sends: a problem, a language and its code. */
  function parseHandoff(detail) {
    const value = typeof detail === "string" ? parseJson(detail) : null;
    if (!value || typeof value !== "object") return null;
    const { problemId, language, code } = value;
    const valid =
      typeof problemId === "string" &&
      PROBLEM_ID.test(problemId) &&
      Object.hasOwn(LANGUAGE_PICKS, language) &&
      typeof code === "string" &&
      code.trim() !== "" &&
      code.length <= 65_536;
    return valid ? { problemId, language, code } : null;
  }

  /**
   * On Codeforces' submit page: fills in what the workspace's Submit handed
   * over, if it's recent and for this page's problem, and says so. The click
   * on Submit stays yours, after any check Codeforces asks for.
   */
  async function fillSubmitForm() {
    // Quiet when there's nothing to fill in (most visits to this page): the console says why.
    const handoff = GM_getValue(HANDOFF_KEY, null);
    if (!handoff) {
      return log(
        "nothing to fill in: no Submit from the dashboard is waiting. " +
          "If you pressed Submit just now, the dashboard page's console says what happened to it.",
      );
    }
    if (typeof handoff.at !== "number" || !PROBLEM_ID.test(handoff.problemId ?? "")) {
      return warn("nothing to fill in: the stored Submit isn't a problem and a time.");
    }
    const [, contestId, index] = PROBLEM_ID.exec(handoff.problemId);
    const page = /^\/(?:contest|gym)\/(\d+)\/submit(?:\/([A-Za-z0-9]+))?/.exec(location.pathname);
    const forThisPage = !page || (page[1] === contestId && (!page[2] || page[2].toUpperCase() === index));
    const stale = Date.now() - handoff.at > HANDOFF_TTL_MS;
    if (stale) GM_deleteValue(HANDOFF_KEY);
    // Another contest's page, or another problem's: a fresh handoff waits for its own.
    if (!forThisPage) return log(`left the waiting Submit for ${handoff.problemId} alone: this is another problem's page.`);
    if (stale) {
      return badge("Kernel: that Submit was over 10 minutes ago, so nothing was filled in. Submit again from the workspace.", false);
    }

    const pageWindow = typeof unsafeWindow === "undefined" ? window : unsafeWindow;
    const languageSelect = await waitFor(() => document.querySelector('select[name="programTypeId"]'));
    const form = languageSelect?.closest("form");
    const source = form?.querySelector('textarea[name="source"]') ?? document.getElementById("sourceCodeTextarea");
    if (!form || !source) {
      return badge("Kernel: this submit form didn't load as expected. Paste your code from the clipboard.", false);
    }

    const indexSelect = form.querySelector('select[name="submittedProblemIndex"]');
    const codeInput = form.querySelector('input[name="submittedProblemCode"]');
    if (indexSelect) {
      const option = [...indexSelect.options].find((entry) => entry.value.toUpperCase() === index);
      if (!option) return badge(`Kernel: problem ${index} isn't in this submit form.`, false);
      indexSelect.value = option.value;
    } else if (codeInput) {
      codeInput.value = handoff.problemId;
    }

    // No change events: one on these selects can reset Codeforces' editor.
    const language = pickLanguage(languageSelect, handoff.language);
    if (language) languageSelect.value = language.value;

    // Codeforces keeps its Ace editor and the textarea the form sends in step: Ace first, then the textarea.
    if (document.getElementById("editor")) await waitFor(() => pageWindow.ace);
    try {
      pageWindow.ace?.edit("editor")?.setValue(handoff.code, -1);
    } catch {
      // The editor is switched off, or not Ace: the textarea still holds what the form sends.
    }
    source.value = handoff.code;
    GM_deleteValue(HANDOFF_KEY);
    return badge(
      language
        ? `Filled in by Kernel (${language.text}). Check it, then click Submit.`
        : "Filled in by Kernel. Pick the language, then click Submit.",
      true,
    );
  }

  /** The submit form's option for the workspace's language: the best Codeforces has. */
  function pickLanguage(select, language) {
    const options = [...select.options];
    for (const pattern of LANGUAGE_PICKS[language] ?? []) {
      const option = options.find((entry) => pattern.test((entry.textContent ?? "").trim()));
      if (option) return { value: option.value, text: option.textContent.trim() };
    }
    return null;
  }

  /** What `find` finds, waiting up to 5 s for the page to set it up; null if it never does. */
  function waitFor(find) {
    return new Promise((resolve) => {
      const started = Date.now();
      const look = () => {
        const found = find();
        if (found || Date.now() - started > 5_000) resolve(found ?? null);
        else setTimeout(look, 100);
      };
      look();
    });
  }

  function section(part) {
    const copy = part.cloneNode(true);
    const heading = copy.querySelector(":scope > .section-title");
    const title = heading ? heading.textContent.trim() : "";
    heading?.remove();
    const kind = part.className === "" ? "legend" : (KINDS[part.className] ?? "other");
    return title ? { kind, title, html: copy.innerHTML } : { kind, html: copy.innerHTML };
  }

  function property(selector) {
    const field = header?.querySelector(selector);
    if (!field) return null;
    const copy = field.cloneNode(true);
    copy.querySelector(".property-title")?.remove();
    return copy.textContent.trim();
  }

  function text(element) {
    return element ? element.textContent.trim() : "";
  }

  function lines(pre) {
    const rows = pre.querySelectorAll(".test-example-line");
    return rows.length ? `${[...rows].map((row) => row.textContent).join("\n")}\n` : pre.innerText;
  }

  function parseJson(text) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  /** The site part of a pasted link, or null when it isn't an http(s) link. */
  function originOf(link) {
    try {
      const url = new URL(link);
      return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
    } catch {
      return null;
    }
  }

  /** For the browser's console: Violentmonkey's page or the dashboard's, wherever this runs. */
  function log(...parts) {
    console.info(LOG, ...parts);
    return undefined;
  }

  function warn(...parts) {
    console.warn(LOG, ...parts);
    return undefined;
  }

  /** What an event's detail was, without printing a whole program: its type and size. */
  function describe(detail) {
    return typeof detail === "string" ? `a string of ${detail.length} characters` : detail === null ? "null" : typeof detail;
  }

  function badge(message, ok) {
    const note = document.createElement("div");
    note.textContent = message;
    note.style.cssText =
      "position:fixed;right:16px;bottom:16px;z-index:99999;padding:8px 12px;border-radius:8px;" +
      `font:13px/1.4 sans-serif;color:#fff;background:${ok ? "#2e6b3f" : "#8a4433"}`;
    document.body.append(note);
    setTimeout(() => note.remove(), 4000);
    return undefined;
  }
})();
