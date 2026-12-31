// Fails the build when a server secret reaches the browser.
//
//   next build && node scripts/check-client-bundles.mjs [.next]
//
// Reads every file Next.js serves to browsers: the JavaScript bundles
// (.next/static), and the prerendered pages with their RSC payloads and
// headers (.next/server/app). It looks for the names of the server's secrets,
// and for their values when the build has them (Vercel builds do). It reports
// file names, never a value. The "server-only" imports in lib/env.ts and
// lib/supabase/admin.ts should make a leak impossible; this proves it on the
// real output.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Secrets that only the server may hold: nothing a browser is sent may name them or contain their values. */
export const SECRET_NAMES = [
  "SUPABASE_SECRET_KEY",
  "CRON_SECRET",
  "STATEMENT_CAPTURE_TOKEN",
  "VERCEL_OIDC_TOKEN",
  "GITHUB_SOLUTIONS_TOKEN",
  "CF_API_SECRET",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_TOKEN_KEY",
];

/** Shorter values aren't searched for: they could turn up by chance. */
const MIN_VALUE_LENGTH = 16;

const BUNDLES = "static";

/**
 * What browsers are sent, by folder under .next. The server's own code sits
 * beside the prerendered pages in server/app and is left out: it may name its
 * secrets.
 */
const SERVED = [
  { folder: BUNDLES, extensions: [".js"] },
  { folder: path.join("server", "app"), extensions: [".html", ".rsc", ".meta", ".body"] },
];

/**
 * Every file under `root` (the build's .next folder) that browsers are sent,
 * relative to it.
 *
 * @param {string} root
 * @returns {string[]}
 */
export function listServedFiles(root) {
  return SERVED.flatMap(({ folder, extensions }) => {
    const dir = path.join(root, folder);
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && extensions.some((extension) => entry.name.endsWith(extension)))
      .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)));
  }).sort();
}

/**
 * One line per leak in what browsers are sent from `root`, naming the file
 * and the secret but never its value. Throws when there are no bundles to check.
 *
 * @param {string} root
 * @param {Record<string, string | undefined>} [env]
 * @returns {string[]}
 */
export function findLeaks(root, env = process.env) {
  const files = listServedFiles(root);
  if (!files.some((file) => file.startsWith(`${BUNDLES}${path.sep}`))) {
    throw new Error(`No JavaScript bundles under ${path.join(root, BUNDLES)}. Run next build first.`);
  }

  const values = SECRET_NAMES.flatMap((name) => {
    const value = env[name]?.trim();
    return value && value.length >= MIN_VALUE_LENGTH ? [{ name, value }] : [];
  });

  return files.flatMap((file) => {
    const text = readFileSync(path.join(root, file), "utf8");
    const named = SECRET_NAMES.filter((name) => text.includes(name)).map(
      (name) => `${file} names ${name}`,
    );
    const leaked = values
      .filter(({ value }) => text.includes(value))
      .map(({ name }) => `${file} contains the value of ${name}`);
    return [...named, ...leaked];
  });
}

/** @returns {number} the exit code */
function main() {
  const root = path.resolve(process.argv[2] ?? ".next");
  try {
    const leaks = findLeaks(root);
    if (leaks.length > 0) {
      console.error(`Server secrets reached what browsers are sent:\n${leaks.map((leak) => `  ${leak}`).join("\n")}`);
      return 1;
    }
    console.log(`No server secrets in the ${listServedFiles(root).length} files browsers are sent.`);
    return 0;
  } catch (error) {
    console.error(`Couldn't check what browsers are sent: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
