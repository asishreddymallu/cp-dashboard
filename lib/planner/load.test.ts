import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { loadCourses, loadDueSoonTasks, loadExams, loadMarks, loadTasks } from "./load";

const NOW = Date.parse("2027-01-01T15:00:00+05:30");

const courseRow = (fields: Record<string, unknown>) => ({
  id: "c1",
  code: "CS2233",
  name: "Data Structures",
  short_name: "DS",
  credits: 3,
  professor: null,
  colour: "blue",
  slot: null,
  segment_from: null,
  segment_to: null,
  room: null,
  archived_at: null,
  ...fields,
});

const taskRow = (fields: Record<string, unknown>) => ({
  id: "t1",
  course_id: "c1",
  kind: "assignment",
  title: "Assignment 3",
  due_at: "2027-01-08T18:29:00+00:00",
  due_all_day: false,
  estimate_minutes: null,
  status: "todo",
  done_at: null,
  notes: null,
  source: "quick_add",
  created_at: "2026-12-31T10:00:00+00:00",
  exam_part: null,
  room: null,
  syllabus: null,
  ...fields,
});

describe("loadCourses", () => {
  it("reads every course, active ones first by code, then the archived", async () => {
    const { supabase } = supabaseWith(
      on("GET", "pl_courses", () =>
        jsonResponse([
          courseRow({ id: "old", code: "CS1010", archived_at: "2026-12-01T00:00:00+00:00" }),
          courseRow({ id: "ma", code: "MA1110", short_name: "Calc", credits: "4.5" }),
          courseRow({ id: "ds" }),
        ]),
      ),
    );

    const load = await loadCourses(supabase);

    expect(load.ok && load.courses.map((course) => course.id)).toEqual(["ds", "ma", "old"]);
    expect(load.ok && load.courses[1]).toMatchObject({ shortName: "Calc", credits: 4.5, archivedAt: null });
    expect(load.ok && load.courses[2]?.archivedAt).toBe(Date.parse("2026-12-01T00:00:00Z"));
  });

  it("says why when Supabase refuses", async () => {
    const { supabase } = supabaseWith(on("GET", "pl_courses", refused("permission denied for table pl_courses")));

    expect(await loadCourses(supabase)).toEqual({ ok: false, error: "permission denied for table pl_courses" });
  });
});

describe("loadTasks", () => {
  it("reads tasks not deleted, open or done in the last 30 days", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "pl_tasks", () => jsonResponse([taskRow({})])));

    const load = await loadTasks(supabase, NOW);

    const { params } = sent(fake, 0);
    expect(params.get("deleted_at")).toBe("is.null");
    // Quoted, as the repo's other timestamp filters in or() are: the value holds ":" and ".".
    expect(params.get("or")).toBe('(status.neq.done,done_at.gte."2026-12-02T09:30:00.000Z")');
    expect(load).toEqual({
      ok: true,
      tasks: [
        {
          id: "t1",
          courseId: "c1",
          kind: "assignment",
          title: "Assignment 3",
          dueAt: Date.parse("2027-01-08T18:29:00Z"),
          dueAllDay: false,
          estimateMinutes: null,
          status: "todo",
          doneAt: null,
          notes: null,
          source: "quick_add",
          createdAt: Date.parse("2026-12-31T10:00:00Z"),
          examPart: null,
          room: null,
          syllabus: null,
        },
      ],
    });
  });

  it("reads an exam's part, room and syllabus", async () => {
    const { supabase } = supabaseWith(
      on("GET", "pl_tasks", () => jsonResponse([taskRow({ kind: "exam", title: "Midsem", exam_part: "midsem", room: "LHC 1", syllabus: "Chapters 1 to 4" })])),
    );

    const load = await loadTasks(supabase, NOW);

    expect(load.ok && load.tasks[0]).toMatchObject({ examPart: "midsem", room: "LHC 1", syllabus: "Chapters 1 to 4" });
  });

  it("reads a deadline imported from Classroom", async () => {
    const { supabase } = supabaseWith(on("GET", "pl_tasks", () => jsonResponse([taskRow({ source: "classroom" })])));

    const load = await loadTasks(supabase, NOW);

    expect(load.ok && load.tasks[0]?.source).toBe("classroom");
  });

  it("says so when a row isn't the shape it expects", async () => {
    const { supabase } = supabaseWith(on("GET", "pl_tasks", () => jsonResponse([taskRow({ kind: "chore" })])));

    expect(await loadTasks(supabase, NOW)).toEqual({ ok: false, error: "Supabase returned tasks in an unexpected shape." });
  });
});

describe("loadDueSoonTasks", () => {
  it("asks for open tasks due within 7 days, and keeps what Due soon shows", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "pl_tasks", () =>
        jsonResponse([
          taskRow({ id: "quiz-gone", kind: "quiz", due_at: "2027-01-01T03:30:00+00:00" }),
          taskRow({ id: "late", due_at: "2026-12-31T18:29:00+00:00" }),
          taskRow({ id: "soon", due_at: "2027-01-05T03:30:00+00:00" }),
          // 8 Jan 23:59 is past the window, which ends 8 Jan 15:00 India time.
          taskRow({ id: "past-the-window" }),
        ]),
      ),
    );

    const load = await loadDueSoonTasks(supabase, NOW);

    const { params } = sent(fake, 0);
    expect(params.get("status")).toBe("neq.done");
    expect(params.get("due_at")).toBe("lte.2027-01-08T09:30:00.000Z");
    expect(load.ok && load.tasks.map((task) => task.id)).toEqual(["late", "soon"]);
  });
});

describe("loadExams", () => {
  it("asks for quizzes and exams not deleted, by when they are", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "pl_tasks", () => jsonResponse([taskRow({ kind: "exam", exam_part: "endsem" })])));

    const load = await loadExams(supabase);

    const { params } = sent(fake, 0);
    expect(params.get("deleted_at")).toBe("is.null");
    expect(params.get("kind")).toBe("in.(quiz,exam)");
    expect(params.get("order")).toBe("due_at.asc");
    expect(load.ok && load.tasks[0]?.examPart).toBe("endsem");
  });
});

describe("loadMarks", () => {
  it("reads every mark, numbers as numbers however PostgREST sends them", async () => {
    const { supabase } = supabaseWith(
      on("GET", "pl_marks", () =>
        jsonResponse([{ id: "m1", course_id: "c1", task_id: "t1", title: "Midsem", score: "24.50", max_score: 30, weight: "30.00" }]),
      ),
    );

    expect(await loadMarks(supabase)).toEqual({
      ok: true,
      marks: [{ id: "m1", courseId: "c1", taskId: "t1", title: "Midsem", score: 24.5, maxScore: 30, weight: 30 }],
    });
  });

  it("says why when Supabase refuses", async () => {
    const { supabase } = supabaseWith(on("GET", "pl_marks", refused("permission denied for table pl_marks")));

    expect(await loadMarks(supabase)).toEqual({ ok: false, error: "permission denied for table pl_marks" });
  });
});
