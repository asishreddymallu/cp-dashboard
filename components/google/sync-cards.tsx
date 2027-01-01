import { CourseTag } from "@/components/planner/course-tag";
import { Card } from "@/components/ui/card";
import { CheckIcon, WarnIcon } from "@/components/ui/icons";
import { formatIstDateTime } from "@/lib/date";
import { importLine, syncLine, type SyncStatus } from "@/lib/google/sync-status";
import { ClassroomCourseActions } from "./classroom-course-actions";
import { RunButton } from "./run-button";

type Reply = { ok: true } | { ok: false; error: string };

interface ClassroomCardProps {
  status: SyncStatus;
  /** Google isn't set up here: the buttons are off. */
  off: boolean;
  importNow: () => Promise<Reply>;
  decide: (classroomId: string, decision: "auto" | "include" | "skip") => Promise<Reply>;
  link: (classroomId: string, courseId: string | null) => Promise<Reply>;
  add: (classroomId: string, input: unknown) => Promise<Reply>;
}

function Problems({ errors }: { errors: readonly string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {errors.map((error) => (
        <li key={error} className="flex items-start gap-2 text-pretty">
          <WarnIcon className="mt-0.75 shrink-0 text-warn" />
          {error}
        </li>
      ))}
    </ul>
  );
}

/**
 * The Classroom import (Planner part 3, round 1): Import now, what the last
 * import did, and each active Classroom course with why it's in or out.
 */
export function ClassroomCard({ status, off, importNow, decide, link, add }: ClassroomCardProps) {
  return (
    <Card title="Classroom" meta="Coursework into Tasks, this semester only">
      <div className="flex flex-col gap-3 px-5 py-4">
        <RunButton label="Import from Classroom now" busyLabel="Importing…" off={off} run={importNow} />
        {status.lastImportAt && status.lastImport ? (
          <p className="text-pretty text-text-muted">
            Last import {formatIstDateTime(status.lastImportAt)}: {importLine(status.lastImport)}
          </p>
        ) : (
          <p className="text-text-muted">No import yet. It also runs every 2 hours.</p>
        )}
        <Problems errors={status.lastImport?.errors ?? []} />
      </div>
      {status.courses.length > 0 ? (
        <ul className="divide-y divide-border-subtle border-t border-border">
          {status.courses.map((course) => (
            <li key={course.classroomId} className="flex flex-col gap-2 px-5 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="font-medium">
                  {course.name}
                  {course.section ? <span className="font-normal text-text-muted"> · {course.section}</span> : null}
                </h3>
                {course.linked ? (
                  <span className="inline-flex items-center gap-2">
                    <CourseTag course={course.linked} />
                    <span className="text-text-muted">{course.linked.name}</span>
                  </span>
                ) : course.importing ? (
                  <span className="text-text-muted">No Kernel course yet</span>
                ) : null}
              </div>
              <p className={`flex items-start gap-2 text-pretty ${course.importing ? "" : "text-text-muted"}`}>
                {course.importing ? <CheckIcon className="mt-0.75 shrink-0 text-ok" /> : null}
                {course.reason}
              </p>
              <ClassroomCourseActions course={course} kernelCourses={status.kernelCourses} off={off} decide={decide} link={link} add={add} />
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

/** The Kernel calendar's two-way sync: Sync now, what the last sync did, and who owns what. */
export function CalendarCard({ status, off, syncNow }: { status: SyncStatus; off: boolean; syncNow: () => Promise<Reply> }) {
  return (
    <Card title="Kernel calendar" meta="Two-way, every 10 minutes">
      <div className="flex flex-col gap-3 px-5 py-4">
        <p className="text-pretty">
          Move or delete an event in Google and its task follows; change anything else in Kernel. When both sides change the same thing, the later change wins.
        </p>
        <p className="text-pretty">
          Codeforces rounds are Kernel&apos;s: a round moved in Google is put back, since Codeforces sets the time, and one deleted in Google is skipped.
        </p>
        <RunButton label="Sync now" busyLabel="Syncing…" off={off} run={syncNow} />
        {status.lastSyncAt && status.lastSync ? (
          <p className="text-pretty text-text-muted">
            Last sync {formatIstDateTime(status.lastSyncAt)}: {syncLine(status.lastSync)}
          </p>
        ) : (
          <p className="text-text-muted">No sync yet.</p>
        )}
        <Problems errors={[...(status.lastSync?.errors ?? []), ...(status.lastSync?.contests?.errors ?? [])]} />
      </div>
    </Card>
  );
}
