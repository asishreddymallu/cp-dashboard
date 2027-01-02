"use client";

import { useId, useState, type FormEvent } from "react";
import { ChangeError } from "@/components/ui/change-error";
import { CONTROL, FIELD_LABEL, SMALL_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import type { Category } from "@/lib/money/model";

export interface CategoryActions {
  rename: ChangeAction;
  merge: ChangeAction;
  remove: ChangeAction;
}

interface CategoryManagerProps {
  categories: readonly Category[];
  /** How many expenses each has, by id. */
  use: Readonly<Record<string, number>>;
  actions: CategoryActions;
}

/**
 * Your categories (docs/MONEY.md): each with how many expenses it has, and
 * Rename, Merge into another (for a duplicate), or Delete when it has none.
 */
export function CategoryManager({ categories, use, actions }: CategoryManagerProps) {
  if (categories.length === 0) {
    return <p className="px-5 py-4 text-text-muted">No categories yet: type one when you log an expense, and Kernel starts guessing it.</p>;
  }
  return (
    <ul className="divide-y divide-border-subtle">
      {categories.map((category) => (
        <CategoryRow key={category.id} category={category} count={use[category.id] ?? 0} others={categories.filter((each) => each.id !== category.id)} actions={actions} />
      ))}
    </ul>
  );
}

type Mode = "view" | "rename" | "merge";

function CategoryRow({ category, count, others, actions }: { category: Category; count: number; others: readonly Category[]; actions: CategoryActions }) {
  const idPrefix = useId();
  const [mode, setMode] = useState<Mode>("view");
  const [name, setName] = useState(category.name);
  const [into, setInto] = useState(others[0]?.id ?? "");
  const change = useChange();
  // The target must still be one of the others: categories change under the page as you log.
  const target = others.some((other) => other.id === into) ? into : (others[0]?.id ?? "");
  const close = () => setMode("view");
  const open = (next: Mode) => {
    setName(category.name);
    setInto(target);
    setMode(next);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "rename") change.run(actions.rename, { id: category.id, name }, close);
    else change.run(actions.merge, { from: category.id, into: target }, close);
  };
  const uses = count === 1 ? "1 expense" : `${count} expenses`;
  if (mode !== "view") {
    return (
      <li className="px-5 py-3.5">
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          {mode === "rename" ? (
            <div className="flex min-w-48 flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-name`} className={FIELD_LABEL}>
                New name for {category.name}
              </label>
              <input id={`${idPrefix}-name`} value={name} maxLength={40} required autoFocus onChange={(event) => setName(event.target.value)} className={CONTROL} />
            </div>
          ) : (
            <div className="flex min-w-48 flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-into`} className={FIELD_LABEL}>
                Move {category.name}&apos;s {uses} into
              </label>
              <select id={`${idPrefix}-into`} value={target} autoFocus onChange={(event) => setInto(event.target.value)} className={CONTROL}>
                {others.map((other) => (
                  <option key={other.id} value={other.id}>
                    {other.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button type="submit" aria-disabled={change.pending || undefined} className={SMALL_BUTTON}>
            {mode === "rename" ? "Rename" : `Merge and delete ${category.name}`}
          </button>
          <button type="button" onClick={close} className={SMALL_BUTTON}>
            Cancel
          </button>
          <ChangeError error={change.error} className="basis-full" />
        </form>
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{category.name}</p>
        <p className="text-xs text-text-muted">{uses}</p>
      </div>
      <span className="flex flex-wrap gap-2">
        <button type="button" onClick={() => open("rename")} aria-label={`Rename ${category.name}`} className={SMALL_BUTTON}>
          Rename
        </button>
        {others.length > 0 ? (
          <button type="button" onClick={() => open("merge")} aria-label={`Merge ${category.name} into another category`} className={SMALL_BUTTON}>
            Merge
          </button>
        ) : null}
        {count === 0 ? (
          <button type="button" aria-disabled={change.pending || undefined} onClick={() => change.run(actions.remove, { id: category.id })} aria-label={`Delete ${category.name}`} className={`${SMALL_BUTTON} text-bad`}>
            Delete
          </button>
        ) : null}
      </span>
      <ChangeError error={change.error} className="basis-full" />
    </li>
  );
}
