import { MAX_REST_SECONDS, MIN_REST_SECONDS } from "./model";

/*
 * The rest timer on /fitness (docs/FITNESS-FOOD.md). It keeps the time it
 * ends, never a count of ticks, so a throttled background tab or a locked
 * phone shows the right time when it comes back. It's kept per tab in
 * sessionStorage, so a reload or a trip to Today and back carries on.
 */

export type RestTimer = { kind: "idle" } | { kind: "resting"; endsAt: number; label: string };

export type RestAction =
  | { type: "start"; now: number; seconds: number; label: string }
  | { type: "adjust"; now: number; seconds: number }
  | { type: "skip" };

export const IDLE: RestTimer = { kind: "idle" };

/** What −15 s and +15 s move it by. */
export const ADJUST_SECONDS = 15;
/** After zero the overtime counts up this long, then the bar goes. */
export const OVERTIME_SHOWN_MS = 10 * 60_000;
export const REST_STORAGE_KEY = "kernel:fitness:rest";

const clampSeconds = (seconds: number) => Math.min(Math.max(Math.round(seconds), MIN_REST_SECONDS), MAX_REST_SECONDS);

export function restReducer(state: RestTimer, action: RestAction): RestTimer {
  switch (action.type) {
    case "start":
      return { kind: "resting", endsAt: action.now + clampSeconds(action.seconds) * 1000, label: action.label };
    case "adjust": {
      if (state.kind !== "resting") return state;
      // From the end, or from now once it's over; never before now, never past the longest rest.
      const from = Math.max(state.endsAt, action.now);
      const endsAt = Math.min(Math.max(from + action.seconds * 1000, action.now), action.now + MAX_REST_SECONDS * 1000);
      return { ...state, endsAt };
    }
    case "skip":
      return IDLE;
  }
}

export type RestPhase = { phase: "idle" } | { phase: "counting"; leftMs: number } | { phase: "over"; overMs: number };

/** Where the timer is at `now`. */
export function restPhase(state: RestTimer, now: number): RestPhase {
  if (state.kind === "idle") return { phase: "idle" };
  const left = state.endsAt - now;
  if (left > 0) return { phase: "counting", leftMs: left };
  return -left > OVERTIME_SHOWN_MS ? { phase: "idle" } : { phase: "over", overMs: -left };
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** "1:30": the time left, rounded up, so it shows 0:00 only at zero. */
export function formatLeft(ms: number): string {
  return clock(Math.ceil(ms / 1000));
}

/** "+0:12": how long past zero. */
export function formatOver(ms: number): string {
  return `+${clock(Math.floor(ms / 1000))}`;
}

/** The timer as sessionStorage keeps it. */
export function saveRest(state: RestTimer): string {
  return JSON.stringify(state);
}

/** The timer sessionStorage holds, whatever the time: idle when there's none or it's malformed. */
export function parseRest(text: string | null): RestTimer {
  if (text === null) return IDLE;
  try {
    const value: unknown = JSON.parse(text);
    if (
      typeof value !== "object" ||
      value === null ||
      (value as { kind?: unknown }).kind !== "resting" ||
      typeof (value as { endsAt?: unknown }).endsAt !== "number" ||
      typeof (value as { label?: unknown }).label !== "string"
    ) {
      return IDLE;
    }
    const { endsAt, label } = value as { endsAt: number; label: string };
    return { kind: "resting", endsAt, label };
  } catch {
    return IDLE;
  }
}

/** The timer from sessionStorage at `now`: idle as parseRest says, or when it's long over or further ahead than any rest. */
export function loadRest(text: string | null, now: number): RestTimer {
  const timer = parseRest(text);
  if (timer.kind === "idle") return timer;
  const sane = timer.endsAt <= now + MAX_REST_SECONDS * 1000 && now - timer.endsAt <= OVERTIME_SHOWN_MS;
  return sane ? timer : IDLE;
}
