import { z } from "zod";
import { istDay } from "@/lib/date";
import { choosePicks } from "./choose";
import { currentOffers, dayBefore, gatherInput, HISTORY_DAYS, type PicksDeps } from "./service";
import type { Offer } from "./store";

export type PickChange = { ok: true } | { ok: false; error: string };

export interface ChangeDeps extends PicksDeps {
  isOwner: () => Promise<boolean>;
}

const inputSchema = z.object({ slot: z.number().int().min(1).max(4) });
const SIGNED_OUT = "You're signed out. Sign in again to change today's picks.";
const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

interface Target {
  day: string;
  offers: Offer[];
  current: Offer;
}

/** Checks who's asking and what, and finds the slot's current offer today; the failure to give back otherwise. */
async function target(input: unknown, deps: ChangeDeps): Promise<Target | PickChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That isn't one of today's picks." };
  const day = istDay(deps.now());
  const offers = await deps.store.readOffers(dayBefore(day, HISTORY_DAYS));
  const current = currentOffers(offers, day).get(parsed.data.slot);
  if (current === undefined) return { ok: false, error: "That pick isn't there any more." };
  return { day, offers, current };
}

async function change(input: unknown, deps: ChangeDeps, what: string, work: (found: Target) => Promise<PickChange>): Promise<PickChange> {
  try {
    const found = await target(input, deps);
    if ("ok" in found) return found;
    return await work(found);
  } catch (error: unknown) {
    console.error(`[picks] ${what} failed:`, describe(error));
    return { ok: false, error: `Couldn't ${what}: ${describe(error)}` };
  }
}

/**
 * Skip: swaps the pick for the next best one in the same slot, which is
 * attempt + 1 of it. The skipped problem isn't offered for 2 weeks. The
 * replacement is chosen first, so a slot nothing fits keeps its pick.
 */
export async function skipPick(input: unknown, deps: ChangeDeps): Promise<PickChange> {
  return change(input, deps, "skip that pick", async ({ day, offers, current }) => {
    if (current.state !== "shown") return { ok: false, error: "That pick is hidden for today: put it back first." };
    const others = [...currentOffers(offers, day).values()].filter((offer) => offer.slot !== current.slot);
    const avoidProblems = new Set(offers.filter((offer) => offer.day === day).map((offer) => offer.problemId));
    const choice = choosePicks(
      await gatherInput(deps, day, offers, { tags: new Set(others.map((offer) => offer.tag)), problems: avoidProblems }),
      [{ slot: current.slot, kind: current.kind }],
    )[0];
    if (choice === undefined) return { ok: false, error: "No other problem fits this pick today." };

    await deps.store.insertOffers([{ ...choice, day, attempt: current.attempt + 1, state: "shown" }]);
    // A second skip of the same pick (another tab) leaves its own replacement standing: the loser says so.
    const now = currentOffers(await deps.store.readOffers(dayBefore(day, HISTORY_DAYS)), day).get(current.slot);
    if (now?.problemId !== choice.problemId) return { ok: false, error: "That pick had already changed." };
    await deps.store.setState(current, "shown", "skipped");
    return { ok: true };
  });
}

/** Not today: hides the pick for today with no replacement. It can come back tomorrow, and Put back undoes it. */
export async function hidePickToday(input: unknown, deps: ChangeDeps): Promise<PickChange> {
  return change(input, deps, "hide that pick", async ({ current }) => {
    const moved = await deps.store.setState(current, "shown", "not_today");
    return moved ? { ok: true } : { ok: false, error: "That pick had already changed." };
  });
}

/** Undo for Not today. */
export async function restorePick(input: unknown, deps: ChangeDeps): Promise<PickChange> {
  return change(input, deps, "put that pick back", async ({ current }) => {
    const moved = await deps.store.setState(current, "not_today", "shown");
    return moved ? { ok: true } : { ok: false, error: "That pick had already changed." };
  });
}
