// ==UserScript==
// @name         CP Dashboard: save Codeforces statements
// @namespace    https://cp-dashboard-mu.vercel.app
// @version      1.1.0
// @description  When you open a Codeforces problem, saves its statement to your CP Dashboard, so the workspace can show it.
// @match        https://codeforces.com/problemset/problem/*
// @match        https://codeforces.com/contest/*/problem/*
// @match        https://codeforces.com/gym/*/problem/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      cp-dashboard-mu.vercel.app
// @connect      vercel.app
// @connect      localhost
// @run-at       document-idle
// @downloadURL  https://cp-dashboard-mu.vercel.app/capture.user.js
// @updateURL    https://cp-dashboard-mu.vercel.app/capture.user.js
// ==/UserScript==

/* global GM_xmlhttpRequest, GM_getValue, GM_setValue, GM_registerMenuCommand */

// Runs in your own browser on pages you open: it reads the problem and sends
// it to your dashboard with your capture token. Nothing else.
(async () => {
  "use strict";

  const DASHBOARD = "https://cp-dashboard-mu.vercel.app";
  const ORIGIN = GM_getValue("origin", DASHBOARD);
  const ENDPOINT = `${ORIGIN}/api/statements`;
  const KINDS = { "input-specification": "input", "output-specification": "output", interaction: "interaction", note: "note" };

  GM_registerMenuCommand("Set the CP Dashboard capture token", () => {
    const token = window.prompt("Paste your STATEMENT_CAPTURE_TOKEN");
    if (token) GM_setValue("token", token.trim());
  });
  // For a dashboard that isn't the deployed one: a Vercel preview, or http://localhost:3000.
  // Any link on that site will do; empty goes back to the deployed dashboard.
  GM_registerMenuCommand("Send to another dashboard address", () => {
    const answer = window.prompt("Dashboard address (empty for the deployed one)", GM_getValue("origin", DASHBOARD));
    if (answer === null) return;
    const origin = originOf(answer.trim()) ?? DASHBOARD;
    GM_setValue("origin", origin);
    badge(`CP Dashboard: statements go to ${origin}`, true);
  });
  // Vercel keeps preview deployments behind its login. A "Protection Bypass for Automation"
  // secret lets these requests through; it is sent only to an address set above, never to
  // the deployed dashboard. Empty removes it.
  GM_registerMenuCommand("Set a Vercel bypass secret (previews only)", () => {
    const secret = window.prompt("Paste a Protection Bypass for Automation secret (empty removes it)", "");
    if (secret !== null) GM_setValue("bypass", secret.trim());
  });

  const token = GM_getValue("token", "");
  if (!token) return badge("CP Dashboard: set the capture token in the Violentmonkey menu.", false);

  // The page as Codeforces sent it, before MathJax drew the math, so its TeX is still $$$…$$$.
  let page;
  try {
    const response = await fetch(location.href, { credentials: "include" });
    if (!response.ok) return badge(`CP Dashboard: couldn't re-read this page (HTTP ${response.status}).`, false);
    page = new DOMParser().parseFromString(await response.text(), "text/html");
  } catch {
    return badge("CP Dashboard: couldn't re-read this page. Reload it to try again.", false);
  }
  const statement = page.querySelector(".problem-statement");
  if (!statement) return badge("CP Dashboard: no statement on this page to save.", false);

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

  const headers = { "content-type": "application/json", authorization: `Bearer ${token}` };
  const bypass = ORIGIN === DASHBOARD ? "" : GM_getValue("bypass", "");
  if (bypass) headers["x-vercel-protection-bypass"] = bypass;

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
    onerror: () => badge("CP Dashboard: couldn't reach the dashboard.", false),
  });
  return undefined;

  /**
   * Saved only when the dashboard itself says so. Vercel's login answers a
   * protected preview with a redirect to its own page, which can end in a
   * 200 that has nothing to do with the dashboard.
   */
  function report(reply) {
    const body = parseJson(reply.responseText);
    if (reply.status === 200 && body?.ok === true) return badge("Saved to CP Dashboard", true);
    if (typeof body?.error === "string") return badge(`CP Dashboard: ${body.error}`, false);
    const leftTheDashboard = typeof reply.finalUrl === "string" && !reply.finalUrl.startsWith(ORIGIN);
    if (leftTheDashboard || reply.status === 401 || reply.status === 403) {
      return badge("CP Dashboard: Vercel's login stopped this. Set a bypass secret in the Violentmonkey menu.", false);
    }
    return badge(`CP Dashboard: HTTP ${reply.status}`, false);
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
