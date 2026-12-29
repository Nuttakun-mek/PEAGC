"use server";

import { revalidatePath } from "next/cache";

import { entryPaymentState } from "@/lib/entries/state";
import { isPairable, restoredStatus } from "@/lib/events/pairing";
import { type EventStaff, auditEvent, backToEvent, requireEventStaff } from "@/lib/events/staff";
import { genderFromTitlePrefix } from "@/lib/scoring/tees";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbFailureMessages, failureStatus, logDbError } from "@/lib/supabase/errors";

function getString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

// ---------- check-in desk ----------
// These two answer in place instead of going to a page: the search and the opened row stay as they are.

export type AttendanceAction = "check_in" | "undo_check_in" | "no_show" | "undo_no_show" | "seat" | "cancel";
export type DeskAnswer = { message: string; ok: boolean };

const saveFailed = "ยังไม่ได้บันทึก ลองอีกครั้ง";

/**
 * What somebody who has a seat (again) still has to do; null when it cannot be read. With the server's
 * rights: whoever runs the desk may not read payments, and a person who has paid must not owe again.
 */
async function seatedStatus(registrationId: string, memberPrice: number) {
  const { data, error } = await createAdminClient()
    .from("event_registrations")
    .select("event_entries(review_status), payment_records(status, created_at)")
    .eq("id", registrationId)
    .order("created_at", { ascending: false, referencedTable: "payment_records" })
    .single();
  if (error) {
    logDbError("event_registration.seated_status", error);
    return null;
  }
  const row = data as unknown as { event_entries: { review_status: string } | null; payment_records: { status: string }[] };
  if (row.event_entries && row.event_entries.review_status !== "approved") return "pending_review";
  const payment = entryPaymentState(row.payment_records.map((record) => record.status));
  return payment === "review" ? "payment_review" : restoredStatus({ memberPrice, paymentApproved: payment === "approved" });
}

export async function updateAttendance({ action, eventId, registrationId }: { action: AttendanceAction; eventId: string; registrationId: string }): Promise<DeskAnswer> {
  const staff = await requireEventStaff(eventId);
  const { data: before } = await staff.supabase
    .from("event_registrations")
    .select("id, status, checked_in_at")
    .eq("event_id", eventId)
    .eq("id", registrationId)
    .maybeSingle();
  if (!before) return { message: "ไม่พบรายการสมัครนี้ โหลดหน้าใหม่แล้วลองอีกครั้ง", ok: false };

  let after: Record<string, unknown>;
  let message: string;
  if ((action === "check_in" || action === "no_show") && !isPairable(before.status)) {
    return { message: before.status === "pending_review" ? "ยังไม่ได้ตรวจสิทธิ์ ตรวจใบสมัครก่อนเช็กอิน" : "สถานะนี้เช็กอินไม่ได้ โหลดหน้าใหม่เพื่อดูสถานะล่าสุด", ok: false };
  }
  switch (action) {
    case "check_in":
      // Two people at the desk: the first time stays.
      if (before.checked_in_at) return { message: "เช็กอินไว้แล้ว", ok: true };
      after = { checked_in_at: new Date().toISOString(), checked_in_by: staff.userId };
      message = "เช็กอินแล้ว";
      break;
    case "undo_check_in":
      after = { checked_in_at: null, checked_in_by: null };
      message = "ยกเลิกเช็กอินแล้ว";
      break;
    case "no_show":
      after = { checked_in_at: null, checked_in_by: null, pairing_group_id: null, status: "no_show" };
      message = "บันทึกว่าไม่มาแล้ว";
      break;
    case "undo_no_show":
    case "seat": {
      const fromQueue = action === "seat";
      if (before.status !== (fromQueue ? "waitlist" : "no_show")) return { message: fromQueue ? "คนนี้ไม่ได้อยู่ในคิวสำรองแล้ว" : "คนนี้ไม่ได้อยู่ในสถานะ “ไม่มา” แล้ว", ok: false };
      const status = await seatedStatus(registrationId, Number(staff.event.member_price ?? 0));
      if (!status) return { message: saveFailed, ok: false };
      after = fromQueue ? { promoted_at: new Date().toISOString(), status } : { status };
      message = fromQueue
        ? `ได้ที่นั่งแล้ว ${status === "pending_review" ? "ตรวจสิทธิ์ก่อนเช็กอิน" : "ใส่ก๊วนได้ที่หน้าจัดก๊วน"}`
        : "คืนสถานะแล้ว ถ้าจัดก๊วนไปแล้วต้องใส่ก๊วนใหม่";
      break;
    }
    case "cancel":
      if (before.status === "cancelled" || before.checked_in_at) return { message: "ยกเลิกไม่ได้ เพราะเช็กอินหรือยกเลิกไปแล้ว", ok: false };
      // The database gives the freed seat to the next one in the queue.
      after = { checked_in_at: null, pairing_group_id: null, status: "cancelled" };
      message = "ยกเลิกการสมัครแล้ว ถ้ามีคิวสำรอง คนถัดไปได้ที่นั่งแทน";
      break;
    default:
      return { message: "คำสั่งไม่ถูกต้อง", ok: false };
  }

  const { data, error } = await staff.supabase
    .from("event_registrations")
    .update({ ...after, updated_by: staff.userId })
    .eq("event_id", eventId)
    .eq("id", registrationId)
    .select("id");
  if (error || !data?.length) {
    logDbError("event_registration.attendance", error);
    return { message: dbFailureMessages[failureStatus("", error)] ?? saveFailed, ok: false };
  }
  await auditEvent(staff, `event_registration.${action}`, "event_registrations", registrationId, {
    after,
    before: { checked_in_at: before.checked_in_at, status: before.status },
  });
  revalidatePath("/", "layout");
  return { message, ok: true };
}

/** Puts one person in a division, e.g. somebody who signed up before the event had any. The database picks the tee. */
export async function setDivision({ division, eventId, registrationId }: { division: string; eventId: string; registrationId: string }): Promise<DeskAnswer> {
  const staff = await requireEventStaff(eventId);
  if (!(staff.event.entry_divisions as string[]).includes(division)) return { message: "ไม่มีประเภทนี้แล้ว โหลดหน้าใหม่", ok: false };
  const { data: before } = await staff.supabase.from("event_registrations").select("division").eq("event_id", eventId).eq("id", registrationId).maybeSingle();
  const { data, error } = await staff.supabase
    .from("event_registrations")
    .update({ division, updated_by: staff.userId })
    .eq("event_id", eventId)
    .eq("id", registrationId)
    .select("id");
  if (error || !data?.length) {
    logDbError("event_registration.division", error);
    return { message: dbFailureMessages[failureStatus("", error)] ?? saveFailed, ok: false };
  }
  await auditEvent(staff, "event_registration.division_set", "event_registrations", registrationId, { after: { division }, before });
  revalidatePath("/", "layout");
  return { message: `ย้ายไปประเภท “${division}” แล้ว`, ok: true };
}

// ---------- per-player tees ----------

/** Event course + its active tees, or a redirect when the event has no course yet. */
async function loadCourseTees(staff: EventStaff) {
  if (!staff.event.course_id) backToEvent(staff.event.id, "overview", "tees-no-course", "tees");
  const { data: tees, error } = await staff.supabase.from("golf_course_tees").select("id").eq("course_id", staff.event.course_id).is("archived_at", null);
  if (error) backToEvent(staff.event.id, "overview", failureStatus("tees-failed", error), "tees");
  return { defaultTeeId: (staff.event.course_tee_id as string | null) ?? null, teeIds: new Set((tees ?? []).map((tee) => tee.id as string)) };
}

/** Write tee overrides grouped by tee (null = back to the default tee). */
async function writeTees(staff: EventStaff, changes: Map<string, string | null>) {
  const byTee = new Map<string | null, string[]>();
  for (const [registrationId, teeId] of changes) byTee.set(teeId, [...(byTee.get(teeId) ?? []), registrationId]);
  for (const [teeId, ids] of byTee) {
    const { error } = await staff.supabase
      .from("event_registrations")
      .update({ course_tee_id: teeId, updated_by: staff.userId })
      .eq("event_id", staff.event.id)
      .in("id", ids);
    if (error) {
      logDbError("event_tees.update", error);
      backToEvent(staff.event.id, "overview", (error.message ?? "").includes("PLAYER_TEE_MISMATCH") ? "tee-mismatch" : failureStatus("tees-failed", error), "tees");
    }
  }
}

/** "ตั้งทีรายคน": one select per player (`tee-<registrationId>`, empty = default tee). */
export async function savePlayerTees(formData: FormData) {
  const eventId = getString(formData, "eventId");
  const staff = await requireEventStaff(eventId);
  const [{ defaultTeeId, teeIds }, { data: rows, error }] = await Promise.all([
    loadCourseTees(staff),
    staff.supabase.from("event_registrations").select("id, course_tee_id").eq("event_id", eventId).limit(1000),
  ]);
  if (error) backToEvent(eventId, "overview", failureStatus("tees-failed", error), "tees");

  const changes = new Map<string, string | null>();
  for (const row of (rows ?? []) as { course_tee_id: string | null; id: string }[]) {
    const key = `tee-${row.id}`;
    if (!formData.has(key)) continue;
    const raw = getString(formData, key);
    const teeId = !raw || raw === defaultTeeId ? null : raw;
    if (teeId === row.course_tee_id) continue; // unchanged (may be an archived tee still in use)
    if (teeId && !teeIds.has(teeId)) backToEvent(eventId, "overview", "tee-mismatch", "tees");
    changes.set(row.id, teeId);
  }
  if (!changes.size) backToEvent(eventId, "overview", "tees-unchanged", "tees");

  await writeTees(staff, changes);
  await auditEvent(staff, "event_registration.tees_set", "events", eventId, { after: Object.fromEntries(changes), metadata: { count: changes.size } });
  backToEvent(eventId, "overview", "tees-saved", "tees");
}

/**
 * Bulk tees: `mode=female` puts players whose title is นาง / นางสาว (as a member, else as typed on
 * the sign-up form) on `teeId`; `mode=reset` puts everyone back on the default tee.
 */
export async function bulkPlayerTees(formData: FormData) {
  const eventId = getString(formData, "eventId");
  const mode = getString(formData, "mode");
  const staff = await requireEventStaff(eventId);
  const [{ defaultTeeId, teeIds }, { data: rows, error }] = await Promise.all([
    loadCourseTees(staff),
    staff.supabase.from("event_registrations").select("id, status, course_tee_id, members(title_prefix), event_entries(title_prefix)").eq("event_id", eventId).limit(1000),
  ]);
  if (error) backToEvent(eventId, "overview", failureStatus("tees-failed", error), "tees");
  type Row = { course_tee_id: string | null; event_entries: { title_prefix: string | null } | null; id: string; members: { title_prefix: string | null } | null; status: string };
  const registrations = (rows ?? []) as unknown as Row[];

  const changes = new Map<string, string | null>();
  if (mode === "reset") {
    for (const row of registrations) if (row.course_tee_id) changes.set(row.id, null);
  } else if (mode === "female") {
    const raw = getString(formData, "teeId");
    const teeId = !raw || raw === defaultTeeId ? null : raw;
    if (raw && !teeIds.has(raw)) backToEvent(eventId, "overview", "tee-mismatch", "tees");
    const women = registrations.filter((row) => isPairable(row.status) && genderFromTitlePrefix(row.members?.title_prefix ?? row.event_entries?.title_prefix) === "female");
    if (!women.length) backToEvent(eventId, "overview", "tees-no-female", "tees");
    for (const row of women) if (row.course_tee_id !== teeId) changes.set(row.id, teeId);
  } else {
    backToEvent(eventId, "overview", "tees-failed", "tees");
  }
  if (!changes.size) backToEvent(eventId, "overview", "tees-unchanged", "tees");

  await writeTees(staff, changes);
  await auditEvent(staff, `event_registration.tees_${mode}`, "events", eventId, { after: Object.fromEntries(changes), metadata: { count: changes.size } });
  backToEvent(eventId, "overview", mode === "reset" ? "tees-reset" : "tees-female", "tees");
}
