import "server-only";
import { z } from "zod";
import type { Api } from "./api";
import { dueOfCoursework, type Coursework } from "./classroom-rules";
import type { Sorted } from "./errors";

/*
 * The Classroom API, as a student (Planner part 3, round 1): your active
 * courses, their published coursework, and your own submissions. Scopes:
 * classroom.courses.readonly and classroom.coursework.me.readonly.
 */

const CLASSROOM = "https://classroom.googleapis.com/v1";
const NAME = "Google Classroom API";
const PAGE_SIZE = "100";
/** More pages than any course has: a loop Google never ends can't run forever. */
const MAX_PAGES = 10;

export type Listed<T> = { ok: true; value: T[] } | { ok: false; sorted: Sorted };

export interface ClassroomCourse {
  id: string;
  name: string;
  section: string | null;
  /** The course's description heading, which often holds its code. */
  heading: string | null;
  /** When Classroom made it, epoch ms. */
  createdAt: number | null;
}

const UNREADABLE: Sorted = {
  status: "error",
  summary: "Google's reply wasn't what Kernel expected.",
  google: { httpStatus: 200, status: null, reason: null, message: "The reply didn't have the fields Kernel reads." },
};

/** Every page of a list, following nextPageToken. */
async function allPages<T>(api: Api, path: string, params: Record<string, string>, key: string, item: z.ZodType<T>): Promise<Listed<T>> {
  const list = z.object({ [key]: z.array(item).optional() });
  const next = z.object({ nextPageToken: z.string().optional() });
  const items: T[] = [];
  let pageToken: string | undefined;
  for (let pages = 0; pages < MAX_PAGES; pages += 1) {
    const query = new URLSearchParams({ ...params, ...(pageToken ? { pageToken } : {}) });
    const reply = await api(NAME, "GET", `${CLASSROOM}${path}?${query.toString()}`);
    if (!reply.ok) return reply;
    const parsed = list.safeParse(reply.body ?? {});
    const token = next.safeParse(reply.body ?? {});
    if (!parsed.success || !token.success) return { ok: false, sorted: UNREADABLE };
    items.push(...((parsed.data[key] as T[] | undefined) ?? []));
    pageToken = token.data.nextPageToken || undefined;
    if (!pageToken) break;
  }
  return { ok: true, value: items };
}

const timeOf = (text: string | undefined) => (text ? Date.parse(text) : null);

const courseSchema = z.object({
  id: z.string(),
  name: z.string(),
  section: z.string().optional(),
  descriptionHeading: z.string().optional(),
  creationTime: z.string().optional(),
});

/** Your active courses: Classroom keeps last semester's active too, so the import filters them (classroom-rules.ts). */
export async function listCourses(api: Api): Promise<Listed<ClassroomCourse>> {
  const listed = await allPages(api, "/courses", { studentId: "me", courseStates: "ACTIVE", pageSize: PAGE_SIZE }, "courses", courseSchema);
  if (!listed.ok) return listed;
  return {
    ok: true,
    value: listed.value.map((course) => ({
      id: course.id,
      name: course.name,
      section: course.section ?? null,
      heading: course.descriptionHeading ?? null,
      createdAt: timeOf(course.creationTime),
    })),
  };
}

const courseWorkSchema = z.object({
  id: z.string(),
  title: z.string(),
  dueDate: z.object({ year: z.number(), month: z.number(), day: z.number() }).optional(),
  dueTime: z.object({ hours: z.number().optional(), minutes: z.number().optional() }).optional(),
  alternateLink: z.string().optional(),
});

const submissionSchema = z.object({
  courseWorkId: z.string(),
  state: z.string().optional(),
  updateTime: z.string().optional(),
});

/** A course's published coursework, each with your submission's state. */
export async function listCoursework(api: Api, courseId: string): Promise<Listed<Coursework>> {
  const course = `/courses/${encodeURIComponent(courseId)}`;
  const [work, submissions] = await Promise.all([
    allPages(api, `${course}/courseWork`, { courseWorkStates: "PUBLISHED", pageSize: PAGE_SIZE }, "courseWork", courseWorkSchema),
    // "-": every piece of coursework in the course; "me": only your own submissions.
    allPages(api, `${course}/courseWork/-/studentSubmissions`, { userId: "me", pageSize: PAGE_SIZE }, "studentSubmissions", submissionSchema),
  ]);
  if (!work.ok) return work;
  if (!submissions.ok) return submissions;

  const byWork = new Map(submissions.value.map((submission) => [submission.courseWorkId, submission]));
  return {
    ok: true,
    value: work.value.map((item) => {
      const submission = byWork.get(item.id);
      return {
        id: item.id,
        title: item.title,
        due: dueOfCoursework(item.dueDate, item.dueTime),
        link: item.alternateLink ?? null,
        submissionState: submission?.state ?? null,
        submittedAt: timeOf(submission?.updateTime),
      };
    }),
  };
}
