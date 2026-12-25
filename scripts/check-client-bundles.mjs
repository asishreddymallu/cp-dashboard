// Fails the build when a server secret reaches the browser.
//
//   next build && node scripts/check-client-bundles.mjs [dir]
//
// Reads every JavaScript file Next.js serves to browsers (.next/static) and
// looks for the names of the server's secrets, and for their values when the
// build has them (Vercel builds do). It reports file names, never a value.
// The "server-only" imports in lib/env.ts and lib/supabase/admin.ts should
// make a leak impossible; this proves it on the real output.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Secrets that only the server may hold: no browser bundle may name them or contain their values. */
export const SECRET_NAMES = ["SUPABASE_SECRET_KEY", "CRON_SECRET"];

/** Shorter values aren't searched for: they could turn up by chance. */
const MIN_VALUE_LENGTH = 16;

/**
 * Every .js file under `dir`, relative to it.
 *
 * @param {string} dir
 * @returns {string[]}
 */
export function listBundles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".js"))
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .sort();
}

/**
 * One line per leak in the bundles under `dir`, naming the file and the
 * secret but never its value. Throws when there are no bundles to check.
 *
 * @param {string} dir
 * @param {Record<string, string | undefined>} [env]
 * @returns {string[]}
 */
export function findLeaks(dir, env = process.env) {
  const bundles = listBundles(dir);
  if (bundles.length === 0) {
    throw new Error(`No JavaScript bundles under ${dir}. Run next build first.`);
  }

  const values = SECRET_NAMES.flatMap((name) => {
    const value = env[name]?.trim();
    return value && value.length >= MIN_VALUE_LENGTH ? [{ name, value }] : [];
  });

  return bundles.flatMap((file) => {
    const text = readFileSync(path.join(dir, file), "utf8");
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
  const dir = path.resolve(process.argv[2] ?? ".next/static");
  try {
    const leaks = findLeaks(dir);
    if (leaks.length > 0) {
      console.error(`Server secrets reached the browser bundles:\n${leaks.map((leak) => `  ${leak}`).join("\n")}`);
      return 1;
    }
    console.log(`No server secrets in the ${listBundles(dir).length} browser bundles.`);
    return 0;
  } catch (error) {
    console.error(`Couldn't check the browser bundles: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
