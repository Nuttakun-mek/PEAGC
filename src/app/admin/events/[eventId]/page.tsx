import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import { setEventStatus } from "@/app/admin/events/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { EventsAdminHeader } from "@/components/events-admin-header";
import { type CheckinPerson, EventsEntryCheckin } from "@/components/events-entry-checkin";
import { EventsEntrySignup } from "@/components/events-entry-signup";
import { EventsEntrySteps } from "@/components/events-entry-steps";
import { EventsPlayerTees } from "@/components/events-player-tees";
import { LoadErrorBanner, StatusBanner, toneForStatus } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { MoreSettings } from "@/components/ui/more-settings";
import { buttonClass } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { getSessionRoleKeys, requireAdminArea } from "@/lib/auth/admin-area";
import { publicOrigin } from "@/lib/auth/recovery";
import { eventOperationRoles } from "@/lib/auth/staff";
import { formatThaiTime } from "@/lib/display";
import { type ReviewStatus, usesEntryForm } from "@/lib/entries/labels";
import { type EntryPaymentState, bangkokDate, entryOwesMoney } from "@/lib/entries/state";
import { loadAdminEvent } from "@/lib/events/admin-event";
import { isPairable } from "@/lib/events/pairing";
import { loadEventTees } from "@/lib/events/tees";
import { eventWorkflow, moneySent, workflowCounts } from "@/lib/events/workflow";
import { eventAdminRoles } from "@/lib/events/workflow-setup";
import { eventStatusLabels } from "@/lib/labels";
import { financeRoles } from "@/lib/payments/decision";
import { hasReceiverAccount, loadPaymentSettings } from "@/lib/payments/settings";
import { loadClubHandicaps } from "@/lib/scoring/club-handicap";
import { formatHandicap } from "@/lib/scoring/handicap";
import { collectLoadErrors, dbFailureMessages } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string; status?: string; view?: string }>;
};

type Registration = {
  checked_in_at: string | null;
  declared_handicap: number | null;
  division: string | null;
  event_entries: { employee_code: string; phone: string | null; ref: string; review_status: ReviewStatus } | null;
  event_pairing_groups: { group_no: number; start_hole: number; tee_time: string | null } | null;
  guest_name: string | null;
  id: string;
  member_id: string | null;
  members: { full_name: string; handicap: number | null; member_code: string | null; nickname: string | null; phone: string | null } | null;
  promoted_at: string | null;
  status: string;
};

const statusMessages: Record<string, React.ReactNode> = {
  ...dbFailureMessages,
  created: "สร้างกิจกรรมแล้ว ยังเป็นฉบับร่าง ทำต่อตามขั้นตอนด้านล่าง",
  "division-failed": "บันทึกการตั้งค่าแล้ว แต่ย้ายผู้สมัครไปชื่อประเภทใหม่ไม่สำเร็จ กำหนดประเภทรายคนได้ในรายชื่อด้านล่าง",
  "event-account-required": (
    <>
      ยังเปิดรับสมัครไม่ได้ ชมรมยังไม่ได้ตั้งบัญชีรับเงิน ผู้สมัครจะไม่รู้ว่าต้องโอนไปที่ไหน{" "}
      <Link className="underline underline-offset-4" href="/admin/payments/settings">ตั้งบัญชีรับเงิน</Link>
    </>
  ),
  "event-link-required": "ยังเปิดรับสมัครไม่ได้ ตั้งชื่อลิงก์ในหน้าแก้ไขกิจกรรมก่อน",
  "event-restored": "นำกิจกรรมกลับมาแล้ว",
  "event-status-changed": "เปลี่ยนสถานะกิจกรรมแล้ว",
  "permission-denied": "บัญชีนี้เปลี่ยนการตั้งค่ากิจกรรมไม่ได้ ให้ผู้ดูแลชมรมหรือคณะกรรมการทำให้",
  "signup-opened": "เปิดรับสมัครแล้ว ส่งลิงก์ให้ผู้สมัครได้เลย",
  "signup-stopped": "ปิดรับสมัครแล้ว เปิดใหม่ได้ทุกเมื่อ",
  "tee-mismatch": "ทีที่เลือกไม่ได้อยู่ในสนามของกิจกรรมนี้ เลือกใหม่",
  "tees-failed": "บันทึกทีไม่สำเร็จ",
  "tees-female": "ตั้งทีให้ผู้หญิงตามคำนำหน้าแล้ว คนที่ไม่มีคำนำหน้าให้ตั้งเองในรายชื่อ",
  "tees-no-course": "เลือกสนามและทีของกิจกรรมก่อน แล้วจึงตั้งทีรายคน",
  "tees-no-female": "ไม่พบผู้เล่นที่คำนำหน้าเป็น นาง หรือ นางสาว ตั้งทีเองในรายชื่อ",
  "tees-reset": "ทุกคนกลับมาใช้ทีหลักแล้ว",
  "tees-saved": "บันทึกทีของผู้เล่นแล้ว แต้มต่อสนามและสกอร์สุทธิคิดตามทีใหม่",
  "tees-unchanged": "ไม่มีทีที่เปลี่ยน",
  "update-failed": "บันทึกไม่สำเร็จ ลองอีกครั้ง",
  "update-not-saved": "ยังไม่ได้บันทึก บัญชีนี้อาจไม่มีสิทธิ์แก้ไขกิจกรรม",
  updated: "บันทึกการตั้งค่าแล้ว",
};

type StatusAction = { confirm?: string; label: string; status: string };
const cancel: StatusAction = { confirm: "ผู้สมัครทุกคนจะเห็นว่ากิจกรรมถูกยกเลิก", label: "ยกเลิกกิจกรรม", status: "cancelled" };
const archive: StatusAction = { confirm: "ซ่อนจากรายการและหน้าสมาชิก ข้อมูลยังอยู่ครบ นำกลับมาได้", label: "เก็บถาวร", status: "archived" };
const restore: StatusAction = { label: "นำกลับมาเป็นฉบับร่าง", status: "draft" };

/** What is left for each status; opening and closing the sign-up stand in "การรับสมัคร". */
const statusActions: Record<string, StatusAction[]> = {
  archived: [restore],
  cancelled: [restore, archive],
  closed: [{ label: "ทำเครื่องหมายว่าเสร็จสิ้น", status: "completed" }, cancel, archive],
  completed: [{ label: "ยังไม่เสร็จ กลับไปเป็นปิดรับสมัคร", status: "closed" }, archive],
  draft: [archive],
  open: [cancel, archive],
};

export default async function EventOverviewPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: `/admin/events/${eventId}`, requiredRole: "admin", searchParams: query });
  await requireAdminArea("events", access);

  if (!access.clubId) {
    return (
      <main className="px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <StatusBanner tone="warning">หน้าจัดการกิจกรรมต้องเข้าสู่ระบบด้วยบัญชีผู้ดูแลจริง</StatusBanner>
          <Link className={`${buttonClass("secondary")} mt-4`} href="/admin/events?bypass=admin">กลับไปกิจกรรมออกรอบ</Link>
        </div>
      </main>
    );
  }

  const { clubId } = access;
  const supabase = await createClient();
  const [event, roles, registrations, checks, cards, settings, tees, requestHeaders] = await Promise.all([
    loadAdminEvent(clubId, eventId),
    getSessionRoleKeys(clubId),
    supabase
      .from("event_registrations")
      .select(
        "id, status, guest_name, member_id, division, declared_handicap, checked_in_at, promoted_at, members(full_name, nickname, member_code, phone, handicap), event_entries(ref, phone, employee_code, review_status), event_pairing_groups(group_no, tee_time, start_hole)",
      )
      .eq("club_id", clubId)
      .eq("event_id", eventId)
      .order("created_at")
      .limit(1000),
    // Where the money of each entry stands; no rows for one-press events.
    supabase.rpc("event_entry_checks", { p_event: eventId }),
    supabase.from("verified_scores").select("id, competitions!inner(event_id)", { count: "exact", head: true }).eq("competitions.event_id", eventId),
    loadPaymentSettings(supabase, clubId),
    loadEventTees(supabase, clubId, eventId),
    headers(),
  ]);
  if (!event) notFound();

  const rows = (registrations.data ?? []) as unknown as Registration[];
  // The handicap players bring to this event.
  const clubHandicaps = await loadClubHandicaps(
    supabase,
    clubId,
    rows.flatMap((row) => (row.member_id && isPairable(row.status) ? [{ id: row.member_id, manual: row.members?.handicap ?? null }] : [])),
    { before: event.eventDate },
  );
  const handicapOf = (row: Registration) => (row.member_id ? clubHandicaps.get(row.member_id)?.index : null) ?? row.members?.handicap ?? (row.declared_handicap === null ? null : Number(row.declared_handicap));
  const nameOf = ({ guest_name, members }: Registration) => (members ? (members.nickname ? `${members.full_name} (${members.nickname})` : members.full_name) : (guest_name ?? "ผู้สมัคร"));

  const now = new Date();
  const payments = new Map(((checks.data ?? []) as { payment: EntryPaymentState; registration_id: string }[]).map((row) => [row.registration_id, row.payment]));
  const steps = rows.map((row) => ({
    checkedIn: Boolean(row.checked_in_at),
    grouped: Boolean(row.event_pairing_groups),
    payment: payments.get(row.id) ?? null,
    review: row.event_entries?.review_status ?? null,
    status: row.status,
  }));
  const groups = new Set(rows.flatMap((row) => row.event_pairing_groups?.group_no ?? [])).size;
  const has = (allowed: string[]) => roles.some((role) => allowed.includes(role));
  const canEdit = has(eventAdminRoles);
  const canRun = has(eventOperationRoles);
  const workflow = eventWorkflow(
    event,
    workflowCounts(event, steps, { cards: cards.count ?? 0, groups }, now),
    { canDecideMoney: has(financeRoles), canEdit, canRun, canTakeMoney: hasReceiverAccount(settings) },
    now,
  );

  const queue = rows.filter((row) => row.status === "waitlist").map((row) => row.id);
  const teeNames = new Map(tees.tees.map((tee) => [tee.id, tee.name]));
  const people: CheckinPerson[] = rows.map((row, index) => {
    const group = row.event_pairing_groups;
    const teeId = tees.registrations.get(row.id)?.courseTeeId;
    const { payment } = steps[index];
    return {
      checkedInAt: row.checked_in_at ? formatThaiTime(row.checked_in_at) : null,
      code: row.members?.member_code ?? row.event_entries?.employee_code ?? null,
      division: row.division,
      entry: Boolean(row.event_entries),
      group: group ? `ก๊วน ${group.group_no} · ${formatThaiTime(group.tee_time, "ยังไม่กำหนดเวลา")} · หลุม ${group.start_hole}` : null,
      handicap: isPairable(row.status) ? formatHandicap(handicapOf(row), "") || null : null,
      id: row.id,
      memberId: row.member_id,
      name: nameOf(row),
      owes: entryOwesMoney({ hasFee: event.memberPrice > 0, payment: payment ?? undefined, registrationStatus: row.status, slipWithEntry: event.slipWithEntry }),
      payment,
      phone: row.members?.phone ?? row.event_entries?.phone ?? null,
      promoted: Boolean(row.promoted_at),
      queue: row.status === "waitlist" ? queue.indexOf(row.id) + 1 : null,
      ref: row.event_entries?.ref ?? null,
      status: row.status,
      tee: teeId && teeId !== tees.defaultTeeId ? (teeNames.get(teeId) ?? null) : null,
    };
  });

  const today = bangkokDate(now);
  const origin = publicOrigin(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"), requestHeaders.get("x-forwarded-proto"));
  const signup = <EventsEntrySignup canEdit={canEdit} event={event} now={now} origin={origin} />;
  const status = event.archivedAt ? "archived" : event.status;
  const paid = steps.filter(moneySent).length;
  const statusMessage = query.status ? statusMessages[query.status] : null;

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <div className="mx-auto w-full max-w-7xl">
        <EventsAdminHeader active="overview" event={event} />
        {statusMessage ? <StatusBanner className="mt-5" floating tone={toneForStatus(query.status)}>{statusMessage}</StatusBanner> : null}
        <LoadErrorBanner
          error={collectLoadErrors("admin.event_overview", [
            { error: registrations.error, label: "ผู้สมัคร" },
            { error: checks.error, label: "สถานะการเงินของใบสมัคร" },
            { error: cards.error, label: "จำนวนการ์ดที่ยืนยัน" },
          ])}
        />

        <EventsEntrySteps eventId={event.id} eventName={event.name} next={workflow.next} steps={workflow.steps} />

        {/* On the day the desk comes first; before it, the sign-up does. */}
        {today < event.eventDate ? signup : null}
        <EventsEntryCheckin
          canRun={canRun}
          divisions={event.divisions}
          eventId={event.id}
          exportPath={`/admin/events/${event.id}/export`}
          fee={event.memberPrice}
          form={usesEntryForm(event.entryMode)}
          key={query.view ?? ""}
          people={people}
          startView={query.view}
          today={today === event.eventDate}
        />
        {today < event.eventDate ? null : signup}

        <EventsPlayerTees
          canEdit={canEdit}
          data={tees}
          eventId={event.id}
          open={Boolean(query.status?.startsWith("tee"))}
          players={rows.filter((row) => isPairable(row.status)).map((row) => ({ handicap: handicapOf(row), id: row.id, name: nameOf(row) }))}
        />

        {canEdit ? (
          <div className="mt-6">
            <MoreSettings hint={`ตอนนี้: ${eventStatusLabels[status] ?? status}`} title="สถานะของกิจกรรม">
              <div className="flex flex-wrap gap-2">
                {(statusActions[status] ?? []).map((item) => (
                  <form action={setEventStatus} key={item.status}>
                    <input name="eventId" type="hidden" value={event.id} />
                    <input name="status" type="hidden" value={item.status} />
                    {item.confirm ? (
                      <ConfirmSubmitButton
                        className={buttonClass("danger", "sm")}
                        confirmLabel={item.label}
                        message={item.status === "cancelled" && paid ? `${item.confirm} และต้องคืนเงินให้ ${paid} คนที่ส่งสลิปแล้ว การเงินเห็นในรายการ “ต้องคืนเงิน”` : item.confirm}
                        title={`${item.label}?`}
                      >
                        {item.label}
                      </ConfirmSubmitButton>
                    ) : (
                      <SubmitButton className={buttonClass("secondary", "sm")}>{item.label}</SubmitButton>
                    )}
                  </form>
                ))}
              </div>
            </MoreSettings>
          </div>
        ) : null}
      </div>
    </main>
  );
}
