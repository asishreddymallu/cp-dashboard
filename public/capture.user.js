// ==UserScript==
// @name         CP Dashboard: save Codeforces statements
// @namespace    https://cp-dashboard-mu.vercel.app
// @version      1.0.0
// @description  When you open a Codeforces problem, saves its statement to your CP Dashboard, so the workspace can show it.
// @match        https://codeforces.com/problemset/problem/*
// @match        https://codeforces.com/contest/*/problem/*
// @match        https://codeforces.com/gym/*/problem/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      cp-dashboard-mu.vercel.app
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
  const ENDPOINT = `${GM_getValue("origin", DASHBOARD)}/api/statements`;
  const KINDS = { "input-specification": "input", "output-specification": "output", interaction: "interaction", note: "note" };

  GM_registerMenuCommand("Set the CP Dashboard capture token", () => {
    const token = window.prompt("Paste your STATEMENT_CAPTURE_TOKEN");
    if (token) GM_setValue("token", token.trim());
  });
  // For trying a dashboard that isn't deployed yet, such as http://localhost:3000. Empty goes back.
  GM_registerMenuCommand("Send to another dashboard address", () => {
    const origin = window.prompt("Dashboard address (empty for the deployed one)", GM_getValue("origin", DASHBOARD));
    if (origin === null) return;
    GM_setValue("origin", /^https?:\/\/[^/]+$/.test(origin.trim()) ? origin.trim() : DASHBOARD);
  });

  const token = GM_getValue("token", "");
  if (!token) return badge("CP Dashboard: set the capture token in the Violentmonkey menu.", false);

  // The page as Codeforces sent it, before MathJax drew the math, so its TeX is still $$$…$$$.
  const response = await fetch(location.href, { credentials: "include" });
  const page = new DOMParser().parseFromString(await response.text(), "text/html");
  const statement = page.querySelector(".problem-statement");
  if (!statement) return undefined;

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
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    data: JSON.stringify({
      url: location.href,
      title: text(header?.querySelector(".title")),
      timeLimit: property(".time-limit"),
      memoryLimit: property(".memory-limit"),
      sections,
      samples,
    }),
    onload: (reply) =>
      badge(reply.status === 200 ? "Saved to CP Dashboard" : `CP Dashboard: ${errorOf(reply)}`, reply.status === 200),
    onerror: () => badge("CP Dashboard: couldn't reach the dashboard.", false),
  });
  return undefined;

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

  function errorOf(reply) {
    try {
      return JSON.parse(reply.responseText).error;
    } catch {
      return `HTTP ${reply.status}`;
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
