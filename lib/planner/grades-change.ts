import { z } from "zod";
import type { PlannerChange } from "./change";
import { NOT_THERE, type Written } from "./store";

/*
 * Past semesters' grades and the grade points (docs/PLANNER.md, Exams and
 * grades). Each checks the owner and validates its input first; the writes
 * use the secret key.
 */

export interface SemesterRowWrite {
  number: number;
  label: string | null;
}

export interface GradeRowWrite {
  semester_id: string;
  code: string;
  name: string;
  credits: number;
  letter: string;
  additional: boolean;
}

export interface GradeWrites {
  insertSemester(row: SemesterRowWrite): Promise<Written>;
  updateSemester(id: string, changes: SemesterRowWrite & { updated_at: string }): Promise<Written>;
  deleteSemester(id: string): Promise<Written>;
  insertGrade(row: GradeRowWrite): Promise<Written>;
  updateGrade(id: string, changes: GradeRowWrite & { updated_at: string }): Promise<Written>;
  deleteGrade(id: string): Promise<Written>;
  /**
   * Adds or replaces a semester's courses by code. No Additional in the rows:
   * a new course takes the default (counted), and one already there keeps its own.
   */
  upsertGrades(rows: readonly Omit<GradeRowWrite, "additional">[]): Promise<Written>;
  setGradePoints(letter: string, points: number | null, at: string): Promise<Written>;
}

export interface GradeChangeDeps {
  isOwner: () => Promise<boolean>;
  writes: GradeWrites;
  now: () => Date;
}

const SIGNED_OUT = "You're signed out. Sign in again to change your planner.";
const MAX_PASTED = 80;

const label = z
  .string()
  .trim()
  .max(40, { error: "A semester's name is at most 40 characters." })
  .nullable()
  .transform((value) => (value === null || value === "" ? null : value));
const semesterInput = z.object({
  id: z.uuid({ error: "That isn't a semester here." }).nullable(),
  number: z.number().int().min(1, { error: "Semesters are 1 to 16." }).max(16, { error: "Semesters are 1 to 16." }),
  label,
});
const gradeFields = {
  code: z
    .string()
    .transform((value) => value.replace(/[\s-]/g, "").toUpperCase())
    .pipe(z.string().regex(/^[A-Z0-9]{2,12}$/, { error: "A code is letters and digits, like CS1010." })),
  name: z.string().trim().min(1, { error: "Give the course's name." }).max(120, { error: "A name is at most 120 characters." }),
  credits: z.number().gt(0, { error: "Credits are more than 0, at most 20." }).max(20, { error: "Credits are more than 0, at most 20." }),
  letter: z.string().trim().toUpperCase().regex(/^[A-Z]{1,2}[+-]?$/, { error: "That isn't a grade." }),
};
const gradeInput = z.object({
  id: z.uuid({ error: "That isn't a course here." }).nullable(),
  semesterId: z.uuid({ error: "That isn't a semester here." }),
  ...gradeFields,
  additional: z.boolean(),
});
const pastedInput = z.object({
  semesterId: z.uuid({ error: "That isn't a semester here." }),
  rows: z.array(z.object(gradeFields)).min(1, { error: "There's nothing to add." }).max(MAX_PASTED, { error: "That's more courses than a semester holds." }),
});
const pointsInput = z.object({
  letter: z.string().regex(/^[A-Z]{1,2}[+-]?$/, { error: "That isn't a grade." }),
  points: z.number().min(0, { error: "Points are 0 to 10." }).max(10, { error: "Points are 0 to 10." }).nullable(),
});
const idInput = z.object({ id: z.uuid({ error: "That isn't here." }) });

const explainGrades = (constraint: string): string | null => {
  if (constraint === "pl_grades_once_a_semester") return "That course is in this semester already.";
  if (constraint === "pl_grades_letter_fkey") return "That grade isn't on the scale: add it to Grade points first.";
  if (constraint === "pl_grades_semester_id_fkey") return "That semester isn't there any more: reload the page.";
  return null;
};

/** Adds a semester, or renames or renumbers one. */
export async function saveSemester(input: unknown, deps: GradeChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = semesterInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, number, label: name } = parsed.data;
  const row = { number, label: name };
  const written = id === null ? await deps.writes.insertSemester(row) : await deps.writes.updateSemester(id, { ...row, updated_at: deps.now().toISOString() });
  return settle(written, (constraint) => (constraint === "pl_semesters_number_key" ? `You have a semester ${number} already.` : null));
}

/** Deletes a semester and its courses (the page asks first). */
export async function deleteSemester(input: unknown, deps: GradeChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return settle(await deps.writes.deleteSemester(parsed.data.id));
}

/** Adds a course's grade to a semester, or edits one. */
export async function saveGrade(input: unknown, deps: GradeChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = gradeInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, semesterId, ...grade } = parsed.data;
  const row = { semester_id: semesterId, ...grade };
  const written = id === null ? await deps.writes.insertGrade(row) : await deps.writes.updateGrade(id, { ...row, updated_at: deps.now().toISOString() });
  return settle(written, explainGrades);
}

export async function deleteGrade(input: unknown, deps: GradeChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return settle(await deps.writes.deleteGrade(parsed.data.id));
}

/** A semester's courses pasted from a grade card: added, or replacing the same codes. */
export async function addPastedGrades(input: unknown, deps: GradeChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = pastedInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  // Additional is left out: the upsert writes only the columns sent, so a course marked Additional stays so.
  const rows = parsed.data.rows.map((row) => ({ semester_id: parsed.data.semesterId, ...row }));
  const written = await deps.writes.upsertGrades(rows);
  return written.ok ? { ok: true, id: parsed.data.semesterId } : settle(written, explainGrades);
}

/** A letter's grade points; null stops it counting. */
export async function setGradePoints(input: unknown, deps: GradeChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = pointsInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return settle(await deps.writes.setGradePoints(parsed.data.letter, parsed.data.points, deps.now().toISOString()));
}

function invalid(error: z.ZodError): PlannerChange {
  return { ok: false, error: error.issues[0]?.message ?? "That isn't something the planner can save." };
}

function settle(written: Written, explain: (constraint: string) => string | null = () => null): PlannerChange {
  if (written.ok) return written;
  console.error("[planner] write failed:", written.error);
  if (written.error === NOT_THERE) return { ok: false, error: NOT_THERE };
  const known = written.constraint === null ? null : explain(written.constraint);
  return { ok: false, error: known ?? `Couldn't save it: ${written.error}` };
}
