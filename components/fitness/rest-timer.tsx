"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useSecondClock } from "@/components/contests/countdown";
import { SMALL_BUTTON } from "@/components/ui/controls";
import {
  ADJUST_SECONDS,
  REST_STORAGE_KEY,
  formatLeft,
  formatOver,
  parseRest,
  restPhase,
  restReducer,
  saveRest,
  type RestAction,
  type RestTimer,
} from "@/lib/fitness/rest-timer";

/*
 * The rest timer on /fitness (docs/FITNESS-FOOD.md): it starts when a set is
 * logged, counts down in a bar pinned to the bottom, beeps and vibrates once
 * at zero (the Sound switch mutes it), then counts the overtime. It only
 * runs on today's page: back-filling a past day starts none.
 */

const SOUND_KEY = "kernel:fitness:sound";
const BEEP = { hz: 880, seconds: 0.15, gain: 0.3 };
const VIBRATE_MS = 200;

interface RestContextValue {
  /** Starts the timer for `seconds`, labelled with what's next ("Bench press · set 3 of 4"). */
  start: (seconds: number, label: string) => void;
}

const RestContext = createContext<RestContextValue | null>(null);

/** The timer's start, or null where there's none (a past day, or outside the provider). */
export function useRestTimer(): RestContextValue | null {
  return useContext(RestContext);
}

interface RestTimerProviderProps {
  /** Today's page: the timer runs. A past day's: it doesn't. */
  enabled: boolean;
  /** A workout is open today: keep the screen awake where the browser allows. */
  keepAwake: boolean;
  children: ReactNode;
}

/*
 * The timer lives in sessionStorage and the Sound choice in localStorage:
 * the page reads them as an outside store, so a reload or a trip to Today
 * and back picks up where it was, and the server's HTML (no timer) matches.
 */
const storeListeners = new Set<() => void>();

function subscribeStore(listener: () => void): () => void {
  storeListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    storeListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function writeStore(storage: Storage, key: string, value: string) {
  storage.setItem(key, value);
  for (const listener of [...storeListeners]) listener();
}

const readTimer = () => sessionStorage.getItem(REST_STORAGE_KEY);
const readSound = () => localStorage.getItem(SOUND_KEY) !== "off";

/** An alert goes off only when zero was just reached, not for a rest already over when the page came back. */
const ALERT_WINDOW_MS = 2500;

export function RestTimerProvider({ enabled, keepAwake, children }: RestTimerProviderProps) {
  const stored = useSyncExternalStore(subscribeStore, readTimer, () => null);
  const sound = useSyncExternalStore(subscribeStore, readSound, () => true);
  const timer = useMemo(() => parseRest(stored), [stored]);
  const audio = useRef<AudioContext | null>(null);
  /** The end the alert has gone off for, so it goes off once. */
  const alerted = useRef<number | null>(null);

  useWakeLock(enabled && keepAwake);

  const dispatch = useCallback(
    (action: RestAction) => writeStore(sessionStorage, REST_STORAGE_KEY, saveRest(restReducer(parseRest(readTimer()), action))),
    [],
  );
  const start = useCallback(
    (seconds: number, label: string) => {
      // The press that logs the set is the gesture that lets the page play sound later.
      if (sound && typeof AudioContext !== "undefined") {
        audio.current ??= new AudioContext();
        void audio.current.resume();
      }
      dispatch({ type: "start", now: Date.now(), seconds, label });
    },
    [dispatch, sound],
  );
  const value = useMemo(() => (enabled ? { start } : null), [enabled, start]);

  const toggleSound = () => writeStore(localStorage, SOUND_KEY, sound ? "off" : "on");
  const alert = useCallback(
    (endsAt: number) => {
      if (alerted.current === endsAt) return;
      alerted.current = endsAt;
      if (Date.now() - endsAt > ALERT_WINDOW_MS) return;
      if (sound && audio.current) beep(audio.current);
      navigator.vibrate?.(VIBRATE_MS);
    },
    [sound],
  );

  return (
    <RestContext.Provider value={value}>
      {children}
      {enabled && timer.kind === "resting" ? (
        <RestBar
          timer={timer}
          sound={sound}
          onAdjust={(seconds) => dispatch({ type: "adjust", now: Date.now(), seconds })}
          onSkip={() => dispatch({ type: "skip" })}
          onSound={toggleSound}
          onZero={alert}
        />
      ) : null}
    </RestContext.Provider>
  );
}

interface RestBarProps {
  timer: Extract<RestTimer, { kind: "resting" }>;
  sound: boolean;
  onAdjust: (seconds: number) => void;
  onSkip: () => void;
  onSound: () => void;
  onZero: (endsAt: number) => void;
  /** The clock it renders with before the page ticks it (tests, and hydration). */
  serverNow?: number;
}

/** The bar: "Rest" over the countdown, what's next, then −15 s, +15 s, Skip and Sound. */
export function RestBar({ timer, sound, onAdjust, onSkip, onSound, onZero, serverNow = timer.endsAt - 1 }: RestBarProps) {
  const now = useSecondClock(serverNow);
  const phase = restPhase(timer, now);
  const over = phase.phase === "over";

  useEffect(() => {
    if (over) onZero(timer.endsAt);
  }, [over, onZero, timer.endsAt]);
  useRestTitle(phase.phase === "counting" ? formatLeft(phase.leftMs) : null);

  if (phase.phase === "idle") return null;
  return (
    <div className="sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 motion-safe:animate-bar-in">
      <section
        aria-label="Rest timer"
        className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-card border border-accent-border bg-accent-bg px-5 py-3"
      >
        <div className="flex flex-col">
          <span className={`text-xs font-semibold tracking-[0.06em] uppercase ${over ? "text-text-soft" : "text-accent"}`}>
            {over ? "Rest over" : "Rest"}
          </span>
          <span role="timer" className={`font-mono text-[28px] leading-tight font-semibold tabular-nums ${over ? "text-text-muted" : "text-accent"}`}>
            {phase.phase === "counting" ? formatLeft(phase.leftMs) : formatOver(phase.overMs)}
          </span>
        </div>
        <p className="min-w-0 flex-1 basis-40 text-text-soft">Next: {timer.label}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onAdjust(-ADJUST_SECONDS)} aria-label="15 seconds less" className={`${SMALL_BUTTON} max-md:h-11`}>
            −15 s
          </button>
          <button type="button" onClick={() => onAdjust(ADJUST_SECONDS)} aria-label="15 seconds more" className={`${SMALL_BUTTON} max-md:h-11`}>
            +15 s
          </button>
          <button type="button" onClick={onSkip} className={`${SMALL_BUTTON} max-md:h-11`}>
            {over ? "Done" : "Skip"}
          </button>
          <button type="button" aria-pressed={sound} onClick={onSound} className={`${SMALL_BUTTON} max-md:h-11 ${sound ? "" : "text-text-muted"}`}>
            Sound {sound ? "on" : "off"}
          </button>
        </div>
        {/* Said once when the rest is over, not every second (the timer role is silent). */}
        <p aria-live="polite" className="sr-only">
          {over ? "Rest over." : ""}
        </p>
      </section>
    </div>
  );
}

/** One short beep, faded in and out so it doesn't click. */
function beep(context: AudioContext) {
  const at = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = BEEP.hz;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(BEEP.gain, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + BEEP.seconds);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + BEEP.seconds + 0.01);
}

/** "1:23 · Rest" as the tab's title while counting, so it shows from another tab; the page's own after. */
function useRestTitle(left: string | null) {
  const original = useRef<string | null>(null);
  useEffect(() => {
    if (left === null) {
      if (original.current !== null) document.title = original.current;
      original.current = null;
      return;
    }
    original.current ??= document.title;
    document.title = `${left} · Rest`;
  }, [left]);
  useEffect(
    () => () => {
      if (original.current !== null) document.title = original.current;
    },
    [],
  );
}

/** Keeps the screen on while `on`, where the browser has the Wake Lock API; asks again when the tab comes back. */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let live = true;
    const request = async () => {
      try {
        const next = await navigator.wakeLock.request("screen");
        if (live) lock = next;
        else void next.release();
      } catch {
        // Refused (low battery, or the tab isn't visible): the screen just follows its own setting.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void request();
    };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [on]);
}
