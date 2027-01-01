/**
 * Money as the app uses it (docs/MONEY.md), round 1: Spending and the
 * Family loan. Every amount is integer paise (₹12.50 is 1250); rupees are
 * only ever text made from paise, never a float.
 */

/** Need and Want are your spending; Father's (the mess bill) is its own stat. */
export const KINDS = ["need", "want", "father"] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_NAMES: Readonly<Record<Kind, string>> = { need: "Need", want: "Want", father: "Father" };

export const LOAN_KINDS = ["borrowed", "repaid"] as const;
export type LoanKind = (typeof LOAN_KINDS)[number];
export const PURPOSES = ["investing", "other"] as const;
export type Purpose = (typeof PURPOSES)[number];
export const PURPOSE_NAMES: Readonly<Record<Purpose, string>> = { investing: "Investing", other: "Other" };

/** Who chose an expense's category: you, or the tagger's guess you kept. */
export const CATEGORY_BY = ["you", "guess"] as const;
export type CategoryBy = (typeof CATEGORY_BY)[number];

/** ₹10 lakh: the most one row holds, as the tables check. */
export const MAX_AMOUNT_PAISE = 100_000_000;
export const MAX_REMARKS = 120;
export const MAX_CATEGORY_NAME = 40;
/** The most expenses one line logs. */
export const MAX_LINE_ENTRIES = 20;
/** Kernel's Money starts fresh in January 2027: no month before it has anything. */
export const FIRST_YEAR = 2027;

export interface Category {
  id: string;
  name: string;
}

export interface Spend {
  id: string;
  /** India-time day, "YYYY-MM-DD". */
  day: string;
  amountPaise: number;
  remarks: string;
  kind: Kind;
  categoryId: string | null;
  categoryBy: CategoryBy | null;
}

export interface Credit {
  id: string;
  day: string;
  amountPaise: number;
  reason: string;
  /** The expense it repays, if it's a friend paying you back. */
  repaysId: string | null;
}

export interface Allowance {
  id: string;
  day: string;
  amountPaise: number;
  note: string | null;
}

export interface LoanMove {
  id: string;
  day: string;
  kind: LoanKind;
  amountPaise: number;
  /** What a borrowing was for; a repayment has none. */
  purpose: Purpose | null;
  note: string | null;
}

/** Everything Money holds: small enough to read whole, a page at a time. */
export interface Ledger {
  categories: Category[];
  spends: Spend[];
  credits: Credit[];
  allowances: Allowance[];
  loan: LoanMove[];
}

export const EMPTY_LEDGER: Ledger = { categories: [], spends: [], credits: [], allowances: [], loan: [] };
