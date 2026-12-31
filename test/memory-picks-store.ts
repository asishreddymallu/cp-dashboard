import type { TagRatingRow } from "@/lib/analytics/tag-grid";
import type { PickCandidate } from "@/lib/picks/choose";
import type { Offer, OfferState, PicksStore, ProblemInfo } from "@/lib/picks/store";

/** An in-memory PicksStore that keeps cp_daily_picks' rule: one row per slot and attempt, the first insert wins. */
export class MemoryPicksStore implements PicksStore {
  offers: Offer[] = [];
  rating: number | null = 1470;
  stats: TagRatingRow[] = [];
  lastAttempts = new Map<string, number>();
  candidates: PickCandidate[] = [];
  problems = new Map<string, ProblemInfo>();
  solved = new Set<string>();
  /** Calls that should fail, by method name. */
  readonly failing = new Set<keyof PicksStore>();
  /** How many times each read happened, to see what a call avoided. */
  readonly calls = new Map<string, number>();
  /** Runs inside insertOffers before it writes: for a request that got there first. */
  beforeInsert: (() => void) | null = null;

  private count(method: keyof PicksStore): void {
    this.calls.set(method, (this.calls.get(method) ?? 0) + 1);
    if (this.failing.has(method)) throw new Error(`Supabase couldn't ${method}: connection reset`);
  }

  async readOffers(sinceDay: string) {
    this.count("readOffers");
    return this.offers.filter((offer) => offer.day >= sinceDay).map((offer) => ({ ...offer }));
  }
  async insertOffers(offers: readonly Offer[]) {
    this.count("insertOffers");
    this.beforeInsert?.();
    for (const offer of offers) {
      const taken = this.offers.some((had) => had.day === offer.day && had.slot === offer.slot && had.attempt === offer.attempt);
      if (!taken) this.offers.push({ ...offer });
    }
  }
  async setState(offer: Pick<Offer, "day" | "slot" | "attempt">, from: OfferState, to: OfferState) {
    this.count("setState");
    const found = this.offers.find(
      (had) => had.day === offer.day && had.slot === offer.slot && had.attempt === offer.attempt && had.state === from,
    );
    if (found) found.state = to;
    return found !== undefined;
  }
  async readRating() {
    this.count("readRating");
    return this.rating;
  }
  async readTagStats() {
    this.count("readTagStats");
    return this.stats;
  }
  async readLastAttempts() {
    this.count("readLastAttempts");
    return this.lastAttempts;
  }
  async readCandidates(range: readonly [number, number], minSolved: number) {
    this.count("readCandidates");
    return this.candidates.filter(
      (candidate) => candidate.rating >= range[0] && candidate.rating <= range[1] && candidate.solvedCount >= minSolved,
    );
  }
  async readProblems(ids: readonly string[]) {
    this.count("readProblems");
    return new Map(ids.flatMap((id) => (this.problems.has(id) ? [[id, this.problems.get(id)!] as const] : [])));
  }
  async readSolved(ids: readonly string[]) {
    this.count("readSolved");
    return new Set(ids.filter((id) => this.solved.has(id)));
  }
}
