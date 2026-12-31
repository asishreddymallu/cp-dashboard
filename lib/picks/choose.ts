import { WEAK_MIN_ATTEMPTED, type TagRatingRow } from "@/lib/analytics/tag-grid";
import { DAY_MS } from "@/lib/date";
import { MAX_RATING, MIN_RATING } from "@/lib/problems/filters";

/*
 * Today's picks, chosen: three at your weak tags and one stretch pick on a
 * tag you haven't practised lately. A pure function of what the database
 * says, so it can be tested without one, and the same day gives the same
 * picks. Nothing here reads a clock or a store.
 */

export type PickKind = "weak" | "stretch";

/** The four slots: three weak-tag picks, then the stretch pick. */
export const SLOTS: readonly PickRequest[] = [
  { slot: 1, kind: "weak" },
  { slot: 2, kind: "weak" },
  { slot: 3, kind: "weak" },
  { slot: 4, kind: "stretch" },
];

export interface PickRequest {
  slot: number;
  kind: PickKind;
}

/** A problem Today's picks may choose (cp_pick_candidates). */
export interface PickCandidate {
  problemId: string;
  name: string;
  rating: number;
  tags: readonly string[];
  solvedCount: number;
}

export interface Pick {
  slot: number;
  kind: PickKind;
  problemId: string;
  tag: string;
  /** The one line the card shows, worked out now so it stays as it was when picked. */
  reason: string;
}

export interface ChooseInput {
  /** Your rating, or what stands in for it while you're unrated. */
  rating: number;
  /** The India-time day, "YYYY-MM-DD": it seeds the choice between equal problems. */
  day: string;
  /** Epoch ms: when "days since you last tried it" is counted to. */
  now: number;
  /** cp_tag_rating_stats: what you attempted and solved, per tag and 100-point rating. */
  stats: readonly TagRatingRow[];
  /** When you last attempted a problem with each tag (epoch ms). */
  lastAttempt: ReadonlyMap<string, number>;
  candidates: readonly PickCandidate[];
  /** Tags picked in the last 2 days: they're a little less likely today, for variety. */
  recentTags: ReadonlySet<string>;
  /** Tags the picks showing now already use. */
  avoidTags: ReadonlySet<string>;
  /** Problems not to offer: those offered today, and those skipped lately. */
  avoidProblems: ReadonlySet<string>;
}

const clampLevel = (level: number) => Math.min(MAX_RATING, Math.max(MIN_RATING, level));

/** Weak-tag picks are rated from your rating rounded up to 100, to 100 above that: 1500 and 1600 for 1470. */
export function weakLevels(rating: number): readonly [number, number] {
  const base = Math.ceil(rating / 100) * 100;
  return [clampLevel(base), clampLevel(base + 100)];
}

/** The stretch pick is 200 to 300 above your rating's hundred: 1600 and 1700 for 1470. */
export function stretchLevels(rating: number): readonly [number, number] {
  const base = Math.floor(rating / 100) * 100;
  return [clampLevel(base + 200), clampLevel(base + 300)];
}

/** One more level each way than the picks use, for the chooser to fall back on when a tag has too few problems. */
const MARGIN = 100;

/** The ratings cp_pick_candidates is asked for: both bands and the margin around them. */
export function candidateRange(rating: number): readonly [number, number] {
  return [clampLevel(weakLevels(rating)[0] - MARGIN), clampLevel(stretchLevels(rating)[1] + MARGIN)];
}

/** Evidence on a tag is pooled over your rating −200 to +300: nearer than that you've few attempts to go on. */
const EVIDENCE_BELOW = 200;
const EVIDENCE_ABOVE = 300;

const WEIGHT = { weakness: 0.5, struggle: 0.25, staleness: 0.25 } as const;
/** A wrong attempt count per solve at which "struggle" is at its worst. */
const STRUGGLE_AT = 3;
/** Days without trying a tag at which "staleness" is at its worst, and the most it counts for a stretch pick. */
const STALE_DAYS = 30;
const STRETCH_STALE_CAP_DAYS = 60;
/** A tag picked in the last 2 days counts for this much of its score. */
const RECENT_TAG_FACTOR = 0.7;
/** A stretch pick's tag needs this many problems to choose from, so a rare topic doesn't win by never having been tried. */
const STRETCH_MIN_PROBLEMS = 5;

interface Evidence {
  attempted: number;
  solved: number;
  wrong: number;
}

/** FNV-1a on the text, as a number from 0 up to (not including) 1: the same day and problem always give the same. */
export function hashUnit(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash / 0x1_0000_0000;
}

/** How good a problem is to pick: half a day-seeded chance, half how many people solved it (a tested problem). */
export function problemScore(day: string, candidate: PickCandidate): number {
  const tested = Math.min(Math.log10(Math.max(candidate.solvedCount, 1)) / 5, 1);
  return 0.5 * hashUnit(`${day}:${candidate.problemId}`) + 0.5 * tested;
}

/** Solve rate with one imaginary solve and one imaginary failure, so a cell with one try isn't taken as 0% or 100%. */
const smoothedRate = (evidence: Evidence) => (evidence.solved + 1) / (evidence.attempted + 2);

interface TagScore {
  tag: string;
  score: number;
  weakness: number;
  struggle: number;
  staleness: number;
  evidence: Evidence;
  days: number | null;
}

class World {
  private readonly byTag = new Map<string, TagRatingRow[]>();
  private readonly levels = new Map<string, Map<number, PickCandidate[]>>();
  private readonly weakestCell: { tag: string; rating: number } | null;

  constructor(private readonly input: ChooseInput) {
    for (const row of input.stats) {
      this.byTag.set(row.tag, [...(this.byTag.get(row.tag) ?? []), row]);
    }
    for (const candidate of input.candidates) {
      for (const tag of candidate.tags) {
        const forTag = this.levels.get(tag) ?? new Map<number, PickCandidate[]>();
        forTag.set(candidate.rating, [...(forTag.get(candidate.rating) ?? []), candidate]);
        this.levels.set(tag, forTag);
      }
    }
    this.weakestCell = this.findWeakestCell();
  }

  /** The cell, among those with enough attempts near your rating, with the lowest solve rate: "your weakest cell". */
  private findWeakestCell(): { tag: string; rating: number } | null {
    const { rating } = this.input;
    let best: { tag: string; rating: number; rate: number } | null = null;
    for (const row of this.input.stats) {
      if (row.attempted < WEAK_MIN_ATTEMPTED || !this.inWindow(row.rating, rating)) continue;
      const rate = smoothedRate({ attempted: row.attempted, solved: row.solved, wrong: row.wrong_before_solve });
      if (best === null || rate < best.rate) best = { tag: row.tag, rating: row.rating, rate };
    }
    return best;
  }

  private inWindow(level: number, rating: number): boolean {
    return level >= Math.floor((rating - EVIDENCE_BELOW) / 100) * 100 && level <= rating + EVIDENCE_ABOVE;
  }

  /** Every tag with a candidate at one of the levels. */
  tagsAt(levels: readonly number[]): string[] {
    return [...this.levels.entries()]
      .filter(([, forTag]) => levels.some((level) => (forTag.get(level)?.length ?? 0) > 0))
      .map(([tag]) => tag);
  }

  candidatesAt(tag: string, levels: readonly number[]): PickCandidate[] {
    return levels.flatMap((level) => this.levels.get(tag)?.get(level) ?? []);
  }

  evidence(tag: string): Evidence {
    const rows = (this.byTag.get(tag) ?? []).filter((row) => this.inWindow(row.rating, this.input.rating));
    return {
      attempted: rows.reduce((sum, row) => sum + row.attempted, 0),
      solved: rows.reduce((sum, row) => sum + row.solved, 0),
      wrong: rows.reduce((sum, row) => sum + row.wrong_before_solve, 0),
    };
  }

  cell(tag: string, level: number): Evidence | null {
    const row = (this.byTag.get(tag) ?? []).find((candidate) => candidate.rating === level);
    return row ? { attempted: row.attempted, solved: row.solved, wrong: row.wrong_before_solve } : null;
  }

  isWeakestCell(tag: string, level: number): boolean {
    return this.weakestCell?.tag === tag && this.weakestCell.rating === level;
  }

  daysSince(tag: string): number | null {
    const last = this.input.lastAttempt.get(tag);
    return last === undefined ? null : Math.max(0, Math.floor((this.input.now - last) / DAY_MS));
  }

  /** The three signals for a tag, and the score they make. */
  score(tag: string): TagScore {
    const evidence = this.evidence(tag);
    const days = this.daysSince(tag);
    const weakness = 1 - smoothedRate(evidence);
    const struggle = evidence.solved === 0 ? 0 : Math.min(evidence.wrong / evidence.solved / STRUGGLE_AT, 1);
    const staleness = days === null ? 1 : Math.min(days / STALE_DAYS, 1);
    const blend = WEIGHT.weakness * weakness + WEIGHT.struggle * struggle + WEIGHT.staleness * staleness;
    return {
      tag,
      score: blend * (this.input.recentTags.has(tag) ? RECENT_TAG_FACTOR : 1),
      weakness,
      struggle,
      staleness,
      evidence,
      days,
    };
  }
}

function levelsBetween(low: number, high: number, widen: number): number[] {
  const first = clampLevel(low - widen * 100);
  const last = clampLevel(high + widen * 100);
  const levels: number[] = [];
  for (let level = first; level <= last; level += 100) levels.push(level);
  return levels;
}

const byScoreThenTag = (a: TagScore, b: TagScore) => b.score - a.score || a.tag.localeCompare(b.tag);

/** The best-scoring problem among those, first at the level where you're weakest in the tag. */
function bestProblem(world: World, tag: string, levels: readonly number[], taken: ReadonlySet<string>, day: string): PickCandidate | null {
  const ordered = [...levels].sort((a, b) => {
    const rate = (level: number) => {
      const cell = world.cell(tag, level);
      return cell === null ? 0.5 : smoothedRate(cell);
    };
    return rate(a) - rate(b) || a - b;
  });
  for (const level of ordered) {
    const available = world.candidatesAt(tag, [level]).filter((candidate) => !taken.has(candidate.problemId));
    if (available.length === 0) continue;
    return available.reduce((best, candidate) => {
      const gap = problemScore(day, candidate) - problemScore(day, best);
      return gap > 0 || (gap === 0 && candidate.problemId < best.problemId) ? candidate : best;
    });
  }
  return null;
}

/** "dp at 1500: your weakest cell (3 of 5 solved)", or what the strongest signal for the tag says. */
function weakReason(world: World, scored: TagScore, level: number): string {
  const { tag, evidence } = scored;
  const cell = world.cell(tag, level);
  const contributions = [
    { signal: "weakness", value: WEIGHT.weakness * scored.weakness },
    { signal: "struggle", value: WEIGHT.struggle * scored.struggle },
    { signal: "staleness", value: WEIGHT.staleness * scored.staleness },
  ] as const;
  const top = contributions.reduce((best, next) => (next.value > best.value ? next : best)).signal;
  if (top === "struggle" && evidence.solved > 0) {
    return `${tag} at ${level}: ${(evidence.wrong / evidence.solved).toFixed(1)} wrong attempts per solve on average`;
  }
  if (top === "staleness") return `${tag} at ${level}: ${stalePhrase(scored.days)}`;
  if (cell !== null && cell.attempted >= WEAK_MIN_ATTEMPTED && cell.solved / cell.attempted <= 0.6) {
    const which = world.isWeakestCell(tag, level) ? "your weakest cell" : "a weak cell";
    return `${tag} at ${level}: ${which} (${cell.solved} of ${cell.attempted} solved)`;
  }
  if (evidence.attempted > 0) {
    return `${tag} at ${level}: you solved ${evidence.solved} of ${evidence.attempted} near this level`;
  }
  return `${tag} at ${level}: not tried near this level yet`;
}

function stalePhrase(days: number | null): string {
  if (days === null) return "you haven't practised it yet";
  return days === 0 ? "practised today" : `not practised in ${days} ${days === 1 ? "day" : "days"}`;
}

type Taken = { tags: Set<string>; problems: Set<string> };

/** How far a pick falls back, step by step, when strict choosing finds nothing. */
const RELAX_STEPS = [0, 1, 2, 3] as const;

function pickWeak(world: World, input: ChooseInput, request: PickRequest, relax: number, taken: Taken): Pick | null {
  const [low, high] = weakLevels(input.rating);
  const levels = levelsBetween(low, high, relax >= 3 ? 1 : 0);
  const minAttempts = relax === 0 ? WEAK_MIN_ATTEMPTED : relax === 1 ? 1 : 0;
  const scored = world
    .tagsAt(levels)
    .filter((tag) => !taken.tags.has(tag))
    .map((tag) => world.score(tag))
    .filter((entry) => entry.evidence.attempted >= minAttempts)
    .sort(byScoreThenTag);
  for (const entry of scored) {
    const problem = bestProblem(world, entry.tag, levels, taken.problems, input.day);
    if (problem === null) continue;
    return { slot: request.slot, kind: "weak", problemId: problem.problemId, tag: entry.tag, reason: weakReason(world, entry, problem.rating) };
  }
  return null;
}

function pickStretch(world: World, input: ChooseInput, request: PickRequest, relax: number, taken: Taken): Pick | null {
  const [low, high] = stretchLevels(input.rating);
  const levels = levelsBetween(low, high, relax >= 3 ? 1 : 0);
  const minProblems = relax === 0 ? STRETCH_MIN_PROBLEMS : 1;
  const stale = (tag: string) => world.daysSince(tag) ?? STRETCH_STALE_CAP_DAYS;
  const options = world
    .tagsAt(levels)
    .filter((tag) => !taken.tags.has(tag) && world.candidatesAt(tag, levels).length >= minProblems)
    .map((tag) => ({ tag, days: Math.min(stale(tag), STRETCH_STALE_CAP_DAYS), count: world.candidatesAt(tag, levels).length }))
    .sort(
      (a, b) =>
        Number(input.recentTags.has(a.tag)) - Number(input.recentTags.has(b.tag)) ||
        b.days - a.days ||
        b.count - a.count ||
        a.tag.localeCompare(b.tag),
    );
  for (const option of options) {
    const problem = bestProblem(world, option.tag, levels, taken.problems, input.day);
    if (problem === null) continue;
    const days = world.daysSince(option.tag);
    const why = days === 0 ? "a stretch, though you practised it today too" : stalePhrase(days);
    const reason = `${option.tag} at ${problem.rating}: ${why}`;
    return { slot: request.slot, kind: "stretch", problemId: problem.problemId, tag: option.tag, reason };
  }
  return null;
}

/**
 * The picks for the requested slots, in slot order. A slot nothing fits stays
 * empty: strict choosing comes first for every slot, then each step looser
 * (tags with fewer attempts, then any tag, then one more rating level each
 * way) for the slots still open.
 */
export function choosePicks(input: ChooseInput, requests: readonly PickRequest[]): Pick[] {
  const world = new World(input);
  const taken: Taken = { tags: new Set(input.avoidTags), problems: new Set(input.avoidProblems) };
  const open = [...requests];
  const picks: Pick[] = [];
  for (const relax of RELAX_STEPS) {
    for (const request of [...open]) {
      const pick = request.kind === "weak" ? pickWeak(world, input, request, relax, taken) : pickStretch(world, input, request, relax, taken);
      if (pick === null) continue;
      picks.push(pick);
      taken.tags.add(pick.tag);
      taken.problems.add(pick.problemId);
      open.splice(open.indexOf(request), 1);
    }
  }
  return picks.sort((a, b) => a.slot - b.slot);
}
