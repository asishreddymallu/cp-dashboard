"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { ChangeError } from "@/components/ui/change-error";
import { CONTROL, FIELD_LABEL, SMALL_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import { formatShortDay } from "@/lib/date";
import { formatRupees } from "@/lib/money/amount";
import {
  actionFormOf,
  actionRequest,
  actionWords,
  dividendFormOf,
  dividendRequest,
  tradeFormOf,
  tradeInput,
  tradeRequest,
  type ActionForm,
  type DividendForm,
  type TradeEntryData,
} from "@/lib/money/invest/entry";
import type { CorporateAction, Dividend, Trade } from "@/lib/money/invest/model";
import { RowActions } from "./row-editor";
import { TradeFields, type SymbolSearch, type TradeDraft } from "./trade-fields";

/*
 * Investments' activity (Money, round 2): every trade, dividend, split and
 * bonus issue, each edited in place or deleted with Undo, as Spending's rows.
 */

export interface ActivityActions {
  save: ChangeAction;
  remove: ChangeAction;
}

/** A form's Save and Cancel, and why a save failed. */
function FormButtons({ pending, error, close, saveLabel = "Save" }: { pending: boolean; error: string | null; close: () => void; saveLabel?: string }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" aria-disabled={pending || undefined} className={SMALL_BUTTON}>
          {pending ? "Saving…" : saveLabel}
        </button>
        <button type="button" onClick={close} className={SMALL_BUTTON}>
          Cancel
        </button>
      </div>
      <ChangeError error={error} />
    </>
  );
}

function DayField({ id, value, today, onChange, label = "Day" }: { id: string; value: string; today: string; onChange: (day: string) => void; label?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <input id={id} type="date" value={value} max={today} required onChange={(event) => onChange(event.target.value)} className={`${CONTROL} w-44 font-mono`} />
    </div>
  );
}

function TextField({ id, label, value, onChange, className = "", mono = false, inputMode }: { id: string; label: string; value: string; onChange: (value: string) => void; className?: string; mono?: boolean; inputMode?: "decimal" | "numeric" }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <input id={id} value={value} inputMode={inputMode} autoComplete="off" maxLength={120} onChange={(event) => onChange(event.target.value)} className={`${CONTROL} ${mono ? "font-mono" : ""}`} />
    </div>
  );
}

/** A form's shell: Escape cancels, and Enter saves. */
function EditForm({ onSubmit, close, children }: { onSubmit: () => void; close: () => void; children: ReactNode }) {
  return (
    <form
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        onSubmit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
      className="flex flex-col gap-3"
    >
      {children}
    </form>
  );
}

const shares = (count: number) => count.toLocaleString("en-IN");

interface TradeListProps {
  trades: readonly Trade[];
  names: ReadonlyMap<string, string>;
  today: string;
  data: TradeEntryData;
  search: SymbolSearch;
  actions: ActivityActions;
}

/** Every trade, newest first: side, shares, symbol, price and amount; Edit in place, Delete with Undo. */
export function TradeList({ trades, names, today, data, search, actions }: TradeListProps) {
  return (
    <ul className="divide-y divide-border-subtle">
      {trades.map((trade) => (
        <TradeRow key={trade.id} trade={trade} name={names.get(trade.symbol) ?? ""} today={today} data={data} search={search} actions={actions} />
      ))}
    </ul>
  );
}

function TradeRow({ trade, name, today, data, search, actions }: { trade: Trade; name: string; today: string; data: TradeEntryData; search: SymbolSearch; actions: ActivityActions }) {
  const idPrefix = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TradeDraft & { day: string }>(() => tradeFormOf(trade));
  const change = useChange();
  // Each Edit starts from the saved trade: a cancelled change doesn't come back.
  const startEditing = () => {
    setDraft(tradeFormOf(trade));
    change.setError(null);
    setEditing(true);
  };
  if (editing) {
    const save = () => {
      const request = tradeRequest({ ...draft, id: trade.id });
      if (!request.ok) change.setError(request.error);
      else change.run(actions.save, request.input, () => setEditing(false));
    };
    return (
      <li className="px-5 py-3.5">
        <EditForm onSubmit={save} close={() => setEditing(false)}>
          <TradeFields idPrefix={idPrefix} value={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} data={data} search={search} />
          <DayField id={`${idPrefix}-day`} value={draft.day} today={today} onChange={(day) => setDraft((current) => ({ ...current, day }))} />
          <FormButtons pending={change.pending} error={change.error} close={() => setEditing(false)} />
        </EditForm>
      </li>
    );
  }
  const gross = trade.quantity * trade.pricePaise;
  const verb = trade.side === "buy" ? "Bought" : "Sold";
  const label = `${verb.toLowerCase()} ${shares(trade.quantity)} ${trade.symbol} on ${formatShortDay(trade.day)}`;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 hover:bg-surface-hover">
      <span className="w-28 shrink-0 font-mono font-semibold">
        {trade.side === "buy" ? "−" : "+"}
        {formatRupees(trade.side === "buy" ? gross + trade.chargesPaise : gross - trade.chargesPaise)}
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="truncate">
          {verb} <span className="font-mono">{shares(trade.quantity)}</span> <span className="font-mono font-medium">{trade.symbol}</span> at{" "}
          <span className="font-mono">{formatRupees(trade.pricePaise)}</span>
        </p>
        <p className="truncate text-xs text-text-muted">
          {formatShortDay(trade.day)}
          {name ? ` · ${name}` : ""}
          {trade.chargesPaise > 0 ? ` · charges ${formatRupees(trade.chargesPaise)}` : ""}
          {trade.loanId ? " · paid with the family loan" : ""}
          {trade.note ? ` · ${trade.note}` : ""}
        </p>
      </div>
      <RowActions label={label} edit={startEditing} remove={() => actions.remove({ id: trade.id })} restore={() => actions.save(tradeInput(trade))} />
    </li>
  );
}

interface DividendListProps {
  dividends: readonly Dividend[];
  today: string;
  /** Symbols to suggest: what you've traded. */
  symbols: readonly string[];
  actions: ActivityActions;
}

/** Dividends received, newest first, with "Add a dividend" above them. */
export function DividendList({ dividends, today, symbols, actions }: DividendListProps) {
  const [adding, setAdding] = useState<DividendForm | null>(null);
  return (
    <div className="flex flex-col">
      {adding ? (
        <div className="border-b border-border-subtle px-5 py-3.5">
          <DividendEditor initial={adding} today={today} symbols={symbols} save={actions.save} close={() => setAdding(null)} saveLabel="Add" />
        </div>
      ) : (
        <div className="px-5 py-3">
          <button type="button" onClick={() => setAdding({ id: crypto.randomUUID(), symbol: symbols[0] ?? "", amount: "", day: today, note: "" })} className={SMALL_BUTTON}>
            Add a dividend
          </button>
        </div>
      )}
      {dividends.length === 0 ? null : (
        <ul className="divide-y divide-border-subtle border-t border-border-subtle">
          {dividends.map((dividend) => (
            <DividendRow key={dividend.id} dividend={dividend} today={today} symbols={symbols} actions={actions} />
          ))}
        </ul>
      )}
    </div>
  );
}

function DividendRow({ dividend, today, symbols, actions }: { dividend: Dividend; today: string; symbols: readonly string[]; actions: ActivityActions }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="px-5 py-3.5">
        <DividendEditor initial={dividendFormOf(dividend)} today={today} symbols={symbols} save={actions.save} close={() => setEditing(false)} />
      </li>
    );
  }
  const label = `the dividend of ${formatRupees(dividend.amountPaise)} from ${dividend.symbol}`;
  const input = { id: dividend.id, symbol: dividend.symbol, day: dividend.day, amountPaise: dividend.amountPaise, note: dividend.note };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 hover:bg-surface-hover">
      <span className="w-28 shrink-0 font-mono font-semibold text-ok">+{formatRupees(dividend.amountPaise)}</span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate">
          Dividend from <span className="font-mono font-medium">{dividend.symbol}</span>
        </p>
        <p className="text-xs text-text-muted">
          {formatShortDay(dividend.day)}
          {dividend.note ? ` · ${dividend.note}` : ""}
        </p>
      </div>
      <RowActions label={label} edit={() => setEditing(true)} remove={() => actions.remove({ id: dividend.id })} restore={() => actions.save(input)} />
    </li>
  );
}

function DividendEditor({ initial, today, symbols, save, close, saveLabel }: { initial: DividendForm; today: string; symbols: readonly string[]; save: ChangeAction; close: () => void; saveLabel?: string }) {
  const idPrefix = useId();
  const [form, setForm] = useState(initial);
  const change = useChange();
  const set = (patch: Partial<DividendForm>) => setForm((current) => ({ ...current, ...patch }));
  const submit = () => {
    const made = dividendRequest(form);
    if (!made.ok) change.setError(made.error);
    else change.run(save, made.input, close);
  };
  return (
    <EditForm onSubmit={submit} close={close}>
      <div className="flex flex-wrap items-end gap-3">
        <SymbolField id={`${idPrefix}-symbol`} value={form.symbol} symbols={symbols} onChange={(symbol) => set({ symbol })} />
        <TextField id={`${idPrefix}-amount`} label="Amount (₹)" value={form.amount} onChange={(amount) => set({ amount })} className="w-32" mono inputMode="decimal" />
        <DayField id={`${idPrefix}-day`} value={form.day} today={today} onChange={(day) => set({ day })} />
        <TextField id={`${idPrefix}-note`} label="Note (optional)" value={form.note} onChange={(note) => set({ note })} className="min-w-40 flex-1" />
      </div>
      <FormButtons pending={change.pending} error={change.error} close={close} saveLabel={saveLabel} />
    </EditForm>
  );
}

function SymbolField({ id, value, symbols, onChange }: { id: string; value: string; symbols: readonly string[]; onChange: (symbol: string) => void }) {
  return (
    <div className="flex w-40 flex-col gap-1.5">
      <label htmlFor={id} className={FIELD_LABEL}>
        Symbol
      </label>
      <input id={id} value={value} list={`${id}-list`} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} onChange={(event) => onChange(event.target.value)} className={`${CONTROL} font-mono uppercase`} />
      <datalist id={`${id}-list`}>
        {symbols.map((symbol) => (
          <option key={symbol} value={symbol} />
        ))}
      </datalist>
    </div>
  );
}

interface ActionListProps {
  items: readonly CorporateAction[];
  today: string;
  symbols: readonly string[];
  actions: ActivityActions;
}

/** Splits and bonus issues, newest first, with "Add a split or bonus" above them. */
export function ActionList({ items, today, symbols, actions }: ActionListProps) {
  const [adding, setAdding] = useState<ActionForm | null>(null);
  return (
    <div className="flex flex-col">
      {adding ? (
        <div className="border-b border-border-subtle px-5 py-3.5">
          <ActionEditor initial={adding} today={today} symbols={symbols} save={actions.save} close={() => setAdding(null)} saveLabel="Add" />
        </div>
      ) : (
        <div className="px-5 py-3">
          <button
            type="button"
            onClick={() => setAdding({ id: crypto.randomUUID(), symbol: symbols[0] ?? "", kind: "split", perHeld: "1", newShares: "", day: today, note: "" })}
            className={SMALL_BUTTON}
          >
            Add a split or bonus
          </button>
        </div>
      )}
      {items.length === 0 ? null : (
        <ul className="divide-y divide-border-subtle border-t border-border-subtle">
          {items.map((item) => (
            <ActionRow key={item.id} item={item} today={today} symbols={symbols} actions={actions} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ActionRow({ item, today, symbols, actions }: { item: CorporateAction; today: string; symbols: readonly string[]; actions: ActivityActions }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="px-5 py-3.5">
        <ActionEditor initial={actionFormOf(item)} today={today} symbols={symbols} save={actions.save} close={() => setEditing(false)} />
      </li>
    );
  }
  const label = `the ${item.kind} of ${item.symbol} on ${formatShortDay(item.day)}`;
  const input = { id: item.id, symbol: item.symbol, day: item.day, kind: item.kind, perHeld: item.perHeld, newShares: item.newShares, note: item.note };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 hover:bg-surface-hover">
      <span className="w-28 shrink-0 font-mono font-medium">{item.symbol}</span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate">{actionWords(item)}</p>
        <p className="text-xs text-text-muted">
          From {formatShortDay(item.day)}
          {item.note ? ` · ${item.note}` : ""}
        </p>
      </div>
      <RowActions label={label} edit={() => setEditing(true)} remove={() => actions.remove({ id: item.id })} restore={() => actions.save(input)} />
    </li>
  );
}

function ActionEditor({ initial, today, symbols, save, close, saveLabel }: { initial: ActionForm; today: string; symbols: readonly string[]; save: ChangeAction; close: () => void; saveLabel?: string }) {
  const idPrefix = useId();
  const [form, setForm] = useState(initial);
  const change = useChange();
  const set = (patch: Partial<ActionForm>) => setForm((current) => ({ ...current, ...patch }));
  const submit = () => {
    const made = actionRequest(form);
    if (!made.ok) change.setError(made.error);
    else change.run(save, made.input, close);
  };
  const split = form.kind === "split";
  return (
    <EditForm onSubmit={submit} close={close}>
      <div className="flex flex-wrap items-end gap-3">
        <SymbolField id={`${idPrefix}-symbol`} value={form.symbol} symbols={symbols} onChange={(symbol) => set({ symbol })} />
        <div className="flex flex-col gap-1.5">
          <span id={`${idPrefix}-kind-label`} className={FIELD_LABEL}>
            Kind
          </span>
          <div role="group" aria-labelledby={`${idPrefix}-kind-label`} className="flex gap-1">
            {(["split", "bonus"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={form.kind === kind}
                onClick={() => set({ kind })}
                className="h-10 rounded-control border border-border-strong px-3 font-medium text-text-muted hover:bg-surface-hover aria-pressed:border-text-soft aria-pressed:bg-surface-active aria-pressed:text-text"
              >
                {kind === "split" ? "Split" : "Bonus"}
              </button>
            ))}
          </div>
        </div>
        <TextField id={`${idPrefix}-a`} label={split ? "Every (shares)" : "New shares"} value={split ? form.perHeld : form.newShares} onChange={(value) => set(split ? { perHeld: value } : { newShares: value })} className="w-28" mono inputMode="numeric" />
        <TextField id={`${idPrefix}-b`} label={split ? "Became" : "For every (held)"} value={split ? form.newShares : form.perHeld} onChange={(value) => set(split ? { newShares: value } : { perHeld: value })} className="w-28" mono inputMode="numeric" />
        <DayField id={`${idPrefix}-day`} value={form.day} today={today} onChange={(day) => set({ day })} label="Ex-date" />
      </div>
      <TextField id={`${idPrefix}-note`} label="Note (optional)" value={form.note} onChange={(note) => set({ note })} />
      <p className="text-xs text-text-muted">
        {split ? "Each lot keeps its cost and day; its shares scale from the ex-date." : "The new shares cost nothing and count from the ex-date."} A fraction of a share is paid in cash: log it as a dividend.
      </p>
      <FormButtons pending={change.pending} error={change.error} close={close} saveLabel={saveLabel} />
    </EditForm>
  );
}
