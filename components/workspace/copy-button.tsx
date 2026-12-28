"use client";

import { useEffect, useState } from "react";
import { CheckIcon, CrossIcon } from "@/components/ui/icons";

/** How long "Copied" shows before the button reads "Copy" again. */
const CONFIRM_MS = 1500;

export type CopyState = "idle" | "copied" | "failed";

interface CopyButtonProps {
  text: string;
  /** What it copies, for screen readers: "sample 1 input". */
  what: string;
}

/** Copies a sample to the clipboard and says so with a check. */
export function CopyButton({ text, what }: CopyButtonProps) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return undefined;
    const timer = setTimeout(() => setState("idle"), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch (error: unknown) {
      console.error("[workspace] copying to the clipboard failed:", error);
      setState("failed");
    }
  }

  return (
    <>
      {/* Small to look at; the ::before overlay makes it a full-size target. */}
      <button
        type="button"
        onClick={() => void copy()}
        className="relative text-xs text-text-muted before:absolute before:-inset-x-2 before:-inset-y-3 hover:text-text"
      >
        <CopyLabel state={state} what={what} />
      </button>
      <span role="status" className="sr-only">
        {state === "copied" ? `Copied ${what}` : ""}
        {state === "failed" ? `Couldn't copy ${what}` : ""}
      </span>
    </>
  );
}

/** The button's words for each state. */
export function CopyLabel({ state, what }: { state: CopyState; what: string }) {
  if (state === "copied") {
    return (
      <span className="inline-flex items-center gap-1 text-ok">
        <CheckIcon reveal className="shrink-0" />
        Copied
      </span>
    );
  }
  if (state === "failed") {
    return (
      <span className="inline-flex items-center gap-1 text-bad">
        <CrossIcon className="shrink-0" />
        Couldn&apos;t copy
      </span>
    );
  }
  return (
    <>
      Copy<span className="sr-only"> {what}</span>
    </>
  );
}
