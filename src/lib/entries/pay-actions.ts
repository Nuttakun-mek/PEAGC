"use server";

import { refresh } from "next/cache";

import { checkEntrySlip, storeEntrySlip } from "./pay";
import type { EntrySlipField } from "./pay-fields";
import { loadEntryPay } from "./pay-load";

export type SendEntrySlipResult = { ok: true } | { field: EntrySlipField | null; message: string; ok: false };

/**
 * The slip form on the entrant's own page. The page may be hours old and anybody can call this, so
 * everything is read and checked again here: the link, whether a slip is wanted now, the file.
 */
export async function sendEntrySlip(token: string, formData: FormData): Promise<SendEntrySlipResult> {
  const entry = await loadEntryPay(token);
  if (!entry) return { field: null, message: "ไม่พบใบสมัคร เปิดลิงก์ใบสมัครใหม่อีกครั้ง", ok: false };
  if (!entry.canSend) {
    refresh();
    return { field: null, message: "ใบสมัครนี้ไม่ต้องส่งสลิปแล้ว ดูสถานะล่าสุดในหน้านี้", ok: false };
  }

  // A refused slip may be sent again (staff may have been wrong); one whose money was given back may not.
  const checked = await checkEntrySlip(formData, entry.event, { currentPaymentId: entry.state === "refused" ? entry.payment?.id : null });
  if (!checked.ok) return checked;
  const stored = await storeEntrySlip(checked.slip, { registrationId: entry.registrationId }, { source: "entry.page" });
  if (!stored.ok) return { field: null, message: stored.message, ok: false };
  refresh();
  return { ok: true };
}
