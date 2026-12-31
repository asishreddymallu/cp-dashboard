import type { Draft, Missing } from "./quick-add";
import { valuesFromDraft, type TaskFormValues } from "./task-form";

/** The browser event the Add buttons send, and the quick-add dialog listens for. */
export const OPEN_QUICK_ADD = "kernel:quick-add";

/** The parts of a key press the q shortcut depends on; typing is whether focus is in a field. */
export interface QuickAddPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  defaultPrevented: boolean;
  typing: boolean;
}

/** q, alone, outside any field: decision 3 of the Planner part 1 plan (Todoist's quick-add key). */
export function opensQuickAdd(press: QuickAddPress): boolean {
  return (
    press.key === "q" &&
    !press.ctrlKey &&
    !press.metaKey &&
    !press.altKey &&
    !press.shiftKey &&
    !press.repeat &&
    !press.defaultPrevented &&
    !press.typing
  );
}

/** Whether focus is somewhere a q is typed rather than pressed. */
export function isTypingIn(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox']") !== null;
}

interface Preview {
  /** What the line or the announcement reads as. */
  draft: Draft;
  /** The fields changed by hand: they stay as they are while the line changes. */
  overrides: Partial<TaskFormValues>;
  /** A pasted announcement, kept as the notes; null for a quick-add line. */
  notes: string | null;
}

/** The preview's fields: the draft as read, the announcement as notes, and your changes on top. */
export function previewValues({ draft, overrides, notes }: Preview): TaskFormValues {
  return { ...valuesFromDraft(draft), ...(notes === null ? {} : { notes }), ...overrides };
}

/** What the course field says when the line named a course you haven't added, while the deadline still needs one. */
export function unknownCourseNote(draft: Draft, missing: readonly Missing[]): string | null {
  return draft.unknownCourse !== null && missing.includes("course") ? `No course called ${draft.unknownCourse}` : null;
}
