import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EventsAdminHeader } from "@/components/events-admin-header";
import type { DeskEntry } from "@/components/events-entry-card";
import { EventsEntryDesk } from "@/components/events-entry-desk";
import { EventsEntryErase } from "@/components/events-entry-erase";
import { LoadErrorBanner, StatusBanner, toneForStatus } from "@/components/status-banner";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { getSessionRoleKeys, requireAdminArea } from "@/lib/auth/admin-area";
import { eventOperationRoles } from "@/lib/auth/staff";
import { formatThaiDate, formatThaiDateTime } from "@/lib/display";
import { type AssociationResult, type EntrantMemberState, type ReviewStatus, usesEntryForm } from "@/lib/entries/labels";
import { type EntryPaymentState, bangkokDate, entryOwesMoney } from "@/lib/entries/state";
import { loadAdminEvent } from "@/lib/events/admin-event";
import { entryPile, eraseDays } from "@/lib/events/workflow-entries";
import { eventAdminRoles } from "@/lib/events/workflow-setup";
import { financeRoles } from "@/lib/payments/decision";
import { slipChecks } from "@/lib/payments/slip-checks";
import { collectLoadErrors, dbFailureMessages } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ add?: string; bypass?: string; entry?: string; status?: string }>;
};

type EntryRow = {
  association_code: string | null;
  created_at: string;
  department: string | null;
  employee_code: string;
  erased_at: string | null;
  event_registrations: {
    checked_in_at: string | null;
    declared_handicap: number | string | null;
    division: string | null;
    member_id: string | null;
    members: { member_code: string | null } | null;
    status: string;
  };
  first_name: string;
  last_name: string;
  phone: string;
  ref: string;
  registration_id: string;
  review_reason: string | null;
  review_status: ReviewStatus;
  title_prefix: string | null;
};

type CheckRow = {
  association: AssociationResult;
  member_state: EntrantMemberState;
  payment: EntryPaymentState;
  registration_id: string;
  suggested_member: string | null;
  suggested_name: string | null;
};

type PaymentRow = {
  amount: number | string;
  event_registration_id: string;
  files: { mime_type: string | null } | null;
  payer_name: string | null;
  slip_file_id: string | null;
  slip_transaction_ref: string | null;
  status: string;
  transferred_at: string | null;
  verification: unknown;
};

type DirectoryRow = { association_member_code: string | null; department: string | null; employee_code: string; full_name: string };

export const metadata: Metadata = { title: "ใบสมัคร" };

const statusMessages: Record<string, string> = {
  ...dbFailureMessages,
  "entries-removed": "ลบข้อมูลส่วนตัวแล้ว ผลแข่งและยอดเงินยังอยู่",
  "erase-failed": "ลบข้อมูลไม่สำเร็จ ลองอีกครั้ง",
  "erase-name-mismatch": "ยังไม่ได้ลบ ชื่อกิจกรรมที่พิมพ์ไม่ตรง",
  "nothing-to-erase": "ไม่มีข้อมูลที่ต้องลบแล้ว",
};

/** Results that need the association's record beside what was typed. */
const differing: (AssociationResult | null)[] = ["name_differs", "code_differs", "inactive"];

export default async function EventEntriesPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: `/admin/events/${eventId}/entries`, requiredRole: "admin", searchParams: query });
  await requireAdminArea("events", access);

  if (!access.clubId) {
    return (
      <main className="px-4 py-6 sm:px-6">
        <StatusBanner className="mx-auto max-w-3xl" tone="warning">
          หน้าใบสมัครต้องเข้าสู่ระบบด้วยบัญชีผู้ดูแลจริง{" "}
          <Link className="underline underline-offset-4" href="/admin/events?bypass=admin">กลับไปหน้ากิจกรรม</Link>
        </StatusBanner>
      </main>
    );
  }

  const { clubId } = access;
  const roles = await getSessionRoleKeys(clubId);
  const has = (allowed: string[]) => roles.some((role) => allowed.includes(role));
  const mayRead = has(eventOperationRoles);
  const canDecideMoney = has(financeRoles);
  const supabase = await createClient();
  const [event, entries, checks, payments] = await Promise.all([
    loadAdminEvent(clubId, eventId),
    supabase
      .from("event_entries")
      .select(
        "registration_id, ref, employee_code, title_prefix, first_name, last_name, phone, association_code, department, review_status, review_reason, erased_at, created_at, event_registrations!inner(status, division, declared_handicap, checked_in_at, member_id, members(member_code))",
      )
      .eq("club_id", clubId)
      .eq("event_id", eventId)
      .order("created_at")
      .limit(1000),
    supabase.rpc("event_entry_checks", { p_event: eventId }),
    canDecideMoney
      ? supabase
          .from("payment_records")
          .select("event_registration_id, amount, status, slip_file_id, transferred_at, payer_name, slip_transaction_ref, verification, files(mime_type), event_registrations!inner(event_id)")
          .eq("club_id", clubId)
          .eq("event_registrations.event_id", eventId)
          .in("status", ["approved", "review", "rejected", "refunded"])
          .order("created_at", { ascending: false })
          .limit(1000)
      : { data: null, error: null },
  ]);
  if (!event) notFound();

  const rows = (entries.data ?? []) as unknown as EntryRow[];
  const checkOf = new Map(((checks.data ?? []) as CheckRow[]).map((row) => [row.registration_id, row]));
  const undecided = (row: EntryRow) => ["waiting", "returned"].includes(entryPile({ review: row.review_status, status: row.event_registrations.status }));
  const codes = has(eventAdminRoles) ? rows.filter((row) => undecided(row) && differing.includes(checkOf.get(row.registration_id)?.association ?? null)).map((row) => row.employee_code) : [];
  const directory = codes.length
    ? await supabase.from("employee_directory").select("employee_code, full_name, association_member_code, department").eq("club_id", clubId).in("employee_code", codes.slice(0, 200))
    : { data: null, error: null };
  const directoryOf = new Map(((directory.data ?? []) as DirectoryRow[]).map((row) => [row.employee_code, row]));

  const slips = (payments.data ?? []) as unknown as PaymentRow[];
  const list: DeskEntry[] = rows.map((row) => {
    const { event_registrations: registration } = row;
    const check = checkOf.get(row.registration_id);
    const record = directoryOf.get(row.employee_code);
    const payment = check?.payment ?? null;
    // The newest one in the state that counts for this entry.
    const slip = slips.find((candidate) => candidate.event_registration_id === row.registration_id && candidate.status === payment);
    return {
      association: check?.association ?? null,
      checkedIn: Boolean(registration.checked_in_at),
      directory: record && undecided(row) ? { associationCode: record.association_member_code, department: record.department, name: record.full_name } : null,
      erased: Boolean(row.erased_at),
      id: row.registration_id,
      member: registration.member_id ? { code: registration.members?.member_code ?? null, id: registration.member_id } : null,
      memberState: check?.member_state ?? null,
      name: `${row.first_name} ${row.last_name}`,
      owes: entryOwesMoney({ hasFee: event.memberPrice > 0, payment: payment ?? undefined, registrationStatus: registration.status, slipWithEntry: event.slipWithEntry }),
      payment,
      reason: row.review_reason,
      ref: row.ref,
      review: row.review_status,
      sentAt: formatThaiDateTime(row.created_at),
      slip: slip
        ? {
            amount: Number(slip.amount),
            fileId: slip.slip_file_id,
            mimeType: slip.files?.mime_type ?? null,
            payer: slip.payer_name,
            reference: slip.slip_transaction_ref,
            status: slip.status,
            transferredAt: slip.transferred_at,
            warnings: slipChecks({ line: null, match: undefined, reference: slip.slip_transaction_ref, verification: slip.verification })
              .filter((found) => found.ok === false)
              .map((found) => [found.text, found.detail].filter(Boolean).join(": ")),
          }
        : null,
      status: registration.status,
      suggested: check?.suggested_member ? { id: check.suggested_member, name: check.suggested_name ?? "" } : null,
      values: {
        association_code: row.association_code ?? "",
        department: row.department ?? "",
        division: registration.division ?? "",
        employee_code: row.employee_code,
        first_name: row.first_name,
        handicap: registration.declared_handicap === null ? "" : String(Number(registration.declared_handicap)),
        last_name: row.last_name,
        phone: row.phone,
        title_prefix: row.title_prefix ?? "",
      },
    };
  });

  const today = bangkokDate(new Date());
  const form = usesEntryForm(event.entryMode);
  const canAdd = form && !event.archivedAt && today <= event.eventDate && ["draft", "open", "closed"].includes(event.status);
  const noDirectory = event.requireAssociation && list.some((entry) => entry.association === "no_directory" && entryPile(entry) === "waiting");
  const outsiders = rows.filter((row) => !row.event_registrations.member_id && !row.erased_at).length;
  const erase = eraseDays(event.eventDate);

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <div className="mx-auto w-full max-w-7xl">
        <EventsAdminHeader active="entries" event={event} />
        {query.status && statusMessages[query.status] ? (
          <StatusBanner className="mt-5" floating tone={toneForStatus(query.status)}>{statusMessages[query.status]}</StatusBanner>
        ) : null}
        <LoadErrorBanner
          error={collectLoadErrors("admin.event_entries", [
            { error: entries.error, label: "ใบสมัคร" },
            { error: checks.error, label: "ผลเทียบกับข้อมูลสมาคม" },
            { error: payments.error, label: "สลิป" },
            { error: directory.error, label: "ข้อมูลสมาคม" },
          ])}
        />

        {!mayRead ? (
          <StatusBanner className="mt-6">บัญชีนี้ดูใบสมัครไม่ได้ เพราะมีข้อมูลส่วนตัวของผู้สมัคร ให้ผู้ดูแลชมรม คณะกรรมการ หรือผู้อำนวยการแข่งขันตรวจให้</StatusBanner>
        ) : !form && !rows.length ? (
          <div className={`${card} mt-6 text-sm text-ink-muted`}>
            <p>กิจกรรมนี้สมาชิกกดสมัครในแอป จึงไม่มีใบสมัครให้ตรวจ รายชื่อผู้สมัครอยู่ที่หน้าภาพรวม</p>
            <Link className={`${buttonClass("secondary", "sm")} mt-3`} href={`/admin/events/${event.id}#participants`}>ดูรายชื่อผู้สมัคร</Link>
          </div>
        ) : (
          <>
            {noDirectory ? (
              <StatusBanner className="mt-5" title="ยังไม่มีรายชื่อสมาชิกสมาคมให้เทียบ">
                ตรวจเองแล้วติ๊กเลือกเพื่ออนุมัติได้เลย{" "}
                {has(eventAdminRoles) ? (
                  <>
                    หรือ <Link className="underline underline-offset-4" href="/admin/employees">นำเข้ารายชื่อสมาคม</Link> แล้วระบบจะเทียบให้ทุกใบ
                  </>
                ) : (
                  "หรือให้ผู้ดูแลชมรมนำเข้ารายชื่อสมาคม แล้วระบบจะเทียบให้ทุกใบ"
                )}
              </StatusBanner>
            ) : null}
            <EventsEntryDesk
              canAdd={canAdd}
              canDecideMoney={canDecideMoney}
              canSearchMembers={has(eventAdminRoles)}
              entries={list}
              event={{
                associationLookup: event.associationLookupUrl ? { label: event.associationLookupLabel, url: event.associationLookupUrl } : null,
                divisions: event.divisions,
                fee: event.memberPrice,
                id: event.id,
                requireAssociation: event.requireAssociation,
                requireClubMember: event.requireClubMember,
              }}
              key={`${query.entry ?? ""}${query.add ?? ""}`}
              startAdding={query.add === "1"}
              startEntry={query.entry}
            />
            {today > event.eventDate && outsiders && has(["platform_owner", "club_admin"]) ? (
              <section className={`${card} mt-6 grid scroll-mt-20 gap-3`} id="erase">
                <h2 className="text-h2 font-semibold text-ink">ลบข้อมูลส่วนตัวของผู้ที่ไม่ได้เป็นสมาชิก</h2>
                <p className="max-w-3xl text-sm text-ink-muted">
                  ชื่อ รหัส เบอร์โทร สังกัด เลขสมาชิกสมาคม และชื่อผู้โอนของ {outsiders} คนจะหายไป เหลือเลขที่ใบสมัคร ประเภท สกอร์ ผลแข่ง และยอดเงิน{" "}
                  {/* The nightly job that erases by itself only runs once this is set. */}
                  {process.env.CRON_SECRET ? `ระบบลบให้เองวันที่ ${formatThaiDate(erase.due)}` : `ครบกำหนดลบวันที่ ${formatThaiDate(erase.due)} เจ้าหน้าที่ต้องกดลบที่นี่`}
                </p>
                {today >= erase.byStaff ? (
                  <EventsEntryErase count={outsiders} eventId={event.id} eventName={event.name} />
                ) : (
                  <p className="text-sm font-medium text-ink">ลบเองได้ตั้งแต่ {formatThaiDate(erase.byStaff)} เผื่อเวลาให้แก้ผลแข่งก่อน</p>
                )}
              </section>
            ) : null}
          </>
        )}
      </div>
    </main>
  );
}
