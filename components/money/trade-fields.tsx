"use client";

import { useEffect, useState } from "react";
import { CONTROL, FIELD_LABEL } from "@/components/ui/controls";
import { loanLabel, symbolLabel, type TradeEntryData, type TradeForm } from "@/lib/money/invest/entry";
import type { SymbolInfo } from "@/lib/money/invest/model";

/** How long typing pauses before the symbol search asks the server. */
const SEARCH_DELAY_MS = 200;

export type TradeDraft = Omit<TradeForm, "id" | "day">;

export const EMPTY_TRADE: TradeDraft = { side: "buy", symbol: "", quantity: "", price: "", charges: "", note: "", loanId: "" };

export type SymbolSearch = (input: unknown) => Promise<{ ok: true; rows: SymbolInfo[] } | { ok: false; error: string }>;

interface TradeFieldsProps {
  idPrefix: string;
  value: TradeDraft;
  onChange: (patch: Partial<TradeDraft>) => void;
  data: TradeEntryData | null;
  search: SymbolSearch;
}

/**
 * Quick entry's Trade tab (Money, round 2): Buy or Sell, the NSE symbol
 * (suggested as you type, or from what you hold for a sell), shares, the
 * price of one share, charges, what paid for a buy, and a note. Tracking
 * only: this logs a trade you made; it places nothing.
 */
export function TradeFields({ idPrefix, value, onChange, data, search }: TradeFieldsProps) {
  const [matches, setMatches] = useState<{ query: string; rows: SymbolInfo[] }>({ query: "", rows: [] });
  const typed = value.symbol.trim().toUpperCase();

  useEffect(() => {
    if (typed === "") return;
    let current = true;
    const timer = setTimeout(() => {
      search({ query: typed }).then(
        (reply) => {
          if (current && reply.ok) setMatches({ query: typed, rows: reply.rows });
        },
        () => {},
      );
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [typed, search]);

  const held = data?.held ?? [];
  const heldOne = held.find((row) => row.symbol === typed);
  const suggestions = typed === "" || matches.query !== typed ? [] : matches.rows;
  const name = suggestions.find((row) => row.symbol === typed)?.name ?? heldOne?.name ?? null;
  const fromHeld = value.side === "sell" || typed === "" ? held.map((row) => ({ symbol: row.symbol, label: `${row.symbol} · ${row.quantity.toLocaleString("en-IN")} held` })) : [];
  const listed = [...fromHeld, ...suggestions.filter((row) => !fromHeld.some((each) => each.symbol === row.symbol)).map((row) => ({ symbol: row.symbol, label: symbolLabel(row) }))];
  const loans = data?.loans ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex flex-col gap-1.5">
          <span id={`${idPrefix}-trade-side-label`} className={FIELD_LABEL}>
            Trade
          </span>
          <div role="group" aria-labelledby={`${idPrefix}-trade-side-label`} className="flex gap-1">
            {(["buy", "sell"] as const).map((side) => (
              <button
                key={side}
                type="button"
                aria-pressed={value.side === side}
                onClick={() => onChange(side === "sell" ? { side, loanId: "" } : { side })}
                className="h-11 rounded-control border border-border-strong px-4 font-medium text-text-muted hover:bg-surface-hover aria-pressed:border-text-soft aria-pressed:bg-surface-active aria-pressed:text-text"
              >
                {side === "buy" ? "Buy" : "Sell"}
              </button>
            ))}
          </div>
        </div>
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <label htmlFor={`${idPrefix}-trade-symbol`} className={FIELD_LABEL}>
            NSE symbol
          </label>
          <input
            id={`${idPrefix}-trade-symbol`}
            value={value.symbol}
            list={`${idPrefix}-trade-symbols`}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={40}
            placeholder="RELIANCE, NIFTYBEES"
            aria-describedby={`${idPrefix}-trade-symbol-name`}
            onChange={(event) => onChange({ symbol: event.target.value })}
            className={`${CONTROL} h-11 font-mono text-base uppercase placeholder:normal-case`}
          />
          <datalist id={`${idPrefix}-trade-symbols`}>
            {listed.map((row) => (
              <option key={row.symbol} value={row.symbol}>
                {row.label}
              </option>
            ))}
          </datalist>
          <p id={`${idPrefix}-trade-symbol-name`} aria-live="polite" className="min-h-4 text-xs text-text-muted">
            {name ? `${name}${heldOne ? ` · you hold ${heldOne.quantity.toLocaleString("en-IN")}` : ""}` : typed === "" ? "Type a symbol, or part of a company's name." : ""}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <NumberField id={`${idPrefix}-trade-quantity`} label="Shares" value={value.quantity} mode="numeric" width="w-28" onChange={(quantity) => onChange({ quantity })} />
        <NumberField id={`${idPrefix}-trade-price`} label="Price of one (₹)" value={value.price} mode="decimal" width="w-36" onChange={(price) => onChange({ price })} />
        <NumberField id={`${idPrefix}-trade-charges`} label="Charges (₹, optional)" value={value.charges} mode="decimal" width="w-40" onChange={(charges) => onChange({ charges })} />
      </div>

      <div className="flex flex-wrap items-end gap-4">
        {value.side === "buy" && loans.length > 0 ? (
          <div className="flex min-w-56 flex-col gap-1.5">
            <label htmlFor={`${idPrefix}-trade-loan`} className={FIELD_LABEL}>
              Paid with
            </label>
            <select id={`${idPrefix}-trade-loan`} value={value.loanId} onChange={(event) => onChange({ loanId: event.target.value })} className={CONTROL}>
              <option value="">Your own money</option>
              {loans.map((loan) => (
                <option key={loan.id} value={loan.id}>
                  Family loan: {loanLabel(loan)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <label htmlFor={`${idPrefix}-trade-note`} className={FIELD_LABEL}>
            Note (optional)
          </label>
          <input id={`${idPrefix}-trade-note`} value={value.note} maxLength={120} onChange={(event) => onChange({ note: event.target.value })} className={CONTROL} />
        </div>
      </div>
    </div>
  );
}

interface NumberFieldProps {
  id: string;
  label: string;
  value: string;
  mode: "numeric" | "decimal";
  width: string;
  onChange: (value: string) => void;
}

function NumberField({ id, label, value, mode, width, onChange }: NumberFieldProps) {
  return (
    <div className={`flex ${width} flex-col gap-1.5`}>
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <input id={id} value={value} inputMode={mode} autoComplete="off" onChange={(event) => onChange(event.target.value)} className={`${CONTROL} font-mono`} />
    </div>
  );
}
