import "server-only";

import { recordAudit } from "@/lib/audit";
import { logPaymentError } from "@/lib/payments/log";
import { type CheckedSlip, checkPaymentSlip, saveCheckedSlip } from "@/lib/payments/slip-upload";
import { createAdminClient } from "@/lib/supabase/admin";
import { anyCorruptedText } from "@/lib/text-integrity";

import { type EntrySlipField, cleanPayerName, entrySlipErrors, entrySlipTransferredAt, firstEntrySlipError } from "./pay-fields";

/** A slip that passed `checkEntrySlip`, held in memory until the entry it belongs to exists. */
export type EntrySlip = {
  event: { clubId: string; fee: number; id: string };
  payerName: string;
  slip: CheckedSlip;
  transferredAt: string;
};

export type CheckEntrySlipResult = { ok: true; slip: EntrySlip } | { ok: false; field: EntrySlipField; message: string };

const refuse = (field: EntrySlipField, message: string): CheckEntrySlipResult => ({ field, message, ok: false });

type Admin = ReturnType<typeof createAdminClient>;

/** Does this payment belong to an entry of the same event? Then the person has probably entered already. */
async function paidInSameEvent(admin: Admin, paymentId: string, eventId: string) {
  const { data } = await admin.from("payment_records").select("event_registrations(event_id)").eq("id", paymentId).maybeSingle();
  const related = (data as { event_registrations?: { event_id: string } | Array<{ event_id: string }> | null } | null)?.event_registrations;
  return (Array.isArray(related) ? related[0]?.event_id : related?.event_id) === eventId;
}

/**
 * Looks at the slip part of a form (`EntrySlipField` names) and refuses everything that can be
 * refused: a missing or wrong field, a file that is no picture or PDF, too big, or a transfer that
 * already paid for something (same file or same bank reference). It writes nothing, so the entry
 * form calls it before `submit_event_entry`: nobody gets an entry without a usable slip.
 * A QR that cannot be read is never an error.
 */
export async function checkEntrySlip(
  formData: FormData,
  event: { clubId: string; fee: number; id: string },
  { currentPaymentId }: { currentPaymentId?: string | null } = {},
): Promise<CheckEntrySlipResult> {
  const text = (name: EntrySlipField) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  if (!(event.fee > 0)) return refuse("slip", "รายการนี้ไม่มีค่าสมัคร ไม่ต้องแนบสลิป");

  const file = formData.get("slip");
  const hasFile = file instanceof File && file.size > 0;
  const payerName = cleanPayerName(text("payerName"));
  const transferredDate = text("transferredDate").trim();
  const transferredTime = text("transferredTime").trim();
  const wrong = firstEntrySlipError(entrySlipErrors({ hasFile, payerName, transferredDate, transferredTime }, new Date()));
  if (wrong) return refuse(wrong.field, wrong.message);
  if (anyCorruptedText([payerName])) return refuse("payerName", "ชื่อบัญชีมีอักขระที่อ่านไม่ออก พิมพ์ใหม่อีกครั้ง");
  const transferredAt = entrySlipTransferredAt(transferredDate, transferredTime);
  if (!hasFile || !transferredAt) return refuse("transferredDate", "วันเวลาที่โอนไม่ถูกต้อง เลือกใหม่อีกครั้ง");

  try {
    const admin = createAdminClient();
    const checked = await checkPaymentSlip(admin, { clubId: event.clubId, currentPaymentId, file, userId: null });
    // Stricter than for members: the same picture on any other payment that was not refused is a second use.
    const alsoOn = checked.ok ? checked.slip.duplicates.warnings.find((warning) => warning.status !== "rejected")?.payment_id : checked.usedBy;
    if (alsoOn) {
      const message = (await paidInSameEvent(admin, alsoOn, event.id))
        ? "สลิปนี้แนบกับใบสมัครของรายการนี้แล้ว ถ้าเป็นใบสมัครของคุณ ไม่ต้องสมัครซ้ำ เปิดดูใบเดิมด้วยเลขที่ใบสมัครและเบอร์โทร"
        : checked.ok
          ? "สลิปนี้เคยใช้ชำระรายการอื่นแล้ว ใช้สลิปของการโอนครั้งนี้"
          : checked.message;
      return refuse("slip", message);
    }
    if (!checked.ok) return refuse("slip", checked.message);
    return { ok: true, slip: { event: { clubId: event.clubId, fee: event.fee, id: event.id }, payerName, slip: checked.slip, transferredAt } };
  } catch (error) {
    console.error("[payments] entry slip check:", error instanceof Error ? error.message : "unknown");
    return refuse("slip", "ตรวจสลิปไม่สำเร็จตอนนี้ กดส่งอีกครั้ง");
  }
}

const storeFailed = "บันทึกสลิปไม่สำเร็จ แนบสลิปอีกครั้งได้ในหน้าใบสมัคร";

type RegistrationRow = {
  created_at: string;
  event_id: string;
  events: { name: string } | Array<{ name: string }> | null;
  id: string;
  member_id: string | null;
  payment_records: Array<{ created_at: string; id: string; status: string }> | null;
  status: string;
};

/**
 * Stores a checked slip for an entry: the picture, and a payment that waits for the treasurer.
 * The money and the eligibility check are two separate things, so the entry itself only moves
 * from "waiting for payment" to "slip being checked"; one that waits for its check, or in the
 * queue, stays where it is. Never throws: the entry already exists when this runs.
 */
export async function storeEntrySlip(slip: EntrySlip, entry: { registrationId: string }, { source = "entry.form" }: { source?: string } = {}): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("event_registrations")
      .select("id, status, event_id, member_id, created_at, events(name), payment_records(id, status, created_at)")
      .eq("id", entry.registrationId)
      .eq("event_id", slip.event.id)
      .eq("club_id", slip.event.clubId)
      .maybeSingle();
    if (error) logPaymentError("entry slip registration", error);
    const registration = data as RegistrationRow | null;
    if (!registration) return { message: storeFailed, ok: false };

    const payments = [...(registration.payment_records ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (payments.some((payment) => payment.status === "approved")) return { message: "ชมรมได้รับเงินของใบสมัครนี้แล้ว ไม่ต้องส่งสลิปอีก", ok: false };
    const event = Array.isArray(registration.events) ? registration.events[0] : registration.events;

    const saved = await saveCheckedSlip(admin, slip.slip, {
      amount: slip.event.fee,
      clubId: slip.event.clubId,
      description: `ค่าสมัครกิจกรรม ${event?.name ?? ""}`.trim(),
      eventRegistrationId: registration.id,
      // A refused slip is replaced on the same payment: staff see one row per entry.
      existingPaymentId: payments[0] && payments[0].status !== "refunded" ? payments[0].id : null,
      memberId: registration.member_id,
      notBefore: null,
      payerName: slip.payerName,
      purpose: "event",
      transferredAt: slip.transferredAt,
      userId: null,
    });
    if (!saved.ok) return { message: saved.error === "duplicate-slip" ? saved.message : storeFailed, ok: false };

    const next = saved.status === "approved" ? "paid" : "payment_review";
    const { data: moved, error: moveError } = await admin
      .from("event_registrations")
      .update({ status: next })
      .eq("id", registration.id)
      .eq("status", "pending_payment")
      .select("id");
    // The slip is stored either way, and staff see it; the entry only keeps its older label.
    if (moveError) logPaymentError("entry slip status", moveError);

    await recordAudit(admin, {
      action: "payment.proof_uploaded",
      actorUserId: null,
      after: { payment_id: saved.paymentId, registration_status: moved?.length ? next : registration.status, status: saved.status },
      clubId: slip.event.clubId,
      entityId: registration.id,
      entityType: "event_registrations",
      metadata: { event_id: registration.event_id, source, warnings: saved.warnings },
    });
    return { ok: true };
  } catch (error) {
    console.error("[payments] entry slip store:", error instanceof Error ? error.message : "unknown");
    return { message: storeFailed, ok: false };
  }
}
