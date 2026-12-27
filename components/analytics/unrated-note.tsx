interface UnratedNoteProps {
  count: number;
  /** What happened to the problems left out: "tried" or "solved". */
  done: "tried" | "solved";
}

/** The problems a card leaves out because Codeforces hasn't rated them yet. */
export function UnratedNote({ count, done }: UnratedNoteProps) {
  return (
    <p className="text-meta text-text-muted">
      Not shown: <span className="font-mono">{count}</span> {done} {count === 1 ? "problem" : "problems"}{" "}
      Codeforces hasn&apos;t rated yet.
    </p>
  );
}
