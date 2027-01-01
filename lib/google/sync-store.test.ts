import { describe, expect, test } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { created, noContent, on, sent, supabaseWith } from "@/test/supabase-fake";
import { createSupabaseSyncStore, LEASE_MS } from "./sync-store";

const NOW = Date.parse("2027-01-05T04:30:00Z");

describe("createSupabaseSyncStore", () => {
  test("records seen courses without touching their link or decision", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "pl_classroom_courses", created));

    await createSupabaseSyncStore(supabase).saveSeenCourses(
      [{ classroomId: "c1", name: "CS2233", section: null, createdAt: Date.parse("2026-12-28T05:00:00Z") }],
      new Date(NOW),
    );

    const request = sent(fake, 0);
    expect(request.params.get("on_conflict")).toBe("classroom_id");
    expect(request.body).toEqual([
      { classroom_id: "c1", name: "CS2233", section: null, created_in_classroom: "2026-12-28T05:00:00.000Z", last_seen_at: "2027-01-05T04:30:00.000Z" },
    ]);
  });

  test("takes the lease only when it's free or has run out", async () => {
    const taken = supabaseWith(on("PATCH", "pl_google_connection", () => jsonResponse([{ id: 1 }])));
    const held = supabaseWith(on("PATCH", "pl_google_connection", () => jsonResponse([])));

    expect(await createSupabaseSyncStore(taken.supabase).acquireLease(NOW)).toBe(true);
    expect(await createSupabaseSyncStore(held.supabase).acquireLease(NOW)).toBe(false);
    const request = sent(taken.fake, 0);
    expect(request.body).toEqual({ sync_lease_until: new Date(NOW + LEASE_MS).toISOString() });
    expect(request.params.get("or")).toBe(`(sync_lease_until.is.null,sync_lease_until.lt."2027-01-05T04:30:00.000Z")`);
  });

  test("reads the states of the tasks it imported, and asks for none when there are none", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "pl_tasks", () => jsonResponse([{ id: "t1", status: "done", deleted_at: "2027-01-05T00:00:00Z" }])),
    );
    const store = createSupabaseSyncStore(supabase);

    expect(await store.taskStates(["t1"])).toEqual({ ok: true, value: [{ id: "t1", status: "done", deletedAt: Date.parse("2027-01-05T00:00:00Z") }] });
    expect(sent(fake, 0).params.get("id")).toBe("in.(t1)");
    expect(await store.taskStates([])).toEqual({ ok: true, value: [] });
    expect(fake.calls).toHaveLength(1);
  });

  test("with no secret key, says so and never takes the lease", async () => {
    const store = createSupabaseSyncStore(null);

    expect(await store.classroomCourses()).toEqual({ ok: false, error: "The server has no SUPABASE_SECRET_KEY, so Google can't be synced." });
    expect(await store.acquireLease(NOW)).toBe(false);
  });

  test("releases the lease", async () => {
    const { supabase, fake } = supabaseWith(on("PATCH", "pl_google_connection", noContent));

    await createSupabaseSyncStore(supabase).releaseLease();

    expect(sent(fake, 0).body).toEqual({ sync_lease_until: null });
  });
});
