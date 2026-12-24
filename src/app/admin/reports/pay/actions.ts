"use server";

import { requireStaffClub } from "@/lib/auth/staff";
import { bangkokDate } from "@/lib/lessons/booking";
import { loadCoachCodes } from "@/lib/lessons/coach-code-load";
import { coachPayApproveRoles, coachPayMarkPaidRoles, coachPayRows, coachPayUndoRoles, payMonth } from "@/lib/lessons/coach-pay";
import { loadCoachPay } from "@/lib/lessons/coach-pay-load";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { logDbError } from "@/lib/supabase/errors";

const PAGE = "/admin/reports/pay";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function back(month: string, status: string, coachId?: string): never {
  redirect(`${PAGE}?month=${month}&status=${status}${coachId ? `#pay-${coachId}` : ""}`);
}

function monthOf(formData: FormData) {
  const fallback = bangkokDate().slice(0, 7);
  return payMonth(String(formData.get("month") ?? ""), fallback);
}

const approveAnswers: Record<string, string> = {
  approved: "pay-approved",
  forbidden: "pay-forbidden",
  "month-open": "pay-month-open",
  "no-rate": "pay-no-rate",
  "not-found": "pay-failed",
  paid: "pay-already-paid",
  reapproved: "pay-reapproved",
  unchanged: "pay-unchanged",
};

/**
 * "อนุมัติ": the figures are worked out again here from the database (never taken from the form), so
 * what is approved is exactly what the summary shows at this moment.
 */
export async function approveCoachPay(formData: FormData) {
  const month = monthOf(formData);
  const coachId = String(formData.get("coachId") ?? "");
  if (!coachId) back(month, "pay-failed");
  const staff = await requireStaffClub(coachPayApproveRoles, PAGE);
  const codes = await loadCoachCodes(staff.supabase, staff.clubId);
  const loaded = await loadCoachPay(staff.supabase, staff.clubId, month, codes);
  if (loaded.failed || loaded.outdated) back(month, "pay-failed", coachId);
  const row = coachPayRows(loaded.items, loaded.coaches, loaded.rates, month).find((item) => item.coachId === coachId);
  if (!row || row.classes === 0) back(month, "pay-nothing", coachId);

  const { data, error } = await staff.supabase.rpc("approve_coach_pay", {
    p_amount: row.amount ?? 0,
    p_classes: row.classes,
    p_coach_id: coachId,
    p_hours: row.hours,
    p_month: `${month}-01`,
    p_rate: row.rate,
  });
  if (error) {
    logDbError("approve_coach_pay", error);
    back(month, "pay-failed", coachId);
  }
  back(month, approveAnswers[String(data)] ?? "pay-failed", coachId);
}

const paidAnswers: Record<string, string> = {
  "already-paid": "pay-already-paid",
  "bad-date": "pay-bad-date",
  forbidden: "pay-forbidden",
  "not-approved": "pay-not-approved",
  paid: "pay-paid",
};

/** "บันทึกว่าจ่ายแล้ว": the day it was paid (from the 1st of the month to today) and a short note. */
export async function markCoachPayPaid(formData: FormData) {
  const month = monthOf(formData);
  const coachId = String(formData.get("coachId") ?? "");
  const paidOn = String(formData.get("paidOn") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 200);
  if (!coachId) back(month, "pay-failed");
  if (!DATE.test(paidOn)) back(month, "pay-bad-date", coachId);
  const staff = await requireStaffClub(coachPayMarkPaidRoles, PAGE);
  const { data, error } = await staff.supabase.rpc("mark_coach_pay_paid", { p_coach_id: coachId, p_month: `${month}-01`, p_note: note || null, p_paid_on: paidOn });
  if (error) {
    logDbError("mark_coach_pay_paid", error);
    back(month, "pay-failed", coachId);
  }
  back(month, paidAnswers[String(data)] ?? "pay-failed", coachId);
}

/** A club admin takes back a mistake: the paid mark, or the approval of a month not paid. */
export async function undoCoachPay(formData: FormData) {
  const month = monthOf(formData);
  const coachId = String(formData.get("coachId") ?? "");
  const what = String(formData.get("what") ?? "");
  if (!coachId || (what !== "paid" && what !== "approval")) back(month, "pay-failed");
  const staff = await requireStaffClub(coachPayUndoRoles, PAGE);
  const { data, error } = await staff.supabase.rpc("undo_coach_pay", { p_coach_id: coachId, p_month: `${month}-01`, p_what: what });
  if (error) {
    logDbError("undo_coach_pay", error);
    back(month, "pay-failed", coachId);
  }
  const answer = String(data);
  back(month, answer === "cleared" ? `pay-undone-${what}` : answer === "still-paid" ? "pay-still-paid" : answer === "forbidden" ? "pay-forbidden" : "pay-unchanged", coachId);
}
