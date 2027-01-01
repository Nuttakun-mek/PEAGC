import { ArrowLeft } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EventsAdminHeader } from "@/components/events-admin-header";
import { type EventDetails, EventsEntrySetupForm } from "@/components/events-entry-setup-form";
import { LoadErrorBanner, StatusBanner } from "@/components/status-banner";
import { PageHeader } from "@/components/ui/page-header";
import { card } from "@/components/ui/styles";
import { getSessionRoleKeys } from "@/lib/auth/admin-area";
import { publicOrigin } from "@/lib/auth/recovery";
import { loadAdminEvent } from "@/lib/events/admin-event";
import { defaultAssociationLookup } from "@/lib/events/association-lookup";
import { holdsSeat } from "@/lib/events/pairing";
import { eventAdminRoles, targetFields } from "@/lib/events/workflow-setup";
import { hasReceiverAccount, loadPaymentSettings } from "@/lib/payments/settings";
import { teeDescription } from "@/lib/scoring/courses";
import { collectLoadErrors } from "@/lib/supabase/errors";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";

type TeeRow = {
  archived_at: string | null;
  color: string | null;
  course_id: string;
  course_rating: number | null;
  golf_courses: { archived_at: string | null; name: string };
  id: string;
  name: string;
  par: number[];
  slope_rating: number | null;
};

async function loadSetup(clubId: string, eventId: string | null) {
  const supabase = await createClient();
  const [event, roles, details, tees, settings, lookup, people, links] = await Promise.all([
    eventId ? loadAdminEvent(clubId, eventId) : null,
    getSessionRoleKeys(clubId),
    eventId
      ? supabase
          .from("events")
          .select(["description", "includes", ...targetFields.map((target) => target.stored)].join(", "))
          .eq("club_id", clubId)
          .eq("id", eventId)
          .maybeSingle()
      : null,
    supabase
      .from("golf_course_tees")
      .select("id, name, color, course_id, course_rating, slope_rating, par, archived_at, golf_courses!inner(name, archived_at)")
      .eq("club_id", clubId)
      .limit(1000),
    loadPaymentSettings(supabase, clubId),
    defaultAssociationLookup(clubId),
    eventId
      ? fetchAllRows<{ division: string | null; status: string }>((from, to) =>
          supabase.from("event_registrations").select("division, status").eq("club_id", clubId).eq("event_id", eventId).neq("status", "cancelled").order("id").range(from, to),
        )
      : null,
    supabase.from("events").select("entry_slug").eq("club_id", clubId).not("entry_slug", "is", null).limit(1000),
  ]);
  if (eventId && !event) notFound();

  const byDivision: Record<string, number> = {};
  for (const row of people?.data ?? []) if (row.division) byDivision[row.division] = (byDivision[row.division] ?? 0) + 1;
  const inUse = [event?.courseTeeId, ...Object.values(event?.divisionTees ?? {})];
  return {
    canEdit: roles.some((role) => eventAdminRoles.includes(role)),
    canTakeMoney: hasReceiverAccount(settings),
    details: (details?.data ?? null) as unknown as EventDetails | null,
    event,
    // Saving over parts that did not load would clear them.
    loadError: collectLoadErrors("admin.events.setup", [
      { error: details?.error, label: "รายละเอียดกิจกรรม" },
      { error: tees.error, label: "สนามและที" },
      { error: people?.error, label: "ผู้สมัคร" },
    ]),
    lookup,
    people: { byDivision, seats: (people?.data ?? []).filter((row) => holdsSeat(row.status)).length, total: people?.data?.length ?? 0 },
    takenSlugs: (links.data ?? []).map((row) => row.entry_slug as string),
    tees: ((tees.data ?? []) as unknown as TeeRow[])
      .filter((tee) => inUse.includes(tee.id) || (!tee.archived_at && !tee.golf_courses.archived_at))
      .map((tee) => ({ color: tee.color, courseId: tee.course_id, courseName: tee.golf_courses.name, id: tee.id, label: teeDescription(tee), name: tee.name }))
      .sort((a, b) => a.courseName.localeCompare(b.courseName, "th") || a.name.localeCompare(b.name, "th")),
  };
}

/** Shown without an account in the preview (?bypass=admin): an empty form that cannot be saved. */
const preview: Awaited<ReturnType<typeof loadSetup>> = {
  canEdit: false,
  canTakeMoney: true,
  details: null,
  event: null,
  loadError: null,
  lookup: null,
  people: { byDivision: {}, seats: 0, total: 0 },
  takenSlugs: [],
  tees: [],
};

/** /admin/events?edit=new and ?edit=<event id>. `clubId` null = the preview. */
export async function EventsEntrySetup({ clubId, eventId }: { clubId: string | null; eventId: string | null }) {
  const [{ canEdit, loadError, ...setup }, requestHeaders] = await Promise.all([clubId ? loadSetup(clubId, eventId) : preview, headers()]);
  const origin = publicOrigin(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"), requestHeaders.get("x-forwarded-proto"));

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <div className="mx-auto w-full max-w-7xl">
        {setup.event ? (
          <EventsAdminHeader active="settings" event={setup.event} />
        ) : (
          <>
            <Link className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600 sm:min-h-0" href={clubId ? "/admin/events" : "/admin/events?bypass=admin"}>
              <ArrowLeft aria-hidden="true" className="size-4" />
              กิจกรรมออกรอบ
            </Link>
            <div className="mt-2">
              <PageHeader description="กรอกเท่าที่รู้ตอนนี้ แก้เพิ่มได้ทุกเมื่อ" title="สร้างกิจกรรม" />
            </div>
          </>
        )}

        <LoadErrorBanner error={loadError} />
        {canEdit ? null : (
          <StatusBanner className="mt-5" tone="warning">
            {clubId ? "บัญชีนี้ดูการตั้งค่าได้ แต่แก้ไขไม่ได้ ให้ผู้ดูแลชมรมหรือคณะกรรมการแก้ให้" : "โหมดทดลอง: บันทึกไม่ได้"}
          </StatusBanner>
        )}

        <div className={`${card} mt-5 max-w-4xl`}>
          <EventsEntrySetupForm {...setup} disabled={!canEdit || Boolean(loadError)} key={eventId ?? "new"} origin={origin} />
        </div>
      </div>
    </main>
  );
}
