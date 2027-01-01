import type { CategoryBy } from "./model";

/*
 * The category tagger (docs/MONEY.md), learning from your own expenses only:
 *  1. Remarks you've used before ("canteen", in any case or punctuation)
 *     take the category they had most. Your own choices count 3 times a
 *     kept guess, and the newest wins a tie.
 *  2. Otherwise each known word votes for the categories it came with, by
 *     its share; a category wins when it holds at least half the vote and
 *     beats the next. Otherwise there's no guess.
 * Correcting a category saves it as yours, so the next guess follows it.
 * Similar categories are never folded together.
 */

export interface TaggedRemark {
  remarks: string;
  categoryId: string;
  categoryBy: CategoryBy;
  day: string;
}

export type Tagger = (remarks: string) => string | null;

const WEIGHT: Readonly<Record<CategoryBy, number>> = { you: 3, guess: 1 };
const STOP_WORDS = new Set(["a", "an", "and", "at", "for", "from", "in", "of", "on", "the", "to", "with", "my"]);
/** A winner needs this share of the words' vote. */
const WIN_SHARE = 0.5;

/** Remarks as the tagger compares them: lower case, letters and digits only, single spaces. */
export function normaliseRemarks(remarks: string): string {
  return remarks
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function words(normalised: string): string[] {
  return [...new Set(normalised.split(" ").filter((word) => word.length >= 2 && !/^\d+$/.test(word) && !STOP_WORDS.has(word)))];
}

interface Tally {
  weight: number;
  latest: string;
}

function add(into: Map<string, Map<string, Tally>>, key: string, categoryId: string, weight: number, day: string): void {
  const byCategory = into.get(key) ?? new Map<string, Tally>();
  const tally = byCategory.get(categoryId) ?? { weight: 0, latest: "" };
  byCategory.set(categoryId, { weight: tally.weight + weight, latest: day > tally.latest ? day : tally.latest });
  into.set(key, byCategory);
}

function heaviest(byCategory: ReadonlyMap<string, Tally>): string | null {
  let best: [string, Tally] | null = null;
  for (const entry of byCategory) {
    const [, tally] = entry;
    if (!best || tally.weight > best[1].weight || (tally.weight === best[1].weight && tally.latest > best[1].latest)) best = entry;
  }
  return best?.[0] ?? null;
}

/** A tagger trained on `history`: your expenses that have a category. */
export function buildTagger(history: readonly TaggedRemark[]): Tagger {
  const exact = new Map<string, Map<string, Tally>>();
  const byWord = new Map<string, Map<string, Tally>>();
  for (const { remarks, categoryId, categoryBy, day } of history) {
    const normalised = normaliseRemarks(remarks);
    if (normalised === "") continue;
    const weight = WEIGHT[categoryBy];
    add(exact, normalised, categoryId, weight, day);
    for (const word of words(normalised)) add(byWord, word, categoryId, weight, day);
  }

  return (remarks) => {
    const normalised = normaliseRemarks(remarks);
    const seen = exact.get(normalised);
    if (seen) return heaviest(seen);
    const known = words(normalised).flatMap((word) => {
      const votes = byWord.get(word);
      return votes ? [votes] : [];
    });
    if (known.length === 0) return null;
    const share = new Map<string, number>();
    for (const votes of known) {
      const total = [...votes.values()].reduce((sum, tally) => sum + tally.weight, 0);
      for (const [categoryId, tally] of votes) share.set(categoryId, (share.get(categoryId) ?? 0) + tally.weight / total / known.length);
    }
    const ranked = [...share].sort((a, b) => b[1] - a[1]);
    const [first, second] = ranked;
    if (!first || first[1] < WIN_SHARE || (second && second[1] === first[1])) return null;
    return first[0];
  };
}
