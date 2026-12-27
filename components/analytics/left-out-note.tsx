interface LeftOutNoteProps {
  /** What happened to the problems left out: "tried" or "solved". */
  done: "tried" | "solved";
  /** Problems without a Codeforces rating: new ones, and gym ones that never get one. */
  unrated: number;
  /** Rated problems with no topic tag (none, or only *special), which a grid of tags can't place. */
  untagged?: number;
}

/** The problems a card leaves out, or nothing when it leaves none out. */
export function LeftOutNote({ done, unrated, untagged = 0 }: LeftOutNoteProps) {
  if (unrated === 0 && untagged === 0) return null;

  return (
    <p className="text-meta text-text-muted">
      Not shown:{" "}
      {unrated > 0 ? (
        <>
          <Count count={unrated} /> {done} {problems(unrated)} without a Codeforces rating
          {untagged > 0 ? (
            <>
              , and <Count count={untagged} /> with no topic tag
            </>
          ) : null}
        </>
      ) : (
        <>
          <Count count={untagged} /> {done} {problems(untagged)} with no topic tag
        </>
      )}
      .
    </p>
  );
}

function Count({ count }: { count: number }) {
  return <span className="font-mono">{count}</span>;
}

function problems(count: number): string {
  return count === 1 ? "problem" : "problems";
}
