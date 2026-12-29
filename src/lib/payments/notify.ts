import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { formatBaht } from "@/lib/display";

/**
 * One in-app notification (member_notifications, channel 'system', type 'payment_update') when a
 * payment is approved, rejected or refunded (in-app only).
 * Use the service-role client: finance officers have no insert policy on notifications.
 * Never throws; a failed notification must not undo the decision.
 */
export async function notifyPaymentDecision(
  admin: SupabaseClient,
  {
    actorUserId,
    amount,
    canSendAgain = true,
    clubId,
    formEntryId,
    itemTitle,
    memberId,
    paymentId,
    purpose,
    reason,
    receiptNo,
    status,
  }: {
    actorUserId: string | null;
    amount: number;
    /** After a refusal: false when a new slip makes no sense (the entry was cancelled). */
    canSendAgain?: boolean;
    clubId: string;
    /** An entry made on the entry form (its registration id): it has a page of its own, with the slip form on it. */
    formEntryId?: string | null;
    itemTitle: string;
    memberId: string | null;
    paymentId: string;
    purpose: string;
    /** Why the slip was refused, in words for the payer. */
    reason?: string | null;
    receiptNo?: string | null;
    status: "approved" | "rejected" | "refunded";
  },
) {
  if (!memberId) return;
  const money = formatBaht(amount);
  const content = {
    approved: {
      body: `${itemTitle} ยอด ${money} ได้รับเงินแล้ว${receiptNo ? ` ใบเสร็จเลขที่ ${receiptNo}` : ""}`,
      subject: "ชำระเงินเรียบร้อย",
    },
    refunded: { body: `${itemTitle} ยอด ${money} คืนเงินแล้ว`, subject: "คืนเงินแล้ว" },
    rejected: {
      body: `${itemTitle} สลิปไม่ผ่านการตรวจ${reason?.trim() ? `: ${reason.trim()}` : ""} ${canSendAgain ? `ส่งสลิปใหม่ใน${formEntryId ? "หน้าการแข่งขันนี้" : "หน้าสมาชิก"} หรือติดต่อเหรัญญิก` : "ติดต่อเหรัญญิกถ้ามีข้อสงสัย"}`,
      subject: "สลิปไม่ผ่านการตรวจ",
    },
  }[status];

  try {
    const { error } = await admin.from("member_notifications").insert({
      body: content.body,
      channel: "system",
      club_id: clubId,
      created_by: actorUserId,
      member_id: memberId,
      metadata: {
        link: formEntryId ? `/member/events/${formEntryId}#payment` : status === "approved" ? `/receipts/${paymentId}` : "/member#todo",
        payment_id: paymentId,
        purpose,
        receipt_no: receiptNo ?? null,
        trigger: `payment.${status}`,
      },
      notification_type: "payment_update",
      status: "queued",
      subject: content.subject,
    });
    if (error) console.error("[payments] notification:", error.code ?? "-", error.message ?? "");
  } catch (error) {
    console.error("[payments] notification:", error instanceof Error ? error.message : String(error));
  }
}
