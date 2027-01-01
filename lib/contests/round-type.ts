import type { RoundType } from "@/lib/problems/filters";

/**
 * A round's type from its name: public.cp_round_type() in TypeScript, for
 * rounds read without it. Same order, same patterns (a DB test holds them
 * to the same answers).
 */
export function roundTypeOf(name: string): RoundType {
  if (/^Educational Codeforces Round/.test(name)) return "edu";
  if (/Global Round/.test(name)) return "global";
  if (/Div\. ?1 ?\+ ?Div\. ?2/.test(name)) return "div12";
  const division = /Div\. ?([1-4])/.exec(name)?.[1];
  return division ? (`div${division}` as RoundType) : "other";
}
