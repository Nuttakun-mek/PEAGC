import "server-only";

import { diffAuditData } from "@/lib/audit-diff";
import type { Hh69CreditRow } from "@/lib/hh69/sessions";
import type { ApplicantSnapshot } from "@/lib/lessons/applicant-links";
import { bangkokDate } from "@/lib/lessons/booking";
import { classifyDbError, collectLoadErrors, logDbError } from "@/lib/supabase/errors";
import type { createClient } from "@/lib/supabase/server";

import {
  bookingDisplayStatus,
  buildMemberPreview,
  ledgerBalance,
  membershipSummary,
  mergeAuditRows,
  paymentPurposeLabels,
  pickField,
  pointReasonLabels,
  queuePositions,
  splitByDate,
} from "./member-360";
import type {
  Member360Audit,
  Member360Booking,
  Member360Data,
  Member360Directory,
  Member360Member,
  Member360Notification,
  Member360Package,
  Member360Payment,
  Member360PointRow,
  Member360Term,
} from "./member-360-data";
import { eventState, loadMyEvents } from "./my-events";
import { type HistoryProject, signupHistory } from "./signup-history";

type Client = Awaited<ReturnType<typeof createClient>>;
type DbError = { code?: string | null; details?: string | null; hint?: string | null; message?: string | null } | null;
type Row = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Roles that may read payment_records under RLS (payments_select_by_finance). */
const paymentRoles = ["platform_owner", "club_admin", "finance_officer", "auditor"];

export function isMemberId(value: string) {
  return UUID.test(value);
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Optional table from another track: missing table/column = not available (no banner). */
function optional(label: string, error: DbError, failures: Array<{ error: DbError; label: string }>) {
  if (!error) return true;
  if (classifyDbError(error) === "schema-outdated") {
    logDbError(`admin.member360 optional ${label}`, error);
    return false;
  }
  failures.push({ error, label });
  return false;
}

type CourseLink = { applicant: ApplicantSnapshot; booking_id: string; created_at: string };
type CourseFigures = Pick<Hh69CreditRow, "absent" | "attended" | "awaiting_check_in" | "booking_id" | "remaining" | "required" | "upcoming"> & { cohort_id: string };

/** `figures` is null when they could not be read; an application without a row in them was cancelled. */
function toProject({ applicant, booking_id: id, created_at }: CourseLink, figures: CourseFigures[] | null): HistoryProject {
  const row = figures?.find((item) => item.booking_id === id);
  return {
    absent: row?.absent ?? 0,
    came: row?.attended ?? 0,
    cancelled: figures !== null && !row,
    cohortId: row?.cohort_id,
    // The rule of courseSummary: every class held and ticked, and none left to place.
    finished: Boolean(row && row.attended + row.absent > 0 && row.upcoming + row.awaiting_check_in === 0 && row.remaining <= 0),
    id,
    required: row?.required ?? applicant.session_count ?? 0,
    signedUpAt: applicant.booked_at ?? created_at,
    startsAt: null,
    title: applicant.cohort_title ?? "โครงการเรียน",
  };
}

export async function loadMember360(
  supabase: Client,
  clubId: string,
  memberId: string,
  roleKeys: string[],
): Promise<Member360Data | null> {
  const today = bangkokDate();
  const failures: Array<{ error: DbError; label: string }> = [];
  const paymentAccess = roleKeys.some((role) => paymentRoles.includes(role));

  const [memberResult, bookings, registrations, notifications, unread, terms, packages, points, courseLinks] = await Promise.all([
    supabase.from("members").select("*, member_types(name)").eq("club_id", clubId).eq("id", memberId).maybeSingle(),
    supabase
      .from("lesson_bookings")
      .select(
        "id, status, slot_id, queue_seq, booked_at, checked_in_at, lesson_slots(id, title, lesson_date, start_time, end_time, coach_name, venue, capacity, status, lesson_programs(name))",
      )
      .eq("club_id", clubId)
      .eq("member_id", memberId)
      .limit(500),
    loadMyEvents(supabase, memberId, paymentAccess),
    supabase
      .from("member_notifications")
      .select("id, notification_type, channel, subject, status, sent_at, created_at, read_at")
      .eq("club_id", clubId)
      .eq("member_id", memberId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("member_notifications")
      .select("id", { count: "exact", head: true })
      .eq("club_id", clubId)
      .eq("member_id", memberId)
      .is("read_at", null),
    supabase.from("membership_terms").select("*").eq("member_id", memberId).limit(50),
    supabase
      .from("lesson_enrollment_balances")
      .select("created_at, credits_remaining, credits_total, credits_used, enrollment_id, expires_at, package_name, program_id, status")
      .eq("member_id", memberId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("point_txns").select("*").eq("member_id", memberId).limit(2000),
    supabase.from("lesson_applicant_links").select("booking_id, applicant, created_at").eq("member_id", memberId).eq("status", "linked").limit(50),
  ]);
  if (memberResult.error) {
    logDbError("admin.member360 member", memberResult.error);
    return null;
  }
  const raw = memberResult.data as Row | null;
  if (!raw) return null;

  const member: Member360Member = {
    affiliation: str(raw.affiliation),
    association_member_code: str(raw.association_member_code),
    avatar_url: str(raw.avatar_url),
    department: str(raw.department),
    email: str(raw.email),
    employee_code: str(raw.employee_code),
    employee_directory_id: str(raw.employee_directory_id),
    employee_match_detail: (raw.employee_match_detail as { reason?: string } | null) ?? null,
    employee_match_status: str(raw.employee_match_status),
    full_name: str(raw.full_name) ?? "สมาชิก",
    handicap: num(raw.handicap),
    id: memberId,
    joined_at: str(raw.joined_at),
    line_id: str(raw.line_id),
    member_code: str(raw.member_code),
    member_type: one(raw.member_types as { name: string } | { name: string }[] | null)?.name ?? null,
    nickname: str(raw.nickname),
    organization: str(raw.organization),
    phone: str(raw.phone),
    status: str(raw.status) ?? "active",
    user_id: str(raw.user_id),
  };
  const membershipExpiresAt = str(raw.membership_expires_at);

  if (bookings.error) failures.push({ error: bookings.error, label: "การจองเรียน" });
  if (registrations.error) failures.push({ error: registrations.error, label: "การสมัครกิจกรรม" });
  if (notifications.error) failures.push({ error: notifications.error, label: "การแจ้งเตือน" });
  if (packages.error) failures.push({ error: packages.error, label: "แพ็กเกจเรียน" });
  if (courseLinks.error) failures.push({ error: courseLinks.error, label: "โครงการเรียน" });
  const termsAvailable = optional("membership_terms", terms.error, failures);
  const pointsAvailable = optional("point_txns", points.error, failures);

  // ---------- lessons ----------
  type BookingJoin = {
    booked_at: string | null;
    checked_in_at: string | null;
    id: string;
    lesson_slots: {
      capacity: number | null;
      coach_name: string | null;
      end_time: string | null;
      id: string;
      lesson_date: string;
      lesson_programs: { name: string } | { name: string }[] | null;
      start_time: string | null;
      title: string | null;
      venue: string | null;
    } | null;
    queue_seq: number | null;
    slot_id: string;
    status: string;
  };
  const bookingRows = ((bookings.data ?? []) as unknown as BookingJoin[]).filter((row) => one(row.lesson_slots));
  const dateOfBooking = (row: BookingJoin) => {
    const slot = one(row.lesson_slots);
    return slot ? `${slot.lesson_date}T${slot.start_time ?? "00:00"}` : null;
  };
  const lessonSplit = splitByDate(
    bookingRows.filter((row) => row.status !== "cancelled" || (dateOfBooking(row) ?? "") < today),
    dateOfBooking,
    today,
  );
  const upcomingSlotIds = [...new Set(lessonSplit.upcoming.map((row) => row.slot_id))];
  const registrationIds = registrations.events.map((event) => event.id);
  const courseRows = (courseLinks.data ?? []) as CourseLink[];
  const nothing = { data: null, error: null };
  const directorySelect =
    "id, employee_code, full_name, membership_status, member_type, association_member_code, position, department, affiliation, employment_status, archived_at";

  const [directory, queue, paid, figures] = await Promise.all([
    member.employee_directory_id
      ? supabase.from("employee_directory").select(directorySelect).eq("club_id", clubId).eq("id", member.employee_directory_id).maybeSingle()
      : member.employee_code
        ? supabase.from("employee_directory").select(directorySelect).eq("club_id", clubId).eq("employee_code", member.employee_code).is("archived_at", null).maybeSingle()
        : nothing,
    upcomingSlotIds.length
      ? supabase.from("lesson_bookings").select("id, slot_id, status, queue_seq, booked_at").in("slot_id", upcomingSlotIds).neq("status", "cancelled").limit(2000)
      : nothing,
    paymentAccess
      ? supabase
          .from("payment_records")
          .select("id, amount, status, purpose, description, reviewed_at, created_at, slip_file_id, event_registration_id")
          .eq("club_id", clubId)
          .or([`member_id.eq.${memberId}`, ...(registrationIds.length ? [`event_registration_id.in.(${registrationIds.join(",")})`] : [])].join(","))
          .order("created_at", { ascending: false })
          .limit(100)
      : nothing,
    courseRows.length
      ? supabase
          .schema("hh69")
          .from("booking_credits")
          .select("absent, attended, awaiting_check_in, booking_id, cohort_id, remaining, required, upcoming")
          .in("booking_id", courseRows.map((row) => row.booking_id))
      : nothing,
  ]);
  if (directory.error) failures.push({ error: directory.error, label: "ฐานสมาชิกสมาคม" });
  if (paid.error) failures.push({ error: paid.error, label: "การชำระเงิน" });
  if (figures.error) failures.push({ error: figures.error, label: "โครงการเรียน" });
  if (queue.error) logDbError("admin.member360 slot queue", queue.error);
  const positions = queuePositions((queue.data ?? []) as Array<{ booked_at: string | null; id: string; queue_seq: number | null; slot_id: string; status: string }>);
  const toBooking = (row: BookingJoin): Member360Booking => {
    const slot = one(row.lesson_slots)!;
    return {
      checkedInAt: row.checked_in_at,
      coach: slot.coach_name,
      date: slot.lesson_date,
      endTime: slot.end_time,
      id: row.id,
      program: one(slot.lesson_programs)?.name ?? null,
      startTime: slot.start_time,
      status: bookingDisplayStatus(row.status, positions.get(row.id), slot.capacity),
      title: slot.title ?? one(slot.lesson_programs)?.name ?? "รอบเรียน",
      venue: slot.venue,
    };
  };
  const lessons = {
    past: lessonSplit.past.map(toBooking),
    upcoming: lessonSplit.upcoming.filter((row) => row.status !== "cancelled").map(toBooking),
  };

  // ---------- events ----------
  const eventSplit = splitByDate(registrations.events, (event) => event.date, today);
  const events = { past: eventSplit.past, upcoming: eventSplit.upcoming.filter((event) => event.ahead) };
  const registrationNames = new Map(registrations.events.map((event) => [event.id, event.name]));

  // ---------- payments ----------
  const paymentRows = (paid.data ?? []) as Row[];
  const payments: Member360Payment[] = paymentRows.map((row) => {
    const purpose = str(row.purpose) ?? "event";
    const registrationId = str(row.event_registration_id);
    return {
      amount: num(row.amount) ?? 0,
      createdAt: String(row.created_at),
      hasSlip: Boolean(row.slip_file_id),
      id: String(row.id),
      label: str(row.description) ?? (registrationId ? registrationNames.get(registrationId) : null) ?? paymentPurposeLabels[purpose] ?? "อื่นๆ",
      purpose,
      reviewedAt: str(row.reviewed_at),
      status: str(row.status) ?? "pending",
    };
  });

  // ---------- membership ----------
  const termRows = termsAvailable ? ((terms.data ?? []) as Row[]) : [];
  const summaryInput = membershipExpiresAt ? [...termRows, { ends_on: membershipExpiresAt, status: "active" }] : termRows;
  const summary = membershipSummary(summaryInput, today);
  const membershipTerms: Member360Term[] = termRows
    .map((term) => ({
      endsOn: pickField<string>(term, ["period_end", "ends_on", "end_date", "expires_on"]),
      fee: num(pickField(term, ["fee", "amount", "price"])),
      id: String(term.id),
      startsOn: pickField<string>(term, ["period_start", "starts_on", "start_date"]),
      status: str(term.status),
    }))
    .sort((a, b) => String(b.endsOn ?? "").localeCompare(String(a.endsOn ?? "")));

  // ---------- everything they signed up for ----------
  const packageRows = packages.error ? null : ((packages.data ?? []) as Member360Package[]);
  const history = signupHistory({
    bookings: bookingRows.map((row) => {
      const slot = one(row.lesson_slots)!;
      return { bookedAt: row.booked_at, course: one(slot.lesson_programs)?.name ?? slot.title ?? "รอบเรียน", date: slot.lesson_date, status: row.status };
    }),
    events: registrations.events,
    packages: packageRows ?? [],
    projects: courseRows.map((row) => toProject(row, figures.error ? null : ((figures.data ?? []) as CourseFigures[]))),
    staff: true,
    today,
  });

  // ---------- points ----------
  const pointRows = pointsAvailable ? ((points.data ?? []) as Row[]) : [];
  const pointsRecent: Member360PointRow[] = pointRows
    .map((row) => ({
      amount: num(pickField(row, ["delta", "points", "amount"])) ?? 0,
      date: str(row.created_at),
      id: String(row.id),
      reason: str(row.note) ?? (str(row.reason) ? (pointReasonLabels[String(row.reason)] ?? String(row.reason)) : null),
    }))
    .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")))
    .slice(0, 5);

  // ---------- audit history ----------
  type AuditRow = {
    action: string;
    actor_user_id: string | null;
    after_data: unknown;
    before_data: unknown;
    created_at: string;
    entity_id: string | null;
    entity_type: string;
    id: string;
  };
  const auditSelect = "id, action, entity_type, entity_id, actor_user_id, before_data, after_data, created_at";
  const relatedIds = [...bookingRows.map((row) => row.id), ...registrationIds, ...payments.map((row) => row.id)].slice(0, 100);
  const auditQueries = [
    supabase.from("audit_logs").select(auditSelect).eq("club_id", clubId).eq("entity_id", memberId).order("created_at", { ascending: false }).limit(30),
    supabase.from("audit_logs").select(auditSelect).eq("club_id", clubId).contains("metadata", { member_id: memberId }).order("created_at", { ascending: false }).limit(30),
    relatedIds.length
      ? supabase.from("audit_logs").select(auditSelect).eq("club_id", clubId).in("entity_id", relatedIds).order("created_at", { ascending: false }).limit(30)
      : null,
    member.user_id
      ? supabase.from("audit_logs").select(auditSelect).eq("club_id", clubId).eq("actor_user_id", member.user_id).order("created_at", { ascending: false }).limit(30)
      : null,
  ];
  const [auditResults, staffNames] = await Promise.all([
    Promise.all(auditQueries.map((query) => query ?? Promise.resolve({ data: [] as AuditRow[], error: null }))),
    supabase.rpc("club_staff_names", { p_club_id: clubId }),
  ]);
  const auditError = auditResults.find((result) => result.error)?.error ?? null;
  if (auditError) failures.push({ error: auditError, label: "ประวัติการแก้ไข" });
  if (staffNames.error) logDbError("admin.member360 staff names", staffNames.error);
  const names = new Map<string, string>(
    ((staffNames.data ?? []) as Array<{ display_name: string | null; user_id: string }>)
      .filter((row) => row.display_name)
      .map((row) => [row.user_id, row.display_name as string]),
  );
  if (member.user_id) names.set(member.user_id, member.full_name);
  const audit: Member360Audit[] = mergeAuditRows(auditResults.map((result) => (result.data ?? []) as AuditRow[]), 30).map((row) => ({
    action: row.action,
    actorName: row.actor_user_id ? (names.get(row.actor_user_id) ?? "ผู้ดูแล") : "ระบบ",
    changes: diffAuditData(row.before_data, row.after_data),
    createdAt: row.created_at,
    entityType: row.entity_type,
    id: row.id,
  }));

  // ---------- notifications ----------
  const notificationRows: Member360Notification[] = ((notifications.data ?? []) as Row[]).map((row) => ({
    channel: str(row.channel) ?? "system",
    createdAt: String(row.created_at),
    id: String(row.id),
    readAt: str(row.read_at),
    sentAt: str(row.sent_at),
    status: str(row.status) ?? "queued",
    subject: str(row.subject) ?? "",
    type: str(row.notification_type) ?? "",
  }));
  const unreadCount = unread.error ? 0 : (unread.count ?? 0);
  if (unread.error) logDbError("admin.member360 unread", unread.error);

  // ---------- what the member sees ----------
  const eventSlips = registrations.events.filter((event) => event.owesSlip).map((event) => ({ amount: event.fee, id: event.id, label: event.name }));
  const otherSlips = payments
    .filter((row) => row.purpose !== "event" && row.status === "pending" && !row.hasSlip)
    .map((row) => ({ amount: row.amount, id: row.id, label: row.label }));
  const preview = buildMemberPreview({
    events: events.upcoming.map((event) => ({ date: event.date, id: event.id, name: event.name, state: eventState(event) })),
    lessons: lessons.upcoming.map((row) => ({ date: row.date, id: row.id, status: row.status, time: row.startTime, title: row.title })),
    membership: summary,
    pendingPayments: [...eventSlips, ...otherSlips],
    unread: unreadCount,
  });

  const directoryRow = directory.error ? null : ((directory.data ?? null) as Member360Directory | null);

  return {
    audit,
    directory: directoryRow,
    events,
    history,
    lessons,
    loadError: collectLoadErrors("admin.member360", failures),
    member,
    membership: {
      available: termsAvailable || Boolean(membershipExpiresAt),
      daysLeft: summary.daysLeft,
      endsOn: summary.endsOn,
      hasPending: Boolean(summary.pending),
      state: summary.state,
      terms: membershipTerms,
    },
    notifications: { rows: notificationRows, unread: unreadCount },
    packages: packageRows,
    payments: { access: paymentAccess, rows: payments },
    points: { available: pointsAvailable, balance: ledgerBalance(pointRows, ["delta", "points", "amount"]), recent: pointsRecent },
    preview,
  };
}
