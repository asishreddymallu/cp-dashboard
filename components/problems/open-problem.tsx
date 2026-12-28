"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent, type Ref } from "react";
import { CrossIcon } from "@/components/ui/icons";
import { problemIdFrom } from "@/lib/codeforces/problem-id";

/** The craft rules' shake for a field that can't be read: 0, -10, 10, -6, 6, -3, 0 px over 360 ms. */
const SHAKE: Keyframe[] = [0, -10, 10, -6, 6, -3, 0].map((x) => ({ translate: `${x}px 0` }));
const SHAKE_MS = 360;
const NOT_A_PROBLEM = "That isn't a Codeforces problem. Try an id like 1985F, or paste the problem's link.";

/** The Problems page's way into the workspace: an id or a link, read loosely. */
export function OpenProblem() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);

  function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problemId = problemIdFrom(value);
    if (problemId !== null) {
      router.push(`/problems/${problemId}`);
      return;
    }
    setInvalid(true);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      input.current?.animate(SHAKE, { duration: SHAKE_MS, easing: "ease-in-out" });
    }
  }

  return (
    <OpenProblemForm
      value={value}
      invalid={invalid}
      inputRef={input}
      onChange={(text) => {
        setValue(text);
        setInvalid(false);
      }}
      onSubmit={open}
    />
  );
}

interface OpenProblemFormProps {
  value: string;
  /** True after an Open that couldn't find a problem in the value. */
  invalid: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onChange: (text: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

/** The form itself: a field and Open, with a note that turns into the reason when the field can't be read. */
export function OpenProblemForm({ value, invalid, inputRef, onChange, onSubmit }: OpenProblemFormProps) {
  const inputId = useId();
  const noteId = useId();

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-2 px-5 py-4">
      <label htmlFor={inputId} className="text-meta text-text-muted">
        Problem id or Codeforces link
      </label>
      <div className="flex flex-wrap gap-3">
        <input
          ref={inputRef}
          id={inputId}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={invalid}
          aria-describedby={noteId}
          placeholder="1985F"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="go"
          className={`h-10 min-w-0 flex-[1_1_180px] rounded-control border bg-surface px-3 font-mono text-text placeholder:text-text-muted ${
            invalid ? "border-bad" : "border-border-strong"
          }`}
        />
        <button type="submit" className="h-10 rounded-button bg-accent px-5 font-semibold text-accent-ink">
          Open
        </button>
      </div>
      <p id={noteId} className={invalid ? "flex items-center gap-1.5 text-meta text-bad" : "text-meta text-text-muted"}>
        {invalid ? (
          <>
            <CrossIcon className="shrink-0" />
            {NOT_A_PROBLEM}
          </>
        ) : (
          "An id like 1985F, or the problem's link from Codeforces."
        )}
      </p>
      {/* Speaks only the reason Open failed, not the hint coming back as you type. */}
      <p role="status" className="sr-only">
        {invalid ? NOT_A_PROBLEM : ""}
      </p>
    </form>
  );
}
