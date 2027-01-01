import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseReason } from "@/lib/supabase/reason";
import type { Grade, GradePoint, Semester } from "./cgpa";

export type GradesLoad = { ok: true; scale: GradePoint[]; semesters: Semester[]; grades: Grade[] } | { ok: false; error: string };

/** PostgREST may send a numeric as a string. */
const numeric = z.union([z.number(), z.string()]).transform((value) => Number(value)).refine(Number.isFinite);

const scaleRows = z.array(z.object({ letter: z.string(), points: numeric.nullable(), position: z.number().int() }));
const semesterRows = z.array(z.object({ id: z.string(), number: z.number().int(), label: z.string().nullable() }));
const gradeRows = z.array(
  z.object({
    id: z.string(),
    semester_id: z.string(),
    code: z.string(),
    name: z.string(),
    credits: numeric,
    letter: z.string(),
    additional: z.boolean(),
  }),
);

/** The grade points, your semesters and their courses' grades, read with the signed-in session (RLS). */
export async function loadGrades(supabase: SupabaseClient): Promise<GradesLoad> {
  const [scale, semesters, grades] = await Promise.all([
    supabase.from("pl_grade_points").select("letter, points, position").order("position"),
    supabase.from("pl_semesters").select("id, number, label").order("number"),
    supabase.from("pl_grades").select("id, semester_id, code, name, credits, letter, additional").order("code"),
  ]);
  const refused = [scale, semesters, grades].find((reply) => reply.error);
  if (refused?.error) return { ok: false, error: supabaseReason(refused.error, refused.status) };
  const scaleData = scaleRows.safeParse(scale.data);
  const semesterData = semesterRows.safeParse(semesters.data);
  const gradeData = gradeRows.safeParse(grades.data);
  if (!scaleData.success || !semesterData.success || !gradeData.success) return { ok: false, error: "Supabase returned grades in an unexpected shape." };
  return {
    ok: true,
    scale: scaleData.data,
    semesters: semesterData.data,
    grades: gradeData.data.map((row) => ({
      id: row.id,
      semesterId: row.semester_id,
      code: row.code,
      name: row.name,
      credits: row.credits,
      letter: row.letter,
      additional: row.additional,
    })),
  };
}
