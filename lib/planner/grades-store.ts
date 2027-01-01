import type { SupabaseClient } from "@supabase/supabase-js";
import type { GradeWrites } from "./grades-change";
import { answer, type Written } from "./store";

const NO_SECRET_KEY = "The server has no SUPABASE_SECRET_KEY, so nothing can be saved.";

type Reply = { data: unknown; error: { message?: string } | null; status: number };

/** pl_semesters, pl_grades and pl_grade_points, written with `write`, a client holding the secret key. */
export function createSupabaseGradeWrites(write: SupabaseClient | null): GradeWrites {
  if (!write) {
    const none = async (): Promise<Written> => ({ ok: false, error: NO_SECRET_KEY, constraint: null });
    return {
      insertSemester: none,
      updateSemester: none,
      deleteSemester: none,
      insertGrade: none,
      updateGrade: none,
      deleteGrade: none,
      upsertGrades: none,
      setGradePoints: none,
    };
  }
  const first = (reply: Reply) => answer({ ...reply, data: Array.isArray(reply.data) ? reply.data[0] : reply.data });
  return {
    insertSemester: async (row) => answer(await write.from("pl_semesters").insert(row).select("id").single()),
    updateSemester: async (id, changes) => first(await write.from("pl_semesters").update(changes).eq("id", id).select("id")),
    deleteSemester: async (id) => first(await write.from("pl_semesters").delete().eq("id", id).select("id")),
    insertGrade: async (row) => answer(await write.from("pl_grades").insert(row).select("id").single()),
    updateGrade: async (id, changes) => first(await write.from("pl_grades").update(changes).eq("id", id).select("id")),
    deleteGrade: async (id) => first(await write.from("pl_grades").delete().eq("id", id).select("id")),
    upsertGrades: async (rows) => first(await write.from("pl_grades").upsert([...rows], { onConflict: "semester_id,code" }).select("id")),
    async setGradePoints(letter, points, at) {
      const reply = await write.from("pl_grade_points").update({ points, updated_at: at }).eq("letter", letter).select("letter");
      // A grade's row is named by its letter: the letter stands in for an id.
      const rows = Array.isArray(reply.data) ? (reply.data as { letter: string }[]).map((row) => ({ id: row.letter })) : reply.data;
      return first({ ...reply, data: rows });
    },
  };
}
