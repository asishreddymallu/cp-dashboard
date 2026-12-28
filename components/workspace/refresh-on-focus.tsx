"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Focus and visibility often fire together: one refresh covers both. */
const MIN_GAP_MS = 2000;

/**
 * Re-reads the page when you come back to it. Shown while a statement is
 * missing: you open the problem on Codeforces, the capture script sends it,
 * and on your return the statement is here. The editor keeps its state.
 */
export function RefreshOnFocus() {
  const router = useRouter();

  useEffect(() => {
    let last = 0;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < MIN_GAP_MS) return;
      last = now;
      router.refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);

  return null;
}
