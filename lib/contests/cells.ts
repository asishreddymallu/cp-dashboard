import type { ContestKind } from "@/lib/codeforces/rows";
import type { StandingsCell } from "./live-protocol";

const MINUS = "\u2212";

export interface CellView {
  /** What the cell says: points, "+", "+2", or "−3"; empty when not tried. */
  text: string;
  /** When it was solved, "h:mm" from the start; null when it wasn't. */
  time: string | null;
  tone: "solved" | "failed" | "empty";
  /** Solved on pretests only, while the round runs. */
  preliminary: boolean;
}

/**
 * A standings cell as Codeforces shows it: under CF rules the points won (or
 * "−2" for two failed tries), under ICPC rules "+", "+2" or "−3"; with the
 * solve time under a solved cell.
 */
export function cellView(cell: StandingsCell, kind: ContestKind | null): CellView {
  const solved = cell.points > 0;
  const time = solved && cell.time !== null ? solveTime(cell.time) : null;
  if (solved) {
    const text = kind === "ICPC" ? (cell.rejected > 0 ? `+${cell.rejected}` : "+") : String(Math.round(cell.points));
    return { text, time, tone: "solved", preliminary: cell.preliminary };
  }
  if (cell.rejected > 0) return { text: `${MINUS}${cell.rejected}`, time: null, tone: "failed", preliminary: false };
  return { text: "", time: null, tone: "empty", preliminary: false };
}

/** "1:05" for 65 minutes from the start. */
export function solveTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** A cell as a screen reader says it: "A: 496 points at 0:04, on pretests". */
export function cellLabel(index: string, cell: CellView, kind: ContestKind | null): string {
  if (cell.tone === "empty") return `${index}: not tried`;
  if (cell.tone === "failed") return `${index}: ${cell.text.slice(1)} failed ${cell.text === `${MINUS}1` ? "try" : "tries"}`;
  const what = kind === "ICPC" ? `solved${cell.text.length > 1 ? ` after ${cell.text.slice(1)} failed` : ""}` : `${cell.text} points`;
  return `${index}: ${what}${cell.time ? ` at ${cell.time}` : ""}${cell.preliminary ? ", on pretests" : ""}`;
}
