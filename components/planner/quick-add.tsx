"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { CheckIcon, CrossIcon } from "@/components/ui/icons";
import type { PlannerChange } from "@/lib/planner/change";
import type { FoundDate } from "@/lib/planner/dates";
import { formatDue } from "@/lib/planner/format";
import type { Course } from "@/lib/planner/model";
import type { readAnnouncement as ReadAnnouncement } from "@/lib/planner/paste";
import type { Draft, Missing, parseQuickAdd as ParseQuickAdd } from "@/lib/planner/quick-add";
import { isTypingIn, OPEN_QUICK_ADD, opensQuickAdd, previewValues, unknownCourseNote } from "@/lib/planner/quick-add-state";
import { missingIn, taskInputFrom, type TaskFormValues } from "@/lib/planner/task-form";
import { QuickCourse } from "./quick-course";
import { TaskFields } from "./task-fields";
import { CONTROL, FIELD_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON } from "./ui";

/** How long "Added …" stays after a save. */
const ADDED_MS = 3000;

type Mode = "line" | "paste";
type CoursesReply = { ok: true; courses: Course[] } | { ok: false; error: string };

interface Parsers {
  parseQuickAdd: typeof ParseQuickAdd;
  readAnnouncement: typeof ReadAnnouncement;
}

/** The parsers, with chrono-node, load the first time quick add opens: no page carries them before. */
let parsersLoading: Promise<Parsers> | null = null;
function loadParsers(): Promise<Parsers> {
  parsersLoading ??= Promise.all([import("@/lib/planner/quick-add"), import("@/lib/planner/paste")]).then(
    ([quickAdd, paste]) => ({ parseQuickAdd: quickAdd.parseQuickAdd, readAnnouncement: paste.readAnnouncement }),
  );
  return parsersLoading;
}

const EMPTY_DRAFT: Draft = { courseId: null, unknownCourse: null, kind: "task", title: "", due: null, estimateMinutes: null };

interface QuickAddProps {
  save: (input: unknown) => Promise<PlannerChange>;
  readCourses: () => Promise<CoursesReply>;
  /** Adds a course the line named that you haven't added yet. */
  saveCourse: (input: unknown) => Promise<PlannerChange>;
}

/**
 * Quick add (Planner part 1): one line, or a pasted announcement, read into
 * an editable preview before it's saved. Opened by q or an Add button,
 * anywhere with the sidebar. Enter saves when nothing's missing, or goes to
 * what is; Ctrl+Enter saves from any field; Escape closes. A line naming a
 * course you haven't added ("CA quiz 2") says so at the course field, and
 * offers to add it there.
 */
export function QuickAdd({ save, readCourses, saveCourse }: QuickAddProps) {
  const router = useRouter();
  const idPrefix = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const lineInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("line");
  const [line, setLine] = useState("");
  const [paste, setPaste] = useState("");
  const deferredPaste = useDeferredValue(paste);
  const [overrides, setOverrides] = useState<Partial<TaskFormValues>>({});
  const [pickedDate, setPickedDate] = useState<number | null>(null);
  const [keepNotes, setKeepNotes] = useState(true);
  const [now, setNow] = useState(0);
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [parsers, setParsers] = useState<Parsers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  /** Counts the openings, so focus moves once the fresh form has rendered. */
  const [openings, setOpenings] = useState(0);
  /** Counts the courses added from here, so the course field takes focus once it lists the new one. */
  const [coursesAdded, setCoursesAdded] = useState(0);
  const [pending, startTransition] = useTransition();

  const open = useEffectEvent(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    setMode("line");
    setLine("");
    setPaste("");
    setOverrides({});
    setPickedDate(null);
    setKeepNotes(true);
    setError(null);
    setNow(Date.now());
    setOpenings((count) => count + 1);
    element.showModal();
    loadParsers().then(setParsers, () => setError("Couldn't load quick add. Reload the page and try again."));
    readCourses().then(
      (reply) => (reply.ok ? setCourses(reply.courses) : setError(reply.error)),
      () => setError("Couldn't reach Kernel for your courses."),
    );
  });

  useEffect(() => {
    const onOpen = () => open();
    const onKey = (event: globalThis.KeyboardEvent) => {
      const press = {
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        defaultPrevented: event.defaultPrevented,
        typing: isTypingIn(event.target),
      };
      // Not over another dialog either, such as Money's quick entry.
      if (!opensQuickAdd(press) || document.querySelector("dialog[open]") !== null) return;
      event.preventDefault();
      open();
    };
    window.addEventListener(OPEN_QUICK_ADD, onOpen);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(OPEN_QUICK_ADD, onOpen);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // The line field takes focus once the reset form has rendered: at showModal() the dialog may
  // still hold the paste box from last time, which is about to go.
  useEffect(() => {
    if (openings > 0) lineInput.current?.focus();
  }, [openings]);

  useEffect(() => {
    if (coursesAdded > 0) document.getElementById(`${idPrefix}-course`)?.focus();
  }, [coursesAdded, idPrefix]);

  useEffect(() => {
    if (added === null) return;
    const timer = setTimeout(() => setAdded(null), ADDED_MS);
    return () => clearTimeout(timer);
  }, [added]);

  const ready = parsers !== null && courses !== null;
  const reading =
    !ready
      ? null
      : mode === "line"
        ? { draft: parsers.parseQuickAdd(line, courses, now), dates: [] as FoundDate[], chosen: null }
        : parsers.readAnnouncement(deferredPaste, courses, now);
  const dateIndex = mode === "paste" ? (pickedDate ?? reading?.chosen ?? null) : null;
  const date = dateIndex === null ? null : (reading?.dates[dateIndex] ?? null);
  const draft = reading === null ? EMPTY_DRAFT : date ? { ...reading.draft, due: { at: date.at, allDay: date.allDay } } : reading.draft;
  const values = previewValues({ draft, overrides, notes: mode === "paste" && keepNotes ? deferredPaste : null });
  const missing = missingIn(values);
  const courseNote = unknownCourseNote(draft, missing);

  /** A course added from the course field: list it, and pick it for this task. */
  const pickNewCourse = async (id: string) => {
    const reply = await readCourses().catch(() => null);
    if (reply === null || !reply.ok) {
      setError("The course is added, but the list didn't refresh. Close quick add and open it again to pick it.");
      return;
    }
    setError(null);
    setCourses(reply.courses);
    setOverrides((current) => ({ ...current, courseId: id }));
    setCoursesAdded((count) => count + 1);
  };

  const focusField = (field: Missing) => {
    document.getElementById(`${idPrefix}-${field === "due" ? "day" : field}`)?.focus();
  };

  const submit = () => {
    if (pending || !ready) return;
    const made = taskInputFrom(values, null, mode === "line" ? "quick_add" : "paste");
    if (!made.ok) {
      setError(made.error);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await save(made.input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      dialog.current?.close();
      setAdded(values.title.trim());
      router.refresh();
    });
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit();
  };

  const onFormKey = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
    }
  };

  const onLineKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const [first] = missing;
    if (first) focusField(first);
    else submit();
  };

  const switchTo = (next: Mode) => {
    setMode(next);
    setOverrides({});
    setPickedDate(null);
    setError(null);
  };

  const pickDate = (index: number) => {
    setPickedDate(index);
    // A date picked by hand replaces one typed by hand.
    setOverrides((current) => {
      const next = { ...current };
      delete next.day;
      delete next.time;
      return next;
    });
  };

  return (
    <>
      <dialog
        ref={dialog}
        aria-labelledby={`${idPrefix}-heading`}
        className="quick-add m-auto max-h-[calc(100svh-2rem)] w-[min(42rem,calc(100vw-2rem))] overflow-y-auto rounded-card border border-border bg-surface p-0 text-text"
      >
        <form onSubmit={onSubmit} onKeyDown={onFormKey} className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id={`${idPrefix}-heading`} className="text-base font-semibold">
              Quick add
            </h2>
            <div role="group" aria-label="Add from" className="flex rounded-control border border-border-strong p-0.5">
              {(["line", "paste"] as const).map((each) => (
                <button
                  key={each}
                  type="button"
                  aria-pressed={mode === each}
                  onClick={() => switchTo(each)}
                  className="h-8 rounded-kbd px-3 text-text-muted aria-pressed:bg-surface-active aria-pressed:font-medium aria-pressed:text-text"
                >
                  {each === "line" ? "One line" : "Paste"}
                </button>
              ))}
            </div>
          </div>

          {mode === "line" ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-line`} className="sr-only">
                One line
              </label>
              <input
                ref={lineInput}
                id={`${idPrefix}-line`}
                value={line}
                maxLength={300}
                autoComplete="off"
                placeholder="DS assignment 3 fri 11:59pm"
                onChange={(event) => setLine(event.target.value)}
                onKeyDown={onLineKey}
                className={`${CONTROL} h-11 text-base`}
              />
              <p className="text-xs text-text-muted">
                A course&apos;s short name, a kind (assignment, quiz, lab, project, exam), a date and time, and an estimate like 2h.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${idPrefix}-paste`} className={FIELD_LABEL}>
                Announcement
              </label>
              <textarea
                id={`${idPrefix}-paste`}
                value={paste}
                maxLength={5000}
                rows={5}
                autoFocus
                placeholder="Paste an announcement or an email. Nothing leaves your browser until you add it."
                onChange={(event) => {
                  setPaste(event.target.value);
                  setPickedDate(null);
                }}
                className={`${CONTROL} h-auto py-2`}
              />
              {reading && reading.dates.length > 0 ? (
                <div role="group" aria-label="Dates found" className="flex flex-wrap gap-2">
                  {reading.dates.slice(0, 8).map((found, index) => (
                    <button
                      key={`${found.index}-${found.text}`}
                      type="button"
                      aria-pressed={index === dateIndex}
                      onClick={() => pickDate(index)}
                      className="h-9 max-w-full truncate rounded-control border border-border-strong px-3 text-text-muted aria-pressed:border-text-muted aria-pressed:bg-surface-active aria-pressed:text-text"
                    >
                      {formatDue(found.at, found.allDay, now)} <span className="text-text-muted">“{found.text}”</span>
                    </button>
                  ))}
                </div>
              ) : deferredPaste.trim() !== "" && ready ? (
                <p className="text-xs text-text-muted">No date found: set it below.</p>
              ) : null}
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={keepNotes}
                  onChange={(event) => setKeepNotes(event.target.checked)}
                  className="size-4 accent-accent"
                />
                Keep the announcement as the task&apos;s notes
              </label>
            </div>
          )}

          {ready ? (
            <TaskFields
              idPrefix={idPrefix}
              values={values}
              onChange={(patch) => setOverrides((current) => ({ ...current, ...patch }))}
              courses={courses}
              missing={missing}
              showNotes={mode === "paste"}
              courseNeed={courseNote}
              courseExtra={
                courseNote !== null && draft.unknownCourse !== null ? (
                  <QuickCourse
                    key={draft.unknownCourse}
                    idPrefix={idPrefix}
                    word={draft.unknownCourse}
                    courses={courses}
                    saveCourse={saveCourse}
                    onAdded={pickNewCourse}
                  />
                ) : undefined
              }
            />
          ) : error === null ? (
            <p aria-live="polite" className="text-text-muted">
              Getting your courses…
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="flex items-start gap-2 text-bad">
              <CrossIcon className="mt-0.75 shrink-0" />
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" aria-disabled={pending || !ready || undefined} className={PRIMARY_BUTTON}>
              {pending ? "Adding…" : "Add"}
            </button>
            <button type="button" onClick={() => dialog.current?.close()} className={SECONDARY_BUTTON}>
              Cancel
            </button>
            <Link
              href="/tasks?edit=new"
              onClick={() => dialog.current?.close()}
              className="ml-auto rounded-control px-2 py-1 text-text-muted hover:text-text"
            >
              Full form
            </Link>
          </div>
        </form>
      </dialog>

      {added !== null ? (
        <p
          role="status"
          className="fixed bottom-5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-card border border-border bg-surface px-4 py-3 shadow-none"
        >
          <CheckIcon reveal className="shrink-0 text-ok" />
          Added {added}.
        </p>
      ) : null}
    </>
  );
}
