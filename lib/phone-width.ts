import { useSyncExternalStore } from "react";

/** Narrower than Tailwind's sm breakpoint (40rem): where layouts take their phone form. */
export const PHONE_WIDTH_QUERY = "(width < 40rem)";

export function subscribeToPhoneWidth(onChange: () => void): () => void {
  const query = window.matchMedia(PHONE_WIDTH_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function isPhoneWidth(): boolean {
  return window.matchMedia(PHONE_WIDTH_QUERY).matches;
}

function renderedWide(): boolean {
  return false;
}

/**
 * Whether the window is phone width, following it as it changes. For what CSS
 * can't switch, such as a chart's tick count. The server renders the wide
 * form; a phone switches as the page hydrates.
 */
export function usePhoneWidth(): boolean {
  return useSyncExternalStore(subscribeToPhoneWidth, isPhoneWidth, renderedWide);
}
