"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { istDay } from "@/lib/date";

/**
 * Refreshes the page when its tab comes back into view on a new India-time
 * day, so a page left open overnight shows the new day rather than yesterday's.
 * Unlike the workspace's RefreshOnFocus, it leaves a page alone on the same
 * day, so fields being typed in aren't reloaded on every return.
 */
export function RefreshOnNewDay({ day }: { day: string }) {
  const router = useRouter();
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible" && istDay(Date.now()) !== day) router.refresh();
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [day, router]);
  return null;
}
