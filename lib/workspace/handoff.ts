import type { LanguageId } from "@/lib/run/languages";

/** What the userscript (public/capture.user.js) listens for on the workspace page. */
export const HANDOFF_EVENT = "cp-dashboard:submit";

/** The code Submit sends to Codeforces, and where it goes. */
export interface SubmitHandoff {
  problemId: string;
  language: LanguageId;
  code: string;
}

/**
 * Offers the code to the userscript, which fills Codeforces' submit form
 * with it and never clicks Submit. The userscript takes it by cancelling the
 * event, so dispatchEvent comes back false; without it, nothing happens.
 */
export function handOffToUserscript(handoff: SubmitHandoff, page: EventTarget = document): boolean {
  const event = new CustomEvent(HANDOFF_EVENT, { detail: JSON.stringify(handoff), cancelable: true });
  return !page.dispatchEvent(event);
}

/**
 * Copies the code for pasting on Codeforces; false when the browser won't.
 * Its first line runs within the press, as the clipboard requires.
 */
export async function copyToClipboard(
  text: string,
  clipboard: Pick<Clipboard, "writeText"> | undefined = globalThis.navigator?.clipboard,
): Promise<boolean> {
  if (clipboard === undefined) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch (error: unknown) {
    console.error("[workspace] copying the code to the clipboard failed:", error);
    return false;
  }
}
