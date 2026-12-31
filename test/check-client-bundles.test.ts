import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SECRET_NAMES, findLeaks, listServedFiles } from "../scripts/check-client-bundles.mjs";

// A stand-in secret: long enough to be searched for, not shaped like a real key.
const CRON_SECRET = "test-only-cron-secret-0123456789abcdef";

/** Stands in for .next. */
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "client-bundles-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function output(file: string, text: string): void {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

describe("SECRET_NAMES", () => {
  it("covers every secret the server holds, the workspace's included", () => {
    expect(SECRET_NAMES).toEqual([
      "SUPABASE_SECRET_KEY",
      "CRON_SECRET",
      "STATEMENT_CAPTURE_TOKEN",
      "VERCEL_OIDC_TOKEN",
      "GITHUB_SOLUTIONS_TOKEN",
      "CF_API_SECRET",
      "GOOGLE_CLIENT_SECRET",
      "GOOGLE_TOKEN_KEY",
    ]);
  });
});

describe("findLeaks", () => {
  it("finds the capture token's value too", () => {
    const token = "test-only-capture-token-0123456789abcdef";
    output("static/chunks/workspace.js", `fetch("/api/statements",{headers:{authorization:"Bearer ${token}"}})`);

    expect(findLeaks(dir, { STATEMENT_CAPTURE_TOKEN: token })).toEqual([
      "static/chunks/workspace.js contains the value of STATEMENT_CAPTURE_TOKEN",
    ]);
  });

  it("passes output that holds no secret", () => {
    output("static/chunks/app.js", 'const url="https://abc.supabase.co";');
    output("server/app/today.html", "<p>Last synced 4 min ago</p>");

    expect(findLeaks(dir, { CRON_SECRET })).toEqual([]);
  });

  it("flags every bundle that names a server secret", () => {
    output("static/chunks/page.js", "const key=process.env.SUPABASE_SECRET_KEY;");
    output("static/chunks/route.js", "const auth=process.env.CRON_SECRET;");

    expect(findLeaks(dir, {})).toEqual([
      "static/chunks/page.js names SUPABASE_SECRET_KEY",
      "static/chunks/route.js names CRON_SECRET",
    ]);
  });

  it("flags a secret's value inlined under any name, without repeating the value", () => {
    output("static/chunks/page.js", `const header="Bearer ${CRON_SECRET}";`);

    const leaks = findLeaks(dir, { CRON_SECRET: `${CRON_SECRET}\n` });

    expect(leaks).toEqual(["static/chunks/page.js contains the value of CRON_SECRET"]);
    expect(leaks.join("\n")).not.toContain(CRON_SECRET);
  });

  it("flags a secret in a prerendered page, its RSC payload or its headers", () => {
    output("static/chunks/app.js", "export {};");
    output("server/app/today.html", `<pre>${CRON_SECRET}</pre>`);
    output("server/app/today.meta", '{"headers":{"x-debug":"CRON_SECRET"}}');
    output("server/app/today.segments/_full.segment.rsc", `0:["${CRON_SECRET}"]`);

    expect(findLeaks(dir, { CRON_SECRET })).toEqual([
      "server/app/today.html contains the value of CRON_SECRET",
      "server/app/today.meta names CRON_SECRET",
      "server/app/today.segments/_full.segment.rsc contains the value of CRON_SECRET",
    ]);
  });

  it("doesn't search for a value too short to be a real secret", () => {
    output("static/chunks/page.js", 'const mode="test";');

    expect(findLeaks(dir, { CRON_SECRET: "test" })).toEqual([]);
  });

  it("reads only what browsers are sent, never the server's own code", () => {
    output("static/media/font.woff2", "SUPABASE_SECRET_KEY");
    output("static/chunks/app.js", "export {};");
    output("server/app/today/page.js", "const key=process.env.SUPABASE_SECRET_KEY;");
    output("server/app/today.html", "<p>Today</p>");

    expect(listServedFiles(dir)).toEqual([
      path.join("server", "app", "today.html"),
      path.join("static", "chunks", "app.js"),
    ]);
    expect(findLeaks(dir, {})).toEqual([]);
  });

  it("fails when there are no bundles to check", () => {
    output("server/app/today.html", "<p>Today</p>");

    expect(() => findLeaks(dir, {})).toThrow("No JavaScript bundles under");
  });
});
