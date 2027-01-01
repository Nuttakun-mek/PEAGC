import { NextResponse } from "next/server";

import { eventOperationRoles, getStaffClub } from "@/lib/auth/staff";
import { csvResponseInit, toCsv } from "@/lib/csv";
import { type AssociationResult, type EntrantMemberState, type ReviewStatus, associationLabels, entrantMemberLabels, reviewStatusLabels } from "@/lib/entries/labels";
import { type EntryPaymentState, entryOwesMoney, entryPaymentState } from "@/lib/entries/state";
import { isPairable, registrationStatusLabels } from "@/lib/events/pairing";
import { loadEventTees } from "@/lib/events/tees";
import { formatBangkokDateTime } from "@/lib/lessons/booking";
import { paymentRecordStatusLabels } from "@/lib/payments";
import { logDbError } from "@/lib/supabase/errors";

const exportRoles = [...eventOperationRoles, "finance_officer", "auditor"];

/** Empty for what this account may not see. */
const labelOf = <Key extends string>(labels: Record<Key, string>, key: Key | undefined) => (key ? labels[key] : "");

type Row = {
  checked_in_at: string | null;
  created_at: string;
  declared_handicap: number | null;
  division: string | null;
  event_entries: {
    association_code: string | null;
    department: string | null;
    employee_code: string;
    first_name: string;
    last_name: string;
    phone: string;
    ref: string;
    review_reason: string | null;
    review_status: ReviewStatus;
    title_prefix: string | null;
  } | null;
  event_pairing_groups: { group_no: number; start_hole: number; tee_time: string | null } | null;
  guest_name: string | null;
  id: string;
  members: {
    department: string | null;
    email: string | null;
    employee_code: string | null;
    full_name: string;
    handicap: number | null;
    member_code: string | null;
    nickname: string | null;
    phone: string | null;
  } | null;
  /** Newest first; empty for staff without a finance role. */
  payment_records: { amount: number; status: string }[];
  status: string;
};

type Check = { association: AssociationResult; member_state: EntrantMemberState; payment: EntryPaymentState; registration_id: string };

/** One column: its heading and what stands in it for a person. */
type Column = [heading: string, value: (row: Row, index: number) => unknown];

/**
 * CSV exports for one event. `?type=`
 *   participants (default) - everyone, including waitlist/cancelled, with payment state
 *   unpaid                 - who still has to send money: the list "ค้างชำระ" of the event page
 *   entries                - the entry forms as sent, with the results of the check
 *   pairing                - tee sheet ordered by group, for the starter / caddie master
 */
export async function GET(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const type = new URL(request.url).searchParams.get("type") ?? "participants";
  const staff = await getStaffClub(exportRoles);

  if (staff.status === "anonymous") {
    return NextResponse.redirect(new URL(`/login?next=/admin/events/${eventId}`, request.url));
  }
  if (staff.status === "forbidden") {
    return new NextResponse("ไม่มีสิทธิ์เข้าถึง", { status: 403 });
  }

  const [{ data: event }, registrations, checks, tees] = await Promise.all([
    staff.supabase.from("events").select("event_date, member_price, slip_with_entry").eq("club_id", staff.clubId).eq("id", eventId).maybeSingle(),
    staff.supabase
      .from("event_registrations")
      .select(
        "id, status, guest_name, division, declared_handicap, created_at, checked_in_at, members(full_name, nickname, member_code, employee_code, department, phone, email, handicap), event_entries(ref, title_prefix, first_name, last_name, employee_code, association_code, department, phone, review_status, review_reason), event_pairing_groups(group_no, tee_time, start_hole), payment_records(amount, status)",
      )
      .eq("club_id", staff.clubId)
      .eq("event_id", eventId)
      .order("created_at", { ascending: true })
      .order("created_at", { ascending: false, referencedTable: "payment_records" })
      .limit(1000),
    // Tells staff without a finance role where the money of an entry stands; no rows on one-press events.
    staff.supabase.rpc("event_entry_checks", { p_event: eventId }),
    type === "pairing" ? loadEventTees(staff.supabase, staff.clubId, eventId) : null,
  ]);

  if (!event) {
    return new NextResponse("ไม่พบกิจกรรม", { status: 404 });
  }
  if (registrations.error) {
    logDbError("event_export", registrations.error);
    return new NextResponse("ดึงข้อมูลไม่สำเร็จ", { status: 500 });
  }

  const rows = registrations.data as unknown as Row[];
  const checkOf = new Map(((checks.data ?? []) as Check[]).map((row) => [row.registration_id, row]));
  const hasFee = Number(event.member_price) > 0;

  /** undefined = this account may not see it. */
  function paymentOf(row: Row): EntryPaymentState | undefined {
    const known = checkOf.get(row.id)?.payment;
    if (known) return known;
    if (row.payment_records.length) return entryPaymentState(row.payment_records.map((payment) => payment.status));
    return ({ paid: "approved", payment_review: "review", pending_payment: "none", registered: "none" } as Record<string, EntryPaymentState>)[row.status];
  }
  function paymentWords(row: Row) {
    const payment = paymentOf(row);
    if (!hasFee && (!payment || payment === "none")) return "ไม่มีค่าใช้จ่าย";
    return payment === "none" ? "ยังไม่ส่งสลิป" : payment ? paymentRecordStatusLabels[payment] : "";
  }

  const teeName = new Map(tees?.tees.map((tee) => [tee.id, tee.name]));
  const position: Column = ["ลำดับ", (_, index) => index + 1];
  const ref: Column = ["เลขที่ใบสมัคร", (row) => row.event_entries?.ref];
  const name: Column = ["ชื่อ-นามสกุล", (row) => row.members?.full_name ?? row.guest_name];
  const nickname: Column = ["ชื่อเล่น", (row) => row.members?.nickname];
  const memberCode: Column = ["เลขสมาชิก", (row) => row.members?.member_code];
  const employeeCode: Column = ["รหัสพนักงาน", (row) => row.members?.employee_code ?? row.event_entries?.employee_code];
  const associationCode: Column = ["เลขสมาชิกสมาคมสโมสร", (row) => row.event_entries?.association_code];
  const department: Column = ["หน่วยงาน", (row) => row.members?.department ?? row.event_entries?.department];
  const phone: Column = ["โทร", (row) => row.members?.phone ?? row.event_entries?.phone];
  const division: Column = ["ประเภท", (row) => row.division];
  const clubHandicap: Column = ["แต้มต่อที่ชมรมตั้ง (HC)", (row) => row.members?.handicap];
  const declaredHandicap: Column = ["แต้มต่อที่แจ้ง", (row) => row.declared_handicap];
  const status: Column = ["สถานะการสมัคร", (row) => registrationStatusLabels[row.status] ?? row.status];
  const payment: Column = ["สถานะการชำระ", paymentWords];
  const amount: Column = ["ยอดชำระ", (row) => row.payment_records[0]?.amount];
  const group: Column = ["ก๊วน", (row) => row.event_pairing_groups?.group_no];
  const teeTime: Column = ["เวลาออกตัว", (row) => row.event_pairing_groups?.tee_time?.slice(0, 5)];
  const checkedIn: Column = ["เช็กอิน", (row) => (row.checked_in_at ? formatBangkokDateTime(row.checked_in_at) : "")];
  const sentAt: Column = ["วันที่สมัคร", (row) => formatBangkokDateTime(row.created_at)];

  let people = rows;
  let columns: Column[];
  switch (type) {
    case "pairing":
      people = rows
        .filter((row) => isPairable(row.status))
        .sort((a, b) => (a.event_pairing_groups?.group_no ?? Infinity) - (b.event_pairing_groups?.group_no ?? Infinity) || a.created_at.localeCompare(b.created_at));
      columns = [
        ["ก๊วน", (row) => row.event_pairing_groups?.group_no ?? "ยังไม่จัด"],
        teeTime,
        ["หลุมเริ่ม", (row) => row.event_pairing_groups?.start_hole],
        name,
        nickname,
        memberCode,
        division,
        // Own tee, else the event's; empty when the event has no course.
        ["ที", (row) => teeName.get(tees?.registrations.get(row.id)?.courseTeeId ?? tees?.defaultTeeId ?? "")],
        clubHandicap,
        declaredHandicap,
        phone,
        checkedIn,
      ];
      break;
    case "entries":
      people = rows.filter((row) => row.event_entries);
      columns = [
        position,
        ref,
        ["คำนำหน้า", (row) => row.event_entries?.title_prefix],
        ["ชื่อ", (row) => row.event_entries?.first_name],
        ["นามสกุล", (row) => row.event_entries?.last_name],
        ["รหัสพนักงาน", (row) => row.event_entries?.employee_code],
        associationCode,
        ["สังกัด", (row) => row.event_entries?.department],
        ["โทร", (row) => row.event_entries?.phone],
        division,
        declaredHandicap,
        ["เทียบกับข้อมูลสมาคม", (row) => labelOf(associationLabels, checkOf.get(row.id)?.association)],
        ["ผลตรวจสิทธิ์", (row) => labelOf(reviewStatusLabels, row.event_entries?.review_status)],
        ["เหตุผลที่แจ้งผู้สมัคร", (row) => row.event_entries?.review_reason],
        status,
        payment,
        amount,
        ["สมาชิกชมรม", (row) => labelOf(entrantMemberLabels, row.members ? "member" : checkOf.get(row.id)?.member_state)],
        memberCode,
        sentAt,
      ];
      break;
    default:
      if (type === "unpaid") {
        people = rows.filter((row) => entryOwesMoney({ hasFee, payment: paymentOf(row), registrationStatus: row.status, slipWithEntry: event.slip_with_entry }));
      }
      columns = [
        position,
        ref,
        name,
        nickname,
        memberCode,
        employeeCode,
        associationCode,
        division,
        department,
        phone,
        ["อีเมล", (row) => row.members?.email],
        clubHandicap,
        declaredHandicap,
        status,
        payment,
        amount,
        group,
        teeTime,
        checkedIn,
        sentAt,
      ];
  }

  const body = toCsv(
    columns.map(([heading]) => heading),
    people.map((row, index) => columns.map(([, value]) => value(row, index))),
  );
  const file = ["pairing", "entries", "unpaid"].includes(type) ? type : "participants";
  return new NextResponse(body, csvResponseInit(`${file}-${event.event_date}.csv`));
}
