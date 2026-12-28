/** The languages the workspace runs. Their ids are what cp_drafts and cp_templates store. */
export const LANGUAGE_IDS = ["cpp", "python"] as const;
export type LanguageId = (typeof LANGUAGE_IDS)[number];

export interface Language {
  id: LanguageId;
  /** For the language select. */
  label: string;
  /** The source file in the sandbox, and the editor tab's name. */
  fileName: string;
  /** Builds fileName; null for a language that runs its source directly. */
  compile: readonly string[] | null;
  run: readonly string[];
}

/**
 * The C++ flags are the ones the runner snapshot precompiled <bits/stdc++.h>
 * for (scripts/sandbox-snapshot.mjs): with any others, every compile would
 * parse the whole header again. ONLINE_JUDGE is defined as on Codeforces, so
 * a template's `#ifndef ONLINE_JUDGE` debugging stays out; the header never
 * mentions it, so the precompiled copy still applies. -Wno-unused-result hides
 * the warning Ubuntu's fortified glibc gives every unchecked scanf or fread,
 * which contest code is full of; a warning flag doesn't touch the copy either.
 */
export const LANGUAGES: Readonly<Record<LanguageId, Language>> = {
  cpp: {
    id: "cpp",
    label: "C++20 (GCC)",
    fileName: "solution.cpp",
    compile: ["g++", "-std=c++20", "-O2", "-DONLINE_JUDGE", "-Wno-unused-result", "-o", "solution", "solution.cpp"],
    run: ["./solution"],
  },
  python: {
    id: "python",
    label: "Python 3",
    fileName: "solution.py",
    compile: null,
    run: ["python3", "solution.py"],
  },
};

export function isLanguageId(value: unknown): value is LanguageId {
  return typeof value === "string" && (LANGUAGE_IDS as readonly string[]).includes(value);
}
