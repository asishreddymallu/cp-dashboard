import type { ContestKind } from "@/lib/codeforces/rows";
import { DAY_MS, HOUR_MS, IST_OFFSET_MS, istDay, MINUTE_MS, MONTHS, WEEKDAYS } from "@/lib/date";

const SECOND_MS = 1_000;
const CF_SITE = "https://codeforces.com";

/** Where a round stands at a moment: before its start, while it runs, or after its end. */
export type ContestState = "upcoming" | "running" | "over";

export interface ContestTimes {
  /** Epoch ms. */
  startAt: number;
  durationS: number;
}

export function contestEnd({ startAt, durationS }: ContestTimes): number {
  return startAt + durationS * SECOND_MS;
}

export function contestState(contest: ContestTimes, now: number): ContestState {
  if (now < contest.startAt) return "upcoming";
  return now < contestEnd(contest) ? "running" : "over";
}

/**
 * When a round starts, in India: "Today, 20:05", "Tomorrow, 20:05",
 * "Yesterday, 20:05", or "Sat 5 Jan, 20:05".
 */
export function formatStart(startAt: number, now: number): string {
  const ist = new Date(startAt + IST_OFFSET_MS);
  const time = `${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
  const days = Math.round((Date.parse(`${istDay(startAt)}T00:00:00Z`) - Date.parse(`${istDay(now)}T00:00:00Z`)) / DAY_MS);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Tomorrow, ${time}`;
  if (days === -1) return `Yesterday, ${time}`;
  return `${WEEKDAYS[ist.getUTCDay()]} ${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]}, ${time}`;
}

/** "2 h", "2 h 15 min", "45 min". */
export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/**
 * A countdown: "01:42:10" within a day, then "2 d 04 h". Never negative: a
 * moment that's passed reads "00:00:00".
 */
export function formatCountdown(ms: number): string {
  const left = Math.max(0, ms);
  if (left >= DAY_MS) {
    return `${Math.floor(left / DAY_MS)} d ${pad(Math.floor((left % DAY_MS) / HOUR_MS))} h`;
  }
  const hours = Math.floor(left / HOUR_MS);
  const minutes = Math.floor((left % HOUR_MS) / MINUTE_MS);
  const seconds = Math.floor((left % MINUTE_MS) / SECOND_MS);
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

const DIVISION = /\((Div\. ?\d(?: \+ Div\. ?\d)?)\)/i;

/** The division a round's name gives, such as "Div. 2" or "Div. 1 + Div. 2"; null when it names none. */
export function divisionOf(name: string): string | null {
  const match = DIVISION.exec(name);
  return match ? match[1].replace(/Div\.(?=\d)/gi, "Div. ") : null;
}

const RULES: Readonly<Record<ContestKind, string>> = {
  CF: "CF rules",
  ICPC: "ICPC rules",
  IOI: "IOI rules",
};

/** The line under a round's name: its division, scoring rules and length, as far as they're known. */
export function contestFacts(name: string, kind: ContestKind | null, durationS: number): string {
  return [divisionOf(name), kind ? RULES[kind] : null, formatDuration(durationS)].filter(Boolean).join(" · ");
}

/** What the dashboard knows of your registration (cp_contests.registered). */
export function registrationNote(registered: boolean | null): string {
  if (registered === true) return "You're registered";
  if (registered === false) return "You aren't registered yet";
  return "Registration not checked";
}

/** Codeforces' registration page for the round: registering happens there, by you. */
export function registerUrl(contestId: string): string {
  return `${CF_SITE}/contestRegistration/${encodeURIComponent(contestId)}`;
}

/** The round's page on Codeforces. */
export function contestUrl(contestId: string): string {
  return `${CF_SITE}/contest/${encodeURIComponent(contestId)}`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}
