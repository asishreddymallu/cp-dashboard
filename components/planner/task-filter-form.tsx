import type { Course } from "@/lib/planner/model";
import { SHOW_LABELS, TASK_SHOWS, type TaskFilters } from "@/lib/planner/task-filters";
import { CONTROL, FIELD_LABEL, SECONDARY_BUTTON } from "./ui";

/** The Tasks page's filters as a plain GET form: they live in the URL, and need no JavaScript. */
export function TaskFilterForm({ filters, courses }: { filters: TaskFilters; courses: readonly Course[] }) {
  return (
    <form method="get" action="/tasks" className="flex flex-wrap items-end gap-3">
      <div className="flex min-w-40 flex-[1_1_12rem] flex-col gap-1.5">
        <label htmlFor="tasks-course" className={FIELD_LABEL}>
          Course
        </label>
        <select id="tasks-course" name="course" defaultValue={filters.course ?? ""} className={CONTROL}>
          <option value="">Every course</option>
          <option value="none">No course</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.shortName} · {course.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex min-w-40 flex-[1_1_12rem] flex-col gap-1.5">
        <label htmlFor="tasks-show" className={FIELD_LABEL}>
          Show
        </label>
        <select id="tasks-show" name="show" defaultValue={filters.show} className={CONTROL}>
          {TASK_SHOWS.map((show) => (
            <option key={show} value={show}>
              {SHOW_LABELS[show]}
            </option>
          ))}
        </select>
      </div>
      <label className="flex h-10 items-center gap-2">
        <input type="checkbox" name="done" value="1" defaultChecked={filters.done} className="size-4 accent-accent" />
        Show done
      </label>
      <button type="submit" className={SECONDARY_BUTTON}>
        Apply
      </button>
    </form>
  );
}
