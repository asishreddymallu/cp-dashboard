/** The workspace's keyboard shortcuts (docs/DESIGN.md, and decision 10 of the milestone 5 plan). */
export type Shortcut =
  | "run-samples"
  | "run-custom"
  | "save"
  | "submit"
  | "tab-samples"
  | "tab-custom"
  | "tab-submissions";

/** The parts of a KeyboardEvent a shortcut depends on. */
export interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
  repeat: boolean;
}

/** Alt with the digit keys by position, so the layout's characters don't matter. */
const TAB_KEYS: Readonly<Partial<Record<string, Shortcut>>> = {
  Digit1: "tab-samples",
  Digit2: "tab-custom",
  Digit3: "tab-submissions",
};

/**
 * The shortcut a key press asks for, if any. The editor runs its own copies
 * of these first and marks them handled, so a press it took counts once.
 * Ctrl or Cmd: Enter runs the samples, Shift+Enter the custom input, S
 * saves, and Shift+S submits (milestone 6; the page takes it from Firefox,
 * whose screenshot key it is, while the workspace has focus).
 */
export function shortcutFor(press: KeyPress): Shortcut | null {
  const read = readShortcut(press);
  return read === null || read.repeat ? null : read.shortcut;
}

/**
 * The shortcut a key press is, held down or not, so a held-down repeat can be
 * swallowed rather than run again or left to the browser. It reads Shift from
 * the event, not from the letter's case, so Caps Lock doesn't turn Submit
 * into Save.
 */
export function readShortcut(press: KeyPress): { shortcut: Shortcut; repeat: boolean } | null {
  if (press.defaultPrevented) return null;
  const shortcut = shortcutOf(press);
  return shortcut === null ? null : { shortcut, repeat: press.repeat };
}

function shortcutOf(press: KeyPress): Shortcut | null {
  const command = press.ctrlKey || press.metaKey;
  if (command && !press.altKey) {
    if (press.key === "Enter") return press.shiftKey ? "run-custom" : "run-samples";
    if (press.key.toLowerCase() === "s") return press.shiftKey ? "submit" : "save";
    return null;
  }
  if (press.altKey && !press.shiftKey && !command) return TAB_KEYS[press.code] ?? null;
  return null;
}
