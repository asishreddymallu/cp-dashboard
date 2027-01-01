"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Card } from "@/components/ui/card";
import type { PlannerChange } from "@/lib/planner/change";
import type { GradePoint } from "@/lib/planner/cgpa";
import { CONTROL, SMALL_BUTTON } from "./ui";

/**
 * The grade points the CGPA uses, yours to edit: IITH's Academic Handbook
 * 2022 (3.5.4) to start with. Empty points: the grade isn't counted.
 */
export function GradePointsCard({ scale, save }: { scale: readonly GradePoint[]; save: (input: unknown) => Promise<PlannerChange> }) {
  return (
    <Card title="Grade points" meta="IITH's Academic Handbook 2022, 3.5.4">
      <p className="border-b border-border-subtle px-5 py-3 text-pretty text-text-muted">
        A fail counts at 0 until you pass the course again; a grade with no points (S, U, AU, I) isn&apos;t counted. The CGPA shows two
        decimals, cut rather than rounded.
      </p>
      <ul className="grid gap-x-6 divide-y divide-border-subtle sm:grid-cols-2 sm:divide-y-0">
        {scale.map((grade) => (
          <GradePointRow key={grade.letter} grade={grade} save={save} />
        ))}
      </ul>
    </Card>
  );
}

function GradePointRow({ grade, save }: { grade: GradePoint; save: (input: unknown) => Promise<PlannerChange> }) {
  const router = useRouter();
  const shown = grade.points === null ? "" : String(grade.points);
  const [value, setValue] = useState(shown);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const changed = value.trim() !== shown;

  const submit = () => {
    const text = value.trim().replace(",", ".");
    const points = text === "" ? null : Number(text);
    if (points !== null && !Number.isFinite(points)) {
      setError("Points are a number, 0 to 10.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await save({ letter: grade.letter, points });
      if (result.ok) router.refresh();
      else setError(result.error);
    });
  };

  return (
    <li className="flex flex-wrap items-center gap-3 px-5 py-2.5">
      <label htmlFor={`points-${grade.letter}`} className="w-10 font-semibold">
        {grade.letter}
      </label>
      <input
        id={`points-${grade.letter}`}
        value={value}
        inputMode="decimal"
        maxLength={5}
        placeholder="Not counted"
        aria-describedby={error ? `points-${grade.letter}-error` : undefined}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && changed) submit();
        }}
        className={`${CONTROL} h-9 w-28`}
      />
      {changed ? (
        <button type="button" aria-disabled={pending || undefined} onClick={submit} aria-label={`Save ${grade.letter}'s points`} className={SMALL_BUTTON}>
          {pending ? "Saving…" : "Save"}
        </button>
      ) : null}
      {error ? (
        <p id={`points-${grade.letter}-error`} role="alert" className="w-full text-bad">
          {error}
        </p>
      ) : null}
    </li>
  );
}
