"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { CONTROL, FIELD_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/ui/controls";
import { CheckIcon, CrossIcon } from "@/components/ui/icons";
import type { Change } from "@/lib/change-result";
import { istDay } from "@/lib/date";
import { draftSpends, ENTRY_MODE_NAMES, ENTRY_MODES, entryModeOf, OPEN_MONEY_ENTRY, opensMoneyEntry, suggestRepay, type DraftOverride, type EntryData, type EntryMode, type LineMode } from "@/lib/money/entry";
import { entryRequest, type EntryAction, type EntryFocus } from "@/lib/money/entry-request";
import { tradeRequest, type TradeEntryData } from "@/lib/money/invest/entry";
import { MAX_LINE_ENTRIES, type Kind, type Purpose } from "@/lib/money/model";
import { parseSpendLine } from "@/lib/money/parse";
import { buildTagger } from "@/lib/money/tagger";
import { isTypingIn } from "@/lib/planner/quick-add-state";
import { PurposeSwitch, RepaysField, SpendPreview } from "./entry-fields";
import { KindSwitch } from "./kind-chip";
import { EMPTY_TRADE, TradeFields, type SymbolSearch, type TradeDraft } from "./trade-fields";

/** How long "Logged …" stays after a save. */
const LOGGED_MS = 3000;

const PLACEHOLDER: Readonly<Record<LineMode, string>> = {
  spend: "50 ice cream hall 2 canteen",
  credit: "500 for movie ticket",
  allowance: "8000 January",
  borrowed: "20000 index fund",
  repaid: "5000",
};

const HELP: Readonly<Record<LineMode, string>> = {
  spend: "Each amount starts an expense; the words after it are what it was.",
  credit: "Money in, with its reason. Link a friend's repayment to the expense.",
  allowance: "The month's allowance from your parents, with a note if you like.",
  borrowed: "Money from your parents beyond the allowance.",
  repaid: "What you paid your parents back.",
};

type DataReply = { ok: true; data: EntryData } | { ok: false; error: string };
type TradeDataReply = { ok: true; data: TradeEntryData } | { ok: false; error: string };

export interface MoneyEntryProps {
  readData: () => Promise<DataReply>;
  actions: Readonly<Record<EntryAction, (input: unknown) => Promise<Change>>>;
  /** The Trade tab (Investments): what you hold and the loan's investing borrowings, the symbol search, and the save. */
  trade: { readData: () => Promise<TradeDataReply>; search: SymbolSearch; save: (input: unknown) => Promise<Change> };
}

const freshIds = () => Array.from({ length: MAX_LINE_ENTRIES }, () => crypto.randomUUID());

/**
 * Money's quick entry (docs/MONEY.md): one line read into a preview before
 * it's logged. Opened by m or a Log button, anywhere with the sidebar. Enter
 * logs, or goes to what's missing; Escape closes. Spend guesses each
 * expense's category from your history; Credit can link a friend's
 * repayment to the expense it repays.
 */
export function MoneyEntry({ readData, actions, trade }: MoneyEntryProps) {
  const router = useRouter();
  const idPrefix = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const lineInput = useRef<HTMLInputElement>(null);
  /** Each read's number: a reply that isn't the latest read's (an earlier opening's, or the tab you left) is dropped. */
  const latestRead = useRef(0);
  const [mode, setMode] = useState<EntryMode>("spend");
  const [line, setLine] = useState("");
  const [today, setToday] = useState("");
  const [day, setDay] = useState("");
  const [kind, setKind] = useState<Kind | null>(null);
  const [overrides, setOverrides] = useState<Record<number, DraftOverride>>({});
  const [repaysId, setRepaysId] = useState("");
  const [purpose, setPurpose] = useState<Purpose | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [data, setData] = useState<EntryData | null>(null);
  const [tradeDraft, setTradeDraft] = useState<TradeDraft>(EMPTY_TRADE);
  const [tradeData, setTradeData] = useState<TradeEntryData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logged, setLogged] = useState<string | null>(null);
  const [openings, setOpenings] = useState(0);
  const [pending, startTransition] = useTransition();

  /** Reads what a tab needs: always on opening (`fresh`), and on switching to a tab whose data isn't read yet. */
  function readFor(next: EntryMode, fresh: boolean) {
    if (!fresh && (next === "trade" ? tradeData : data) !== null) return;
    latestRead.current += 1;
    const read = latestRead.current;
    const current = () => read === latestRead.current;
    if (next === "trade") {
      setTradeData(null);
      trade.readData().then(
        (reply) => current() && (reply.ok ? setTradeData(reply.data) : setError(reply.error)),
        () => current() && setError("Couldn't reach Kernel for your holdings."),
      );
      return;
    }
    readData().then(
      (reply) => current() && (reply.ok ? setData(reply.data) : setError(reply.error)),
      () => current() && setError("Couldn't reach Kernel for your categories."),
    );
  }

  const open = useEffectEvent((next: EntryMode) => {
    const element = dialog.current;
    if (!element || element.open) return;
    const now = istDay(Date.now());
    setMode(next);
    setLine("");
    setToday(now);
    setDay(now);
    setKind(null);
    setOverrides({});
    setRepaysId("");
    setPurpose(null);
    setTradeDraft(EMPTY_TRADE);
    setIds(freshIds());
    setError(null);
    setData(null);
    setTradeData(null);
    setOpenings((count) => count + 1);
    element.showModal();
    readFor(next, true);
  });

  useEffect(() => {
    const onOpen = (event: Event) => open(entryModeOf((event as CustomEvent<unknown>).detail));
    const onKey = (event: globalThis.KeyboardEvent) => {
      const press = {
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        defaultPrevented: event.defaultPrevented,
        typing: isTypingIn(event.target),
        dialogOpen: document.querySelector("dialog[open]") !== null,
      };
      if (!opensMoneyEntry(press)) return;
      event.preventDefault();
      open("spend");
    };
    window.addEventListener(OPEN_MONEY_ENTRY, onOpen);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(OPEN_MONEY_ENTRY, onOpen);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (openings === 0) return;
    const symbol = document.getElementById(`${idPrefix}-trade-symbol`);
    if (symbol) symbol.focus();
    else lineInput.current?.focus();
  }, [openings, idPrefix]);

  useEffect(() => {
    if (logged === null) return;
    const timer = setTimeout(() => setLogged(null), LOGGED_MS);
    return () => clearTimeout(timer);
  }, [logged]);

  const tag = useMemo(() => buildTagger(data?.history ?? []), [data]);
  const categories = data?.categories ?? [];
  const parsed = mode === "spend" && line.trim() !== "" ? parseSpendLine(line) : null;
  const drafts = parsed?.ok ? draftSpends(parsed.entries, kind, overrides, tag, categories) : [];
  const suggestion = mode === "credit" && data ? suggestRepay(line, data.repayable) : null;

  function focusTrade(field: string) {
    document.getElementById(`${idPrefix}-trade-${field}`)?.focus();
  }

  const focus = (field: EntryFocus) => {
    const target = field === "line" ? lineInput.current : document.querySelector<HTMLElement>(`#${CSS.escape(`${idPrefix}-${field}`)} button`);
    target?.focus();
  };

  const submitTrade = () => {
    const request = tradeRequest({ ...tradeDraft, id: ids[0] ?? "", day });
    if (!request.ok) {
      setError(request.error);
      focusTrade(request.focus);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await trade.save(request.input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      dialog.current?.close();
      setLogged(request.logged);
      router.refresh();
    });
  };

  const submit = () => {
    if (pending) return;
    if (mode === "trade") {
      submitTrade();
      return;
    }
    const request = entryRequest(mode, { line, day, kind, overrides, repaysId, purpose, ids }, tag, categories);
    if (!request.ok) {
      setError(request.error);
      focus(request.focus);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await actions[request.action](request.input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      dialog.current?.close();
      setLogged(request.logged);
      router.refresh();
    });
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit();
  };

  const onLineKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (mode === "spend" && kind === null && parsed?.ok && drafts.some((draft) => draft.kind === null)) focus("kind");
    else if (mode === "borrowed" && purpose === null) focus("purpose");
    else submit();
  };

  const switchTo = (next: EntryMode) => {
    if (next === mode) return;
    setMode(next);
    setOverrides({});
    setRepaysId("");
    setError(null);
    readFor(next, false);
    if (next !== "trade") requestAnimationFrame(() => lineInput.current?.focus());
  };

  return (
    <>
      <dialog
        ref={dialog}
        aria-labelledby={`${idPrefix}-heading`}
        className="quick-add m-auto max-h-[calc(100svh-2rem)] w-[min(42rem,calc(100vw-2rem))] overflow-y-auto rounded-card border border-border bg-surface p-0 text-text"
      >
        <form onSubmit={onSubmit} className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id={`${idPrefix}-heading`} className="text-base font-semibold">
              Log money
            </h2>
            <div role="group" aria-label="What to log" className="flex flex-wrap rounded-control border border-border-strong p-0.5">
              {ENTRY_MODES.map((each) => (
                <button
                  key={each}
                  type="button"
                  aria-pressed={mode === each}
                  onClick={() => switchTo(each)}
                  className="h-9 rounded-kbd px-2.5 text-text-muted aria-pressed:bg-surface-active aria-pressed:font-medium aria-pressed:text-text sm:h-8"
                >
                  {ENTRY_MODE_NAMES[each]}
                </button>
              ))}
            </div>
          </div>

          {mode === "trade" ? (
            <TradeFields idPrefix={idPrefix} value={tradeDraft} onChange={(patch) => setTradeDraft((current) => ({ ...current, ...patch }))} data={tradeData} search={trade.search} />
          ) : (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-line`} className="sr-only">
                {ENTRY_MODE_NAMES[mode]}: one line
              </label>
              <input
                ref={lineInput}
                id={`${idPrefix}-line`}
                value={line}
                maxLength={500}
                autoComplete="off"
                inputMode="text"
                placeholder={PLACEHOLDER[mode]}
                onChange={(event) => {
                  setLine(event.target.value);
                  setOverrides({});
                }}
                onKeyDown={onLineKey}
                aria-describedby={`${idPrefix}-help`}
                className={`${CONTROL} h-11 font-mono text-base`}
              />
              <p id={`${idPrefix}-help`} className="text-xs text-text-muted">
                {parsed && !parsed.ok ? <span className="text-warn">{parsed.error}</span> : HELP[mode]}
              </p>
            </div>
          )}

          {mode === "spend" && drafts.length > 0 ? (
            <SpendPreview
              idPrefix={idPrefix}
              drafts={drafts}
              categories={categories}
              onChange={(index, patch) => setOverrides((current) => ({ ...current, [index]: { ...current[index], ...patch } }))}
            />
          ) : null}
          {mode === "credit" ? (
            <RepaysField idPrefix={idPrefix} repayable={data?.repayable ?? []} value={repaysId} onChange={setRepaysId} suggestion={suggestion} />
          ) : null}

          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-day`} className={FIELD_LABEL}>
                Day
              </label>
              <input id={`${idPrefix}-day`} type="date" value={day} max={today} required onChange={(event) => setDay(event.target.value)} className={`${CONTROL} w-44 font-mono`} />
            </div>
            {mode === "spend" ? (
              <div className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL} aria-hidden>
                  {drafts.length > 1 ? "Kind for all" : "Kind"}
                </span>
                <KindSwitch
                  id={`${idPrefix}-kind`}
                  label={drafts.length > 1 ? "Need, Want or Father, for all" : "Need, Want or Father"}
                  value={kind}
                  onChange={(next) => {
                    setKind(next);
                    setOverrides((current) => Object.fromEntries(Object.entries(current).map(([index, each]) => [index, { ...each, kind: undefined }])));
                  }}
                />
              </div>
            ) : null}
            {mode === "borrowed" ? <PurposeSwitch id={`${idPrefix}-purpose`} value={purpose} onChange={setPurpose} /> : null}
          </div>

          {error ? (
            <p role="alert" className="flex items-start gap-2 text-bad">
              <CrossIcon className="mt-0.75 shrink-0" />
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" aria-disabled={pending || undefined} className={PRIMARY_BUTTON}>
              {pending ? "Logging…" : "Log"}
            </button>
            <button type="button" onClick={() => dialog.current?.close()} className={SECONDARY_BUTTON}>
              Cancel
            </button>
            {(mode === "trade" ? tradeData === null : data === null) && error === null ? (
              <span aria-live="polite" className="ml-auto text-xs text-text-muted">
                {mode === "trade" ? "Reading your holdings…" : "Reading your categories…"}
              </span>
            ) : null}
          </div>
        </form>
      </dialog>

      {logged !== null ? (
        <p role="status" className="fixed bottom-5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-card border border-border bg-surface px-4 py-3">
          <CheckIcon reveal className="shrink-0 text-ok" />
          {logged}
        </p>
      ) : null}
    </>
  );
}
