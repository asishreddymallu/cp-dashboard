import { describe, expect, test } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { created, noContent, on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { createSupabaseGoogleStore } from "./store";

const TABLE = "pl_google_connection";
const AT = new Date("2027-01-02T04:30:00Z");
const ROW = {
  google_sub: "112233",
  email: "owner@iith.ac.in",
  hosted_domain: "iith.ac.in",
  scopes: ["openid"],
  refresh_token: "v1.a.b.c",
  kernel_calendar_id: null,
  last_trial: null,
  last_trial_at: null,
  connected_at: "2027-01-02T04:00:00+00:00",
};

describe("createSupabaseGoogleStore", () => {
  test("reads the one connection, with the sealed token for the server only", async () => {
    const { supabase, fake } = supabaseWith(on("GET", TABLE, () => jsonResponse(ROW)));

    expect(await createSupabaseGoogleStore(supabase).read()).toEqual({
      ok: true,
      value: {
        sub: "112233",
        email: "owner@iith.ac.in",
        hostedDomain: "iith.ac.in",
        scopes: ["openid"],
        sealedToken: "v1.a.b.c",
        calendarId: null,
        lastTrial: null,
        lastTrialAt: null,
        connectedAt: "2027-01-02T04:00:00+00:00",
      },
    });
    expect(sent(fake, 0).params.get("id")).toBe("eq.1");
  });

  test("reads nothing when there's no connection, and says why a read failed", async () => {
    const none = supabaseWith(on("GET", TABLE, () => jsonResponse(null, 406)));
    const denied = supabaseWith(on("GET", TABLE, refused("permission denied for table pl_google_connection")));

    expect(await createSupabaseGoogleStore(none.supabase).read()).toEqual({ ok: true, value: null });
    expect(await createSupabaseGoogleStore(denied.supabase).read()).toMatchObject({ ok: false });
  });

  test("saves a grant over the one row, keeping the calendar and the last trial", async () => {
    const { supabase, fake } = supabaseWith(on("POST", TABLE, created));

    const saved = await createSupabaseGoogleStore(supabase).saveGrant(
      { sub: "112233", email: "owner@iith.ac.in", hostedDomain: "iith.ac.in", scopes: ["openid", "email"], sealedToken: "v1.x.y.z" },
      AT,
    );

    expect(saved).toEqual({ ok: true, value: null });
    const request = sent(fake, 0);
    expect(request.prefer).toContain("resolution=merge-duplicates");
    expect(request.params.get("on_conflict")).toBe("id");
    expect(request.body).toEqual({
      id: 1,
      google_sub: "112233",
      email: "owner@iith.ac.in",
      hosted_domain: "iith.ac.in",
      scopes: ["openid", "email"],
      refresh_token: "v1.x.y.z",
      connected_at: AT.toISOString(),
      updated_at: AT.toISOString(),
    });
  });

  test("saves a trial's results, the calendar it used and the scopes Google listed", async () => {
    const { supabase, fake } = supabaseWith(on("PATCH", TABLE, () => jsonResponse([{ id: 1 }])));

    const saved = await createSupabaseGoogleStore(supabase).saveTrial(
      { checks: [], calendarId: "kernel@group.calendar.google.com", scopes: ["openid"] },
      AT,
    );

    expect(saved).toEqual({ ok: true, value: null });
    expect(sent(fake, 0).body).toEqual({
      last_trial: { checks: [] },
      last_trial_at: AT.toISOString(),
      kernel_calendar_id: "kernel@group.calendar.google.com",
      scopes: ["openid"],
      updated_at: AT.toISOString(),
    });
  });

  test("a trial for a connection that's gone says so", async () => {
    const { supabase } = supabaseWith(on("PATCH", TABLE, () => jsonResponse([])));

    expect(await createSupabaseGoogleStore(supabase).saveTrial({ checks: [], calendarId: null, scopes: [] }, AT)).toEqual({
      ok: false,
      error: "Google isn't connected any more: reload the page.",
    });
  });

  test("removes the row", async () => {
    const { supabase, fake } = supabaseWith(on("DELETE", TABLE, noContent));

    expect(await createSupabaseGoogleStore(supabase).remove()).toEqual({ ok: true, value: null });
    expect(sent(fake, 0).params.get("id")).toBe("eq.1");
  });

  test("with no secret key, every call says so", async () => {
    const store = createSupabaseGoogleStore(null);

    expect(await store.read()).toEqual({ ok: false, error: "The server has no SUPABASE_SECRET_KEY, so Google can't be connected." });
    expect((await store.remove()).ok).toBe(false);
  });
});
