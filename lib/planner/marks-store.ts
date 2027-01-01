import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseReason } from "@/lib/supabase/reason";
import type { MarkWrites } from "./marks-change";
import { answer, type Written } from "./store";

const NO_SECRET_KEY = "The server has no SUPABASE_SECRET_KEY, so nothing can be saved.";

/** pl_marks, and deleting a pl_courses row, written with `write`, a client holding the secret key. */
export function createSupabaseMarkWrites(write: SupabaseClient | null): MarkWrites {
  const none: Written = { ok: false, error: NO_SECRET_KEY, constraint: null };
  if (!write) {
    return {
      insertMark: async () => none,
      updateMark: async () => none,
      deleteMark: async () => none,
      courseHolds: async () => ({ ok: false, error: NO_SECRET_KEY }),
      deleteCourse: async () => none,
    };
  }
  const first = (reply: { data: unknown; error: { message?: string } | null; status: number }) =>
    answer({ ...reply, data: Array.isArray(reply.data) ? reply.data[0] : reply.data });
  return {
    insertMark: async (row) => answer(await write.from("pl_marks").insert(row).select("id").single()),
    updateMark: async (id, changes) => first(await write.from("pl_marks").update(changes).eq("id", id).select("id")),
    deleteMark: async (id) => first(await write.from("pl_marks").delete().eq("id", id).select("id")),
    async courseHolds(courseId) {
      const [marks, tasks] = await Promise.all([
        write.from("pl_marks").select("id", { count: "exact", head: true }).eq("course_id", courseId),
        write.from("pl_tasks").select("id", { count: "exact", head: true }).eq("course_id", courseId).is("deleted_at", null),
      ]);
      const refused = [marks, tasks].find((reply) => reply.error);
      if (refused?.error) return { ok: false, error: supabaseReason(refused.error, refused.status) };
      return { ok: true, marks: marks.count ?? 0, tasks: tasks.count ?? 0 };
    },
    async deleteCourse(courseId) {
      // Its deleted tasks are kept only for Undo: they go with it, or the course couldn't.
      const purged = await write.from("pl_tasks").delete().eq("course_id", courseId).not("deleted_at", "is", null);
      if (purged.error) return answer(purged);
      return first(await write.from("pl_courses").delete().eq("id", courseId).select("id"));
    },
  };
}
