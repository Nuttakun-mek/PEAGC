"use server";

import { revalidatePath } from "next/cache";

import type { DeskAnswer } from "@/app/admin/events/[eventId]/actions";
import { getSessionRoleKeys } from "@/lib/auth/admin-area";
import { type EntryFieldErrors, type EntryValues, entryFieldErrors, fieldFromDbDetail, readEntryValues } from "@/lib/entries/input";
import { type AssociationResult, type ReviewStatus, entryMessages } from "@/lib/entries/labels";
import { type EventStaff, backToEvent, requireEventStaff } from "@/lib/events/staff";
import { mayTick } from "@/lib/events/workflow-entries";
import { financeRoles } from "@/lib/payments/decision";
import { decideEntryPayment } from "@/lib/payments/entry-decision";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbFailureMessages, failureStatus, logDbError } from "@/lib/supabase/errors";
import { anyCorruptedText } from "@/lib/text-integrity";

// The database functions used here check the role again, lock the event and write the audit line
// themselves. Everything answers in place: the list, the search and the opened entry stay.

const failed = "ยังไม่ได้บันทึก ลองอีกครั้ง";

const refusals: Record<string, string> = {
  already: "มีคนตัดสินใบสมัครนี้ไปแล้ว ดูสถานะล่าสุดในรายการ",
  duplicate: "เปิดตรวจใหม่ไม่ได้ เพราะคนนี้มีใบสมัครอื่นในกิจกรรมนี้แล้ว",
  "needs-reason": "เขียนเหตุผลถึงผู้สมัครก่อน",
  "not-allowed": "บัญชีนี้ตัดสินใบสมัครนี้ไม่ได้",
};

/** Codes and messages only: the details of a database error may hold what was typed. */
function dbFailure(context: string, error: { code?: string; message?: string }) {
  logDbError(context, { code: error.code, message: error.message });
  return dbFailureMessages[failureStatus("", error)] ?? failed;
}

/** Shows the list as it is now, also after a refusal: somebody else may have been faster. */
function answer(message: string, ok: boolean): DeskAnswer {
  revalidatePath("/", "layout");
  return { message, ok };
}

type Decision = "approve" | "return" | "reject" | "reopen";

async function decide(staff: EventStaff, registrationId: string, decision: Decision, reason?: string) {
  const { data, error } = await staff.supabase.rpc("review_event_entry", { p_decision: decision, p_reason: reason ?? null, p_registration: registrationId });
  if (error) return dbFailure("event_entry.review", error);
  return data === decision ? null : (refusals[data as string] ?? failed);
}

/** Approves the person, the money, or both in one press. When the money is refused, nothing is approved. */
export async function approveEntry({ eventId, money, person, registrationId }: { eventId: string; money: boolean; person: boolean; registrationId: string }): Promise<DeskAnswer> {
  const staff = await requireEventStaff(eventId, "entries");
  if (money) {
    const roles = await getSessionRoleKeys(staff.clubId);
    if (!roles.some((role) => financeRoles.includes(role))) return { message: "บัญชีนี้อนุมัติยอดเงินไม่ได้ ให้ผู้ดูแลชมรมหรือเหรัญญิกทำให้", ok: false };
    const paid = await decideEntryPayment(staff, { decision: "approve", registrationId });
    if (!paid.ok) return answer(`ยังไม่ได้อนุมัติ ${paid.message}`, false);
  }
  const problem = person ? await decide(staff, registrationId, "approve") : null;
  if (problem) return answer(money ? `อนุมัติยอดเงินแล้ว แต่ยังไม่ได้อนุมัติสิทธิ์ ${problem}` : problem, false);
  return answer(money && person ? "อนุมัติสิทธิ์และยอดเงินแล้ว" : money ? "อนุมัติยอดเงินแล้ว" : "อนุมัติสิทธิ์แล้ว", true);
}

const decisionDone = {
  reject: "ไม่รับสมัครแล้ว ผู้สมัครเห็นเหตุผลเมื่อเปิดดูใบสมัคร",
  reopen: "เปิดตรวจใหม่แล้ว",
  return: "ส่งกลับแล้ว ผู้สมัครเห็นเหตุผลและแก้ไขได้เมื่อเปิดดูใบสมัคร",
};

export async function decideEntry({
  decision,
  eventId,
  reason = "",
  registrationId,
}: {
  decision: Exclude<Decision, "approve">;
  eventId: string;
  reason?: string;
  registrationId: string;
}): Promise<DeskAnswer> {
  const staff = await requireEventStaff(eventId, "entries");
  if (anyCorruptedText([reason])) return { message: entryMessages["text-corrupted"], ok: false };
  const problem = await decide(staff, registrationId, decision, reason.trim().slice(0, 500));
  return problem ? answer(problem, false) : answer(decisionDone[decision], true);
}

/** Approves many at once. Compared with the association again first: the entry or the list may have changed since the page was opened. */
export async function approveEntries({ eventId, registrationIds }: { eventId: string; registrationIds: string[] }): Promise<DeskAnswer> {
  const staff = await requireEventStaff(eventId, "entries");
  const [checks, entries] = await Promise.all([
    staff.supabase.rpc("event_entry_checks", { p_event: eventId }),
    staff.supabase.from("event_entries").select("registration_id, review_status, event_registrations!inner(status)").eq("event_id", eventId).eq("review_status", "waiting").limit(1000),
  ]);
  const error = checks.error ?? entries.error;
  if (error) return { message: dbFailure("event_entries.approve", error), ok: false };

  const association = new Map((checks.data as { association: AssociationResult; registration_id: string }[]).map((row) => [row.registration_id, row.association]));
  const chosen = new Set(registrationIds);
  const ids = (entries.data as unknown as { event_registrations: { status: string }; registration_id: string; review_status: ReviewStatus }[])
    .filter((row) => chosen.has(row.registration_id) && mayTick({ association: association.get(row.registration_id) ?? null, review: row.review_status, status: row.event_registrations.status }))
    .map((row) => row.registration_id)
    .slice(0, 500);
  if (!ids.length) return answer("ยังไม่ได้อนุมัติ รายการที่เลือกเปลี่ยนไปแล้ว เปิดดูทีละใบ", false);

  const approved = await staff.supabase.rpc("approve_event_entries", { p_registrations: ids });
  if (approved.error) return { message: dbFailure("event_entries.approve", approved.error), ok: false };
  const left = chosen.size - Number(approved.data);
  return answer(`อนุมัติสิทธิ์แล้ว ${approved.data} ใบ${left ? ` อีก ${left} ใบเปลี่ยนไปแล้ว เปิดดูทีละใบ` : ""}`, true);
}

export async function linkEntry({ eventId, memberId, registrationId }: { eventId: string; memberId: string; registrationId: string }): Promise<DeskAnswer> {
  const staff = await requireEventStaff(eventId, "entries");
  const { data, error } = await staff.supabase.rpc("link_event_entry", { p_member: memberId, p_registration: registrationId });
  if (error) return { message: dbFailure("event_entry.link", error), ok: false };
  if (data === "linked") return answer("เชื่อมกับสมาชิกแล้ว", true);
  return answer(
    data === "already" ? "เชื่อมไม่ได้ ใบสมัครนี้เชื่อมไว้แล้ว หรือสมาชิกคนนี้มีชื่อในกิจกรรมนี้อยู่แล้ว" : data === "not-found" ? "เชื่อมได้เฉพาะสมาชิกที่อนุมัติแล้ว" : refusals["not-allowed"],
    false,
  );
}

// ---------- typing an entry ----------

export type EntryFormAnswer = { message: string; ok: true; registrationId: string } | { errors?: EntryFieldErrors; message: string; ok: false };

function refusedByDb(error: { code?: string; details?: string | null; message?: string }): EntryFormAnswer {
  if (error.message === "ALREADY_REGISTERED") {
    return { errors: { employee_code: "รหัสพนักงานนี้มีใบสมัครแล้ว" }, message: "คนนี้มีใบสมัครในกิจกรรมนี้แล้ว ค้นหาด้วยรหัสพนักงานในรายการ", ok: false };
  }
  if (error.message === "EVENT_CLOSED" || error.message === "EVENT_NOT_FOUND") return { message: "เพิ่มไม่ได้ วันแข่งผ่านไปแล้ว หรือกิจกรรมนี้จบหรือถูกยกเลิกแล้ว", ok: false };
  const field = error.message === "INVALID" ? fieldFromDbDetail(error.details) : null;
  if (field) return { errors: { [field]: entryFieldErrors[field] }, message: entryFieldErrors[field], ok: false };
  return { message: dbFailure("event_entry.save", error), ok: false };
}

const corrupted = (values: EntryValues) => (anyCorruptedText(Object.values(values)) ? ({ message: entryMessages["text-corrupted"], ok: false } as const) : null);

/** What the person has to know, and do, now that staff typed their entry. */
const addedNext: Record<string, string> = {
  pending_payment: "บอกเลขนี้ให้ผู้สมัคร ใช้คู่กับเบอร์โทรเปิดใบสมัครเพื่อชำระเงินและแนบสลิป",
  registered: "พร้อมจัดก๊วน",
  waitlist: "ที่นั่งเต็ม จึงอยู่ในคิวสำรอง",
};

/** Somebody who signed up by phone or on paper. Approved at once, also after the sign-up has closed. */
export async function addEntry(eventId: string, formData: FormData): Promise<EntryFormAnswer> {
  const staff = await requireEventStaff(eventId, "entries");
  const values = readEntryValues(formData);
  const garbled = corrupted(values);
  if (garbled) return garbled;
  // Only the server may call this function; the guard above has checked who is asking. Its answer
  // also holds the key to the entrant's page, which stays here.
  const { data, error } = await createAdminClient().rpc("submit_event_entry", { p_entry: values, p_event: staff.event.id, p_staff: staff.userId, p_user: null });
  if (error) return refusedByDb(error);
  const { ref, registration_id: registrationId, status } = data as { ref: string; registration_id: string; status: string };
  revalidatePath("/", "layout");
  return { message: [`เพิ่ม ${values.first_name} ${values.last_name} แล้ว เลขที่ใบสมัคร ${ref}`, addedNext[status]].filter(Boolean).join(" "), ok: true, registrationId };
}

/** Corrects an entry. Code and names of an entry that belongs to a member stay as they are (the database sees to it). */
export async function editEntry(eventId: string, registrationId: string, formData: FormData): Promise<EntryFormAnswer> {
  const staff = await requireEventStaff(eventId, "entries");
  const values = readEntryValues(formData);
  const garbled = corrupted(values);
  if (garbled) return garbled;
  const { data, error } = await staff.supabase.rpc("update_event_entry", { p_entry: values, p_registration: registrationId });
  if (error) return refusedByDb(error);
  if (data !== "saved") return { message: refusals["not-allowed"], ok: false };
  revalidatePath("/", "layout");
  return { message: "บันทึกข้อมูลที่แก้แล้ว", ok: true, registrationId };
}

// ---------- personal data ----------

/** After the event: names, codes and phone numbers of the entrants who are not members. The event's name was typed to get here. */
export async function eraseEntries(formData: FormData) {
  const eventId = String(formData.get("eventId") ?? "");
  const staff = await requireEventStaff(eventId, "entries", ["platform_owner", "club_admin"]);
  if (String(formData.get("confirmName") ?? "").trim() !== staff.event.name.trim()) backToEvent(eventId, "entries", "erase-name-mismatch", "erase");
  const { data, error } = await staff.supabase.rpc("erase_event_entries", { p_event: eventId });
  if (error) {
    logDbError("event_entries.erase", error);
    backToEvent(eventId, "entries", failureStatus("erase-failed", error), "erase");
  }
  backToEvent(eventId, "entries", Number(data) > 0 ? "entries-removed" : "nothing-to-erase", "erase");
}
