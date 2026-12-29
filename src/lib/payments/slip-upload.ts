import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { recordAudit } from "@/lib/audit";
import { type ReceivedUpload, receiveUpload } from "@/lib/files/direct-receive";
import type { UploadSource } from "@/lib/files/direct-upload";
import { discardStoredFile } from "@/lib/files/store";
import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError } from "@/lib/supabase/errors";

import { type DecidableEntry, decisionEntryColumns } from "./decision";
import { type DuplicateCandidate, type DuplicateCheck, checkFileDuplicates, duplicateWarningText, transactionRefHolder } from "./duplicates";
import { paymentItemTitle } from "./labels";
import { logPaymentError } from "./log";
import { notifyPaymentDecision } from "./notify";
import { type PaymentSettings, loadPaymentSettings } from "./settings";
import { type SlipQrRead, readSlipQr } from "./slip-qr-reader";
import { checkSlipWithSlipOk, getSlipOkConfig, slipOkRejectionReason } from "./slipok";
import { type PaymentVerification, type SlipQrCheck, readVerification } from "./verification";
import { evaluateSlip } from "./verify";

export const PAYMENT_PROOF_BUCKET = "payment-proofs";
/** `files.category` of every payment slip (older event slips used "event_payment_proof"). */
export const PAYMENT_PROOF_CATEGORY = "payment_proof";
export const paymentProofCategories = [PAYMENT_PROOF_CATEGORY, "event_payment_proof"];

export type SlipPurpose = "event" | "lesson_package" | "membership_fee" | "other";

/** What the slip pays for and who pays; everything about a payment except the slip itself. */
export type SlipPaymentInput = {
  amount: number;
  clubId: string;
  description?: string | null;
  eventRegistrationId?: string | null;
  /** Re-upload for this payment row (e.g. after a rejection) instead of inserting a new one. */
  existingPaymentId?: string | null;
  /** Null for an entrant who is not a member (or not linked to one yet). */
  memberId: string | null;
  /** The slip may not be older than this (when the registration/order was created). */
  notBefore?: string | null;
  /** Name on the account that paid, typed next to the slip. Leave out on forms that do not ask for it. */
  payerName?: string | null;
  purpose: SlipPurpose;
  referenceId?: string | null;
  /** Transfer time typed by the payer; the time an automatic check returns wins when available. */
  transferredAt?: string | null;
  /** Null when nobody is signed in. */
  userId: string | null;
};

export type StorePaymentSlipInput = SlipPaymentInput & {
  /** The slip sent in the form, or a direct upload ticket (`readUploadSource`) for big files. */
  file: UploadSource;
};

export type StorePaymentSlipError = "invalid-file" | "too-large" | "duplicate-slip" | "upload-failed" | "db-failed";

export type StorePaymentSlipFailure = { error: StorePaymentSlipError; message: string; ok: false };

export type StorePaymentSlipResult =
  | { ok: true; paymentId: string; status: "review" | "approved"; warnings: string[] }
  | StorePaymentSlipFailure;

const errorMessages: Record<StorePaymentSlipError, string> = {
  "db-failed": "บันทึกสลิปไม่สำเร็จ ลองอีกครั้ง",
  "duplicate-slip": "สลิปนี้เคยใช้ชำระรายการอื่นแล้ว ใช้สลิปของการโอนครั้งนี้",
  "invalid-file": "ไฟล์ต้องเป็นรูป JPG, PNG, WebP หรือ PDF",
  "too-large": "ไฟล์ใหญ่เกิน 10 MB",
  "upload-failed": "อัปโหลดไม่สำเร็จ ลองอีกครั้ง",
};

function fail(error: StorePaymentSlipError, message = errorMessages[error]): StorePaymentSlipFailure {
  return { error, message, ok: false };
}

// ---------- 1. look at the slip (writes nothing) ----------

/** A slip that may be stored: the file, the QR found on it, and other payments with the same file. */
export type CheckedSlip = { duplicates: DuplicateCheck; qr: SlipQrCheck; upload: ReceivedUpload };

export type CheckPaymentSlipResult =
  | { ok: true; slip: CheckedSlip }
  /** `usedBy`: the payment that already has this slip, when that is the reason. */
  | (StorePaymentSlipFailure & { usedBy?: string });

function toQrCheck(read: SlipQrRead): SlipQrCheck {
  const checkedAt = new Date().toISOString();
  if (read.kind === "slip") {
    return { bank_code: read.bankCode, bank_name: read.bankName, checked_at: checkedAt, payload: read.payload, reference: read.reference, state: "read" };
  }
  return { checked_at: checkedAt, state: read.kind === "skipped" ? read.reason : read.kind };
}

/** The payment that already uses this bank reference, or null. */
async function findReferenceHolder(admin: SupabaseClient, clubId: string, reference: string, currentPaymentId?: string | null) {
  const { data, error } = await admin.from("payment_records").select("id, status").eq("club_id", clubId).eq("slip_transaction_ref", reference).limit(20);
  if (error) logPaymentError("same reference", error);
  return transactionRefHolder((data ?? []) as DuplicateCandidate[], currentPaymentId);
}

/**
 * Checks a slip without storing anything: the real file type and size, the QR on it, and whether
 * the same file or the same bank transaction already paid for something else. A form that has more
 * to save (an entry) calls this first, so a slip that cannot be used stops it before anything is
 * written. Not being able to read the QR is never an error.
 * On failure a file already uploaded straight to storage is deleted; after success the caller
 * passes the slip to `saveCheckedSlip` or calls `slip.upload.discard()`.
 */
export async function checkPaymentSlip(
  admin: SupabaseClient,
  { clubId, currentPaymentId, file: source, userId }: { clubId: string; currentPaymentId?: string | null; file: UploadSource; userId: string | null },
): Promise<CheckPaymentSlipResult> {
  const upload = await receiveUpload(admin, source, { target: "slip", userId });
  if (!upload.ok) {
    const error = upload.problem === "too-large" ? "too-large" : upload.problem === "upload-missing" ? "upload-failed" : "invalid-file";
    return fail(error, upload.message);
  }

  // Layer 1: the same file (sha256) on another payment of this club.
  const { data: sameFile, error: sameFileError } = await admin
    .from("payment_records")
    .select("id, status, created_at")
    .eq("club_id", clubId)
    .eq("slip_sha256", upload.file.sha256)
    .limit(20);
  if (sameFileError) logPaymentError("same file", sameFileError);
  const duplicates = checkFileDuplicates((sameFile ?? []) as DuplicateCandidate[], currentPaymentId);
  if (duplicates.blocked) {
    await upload.discard();
    const usedBy = duplicates.warnings.find((warning) => warning.status === "approved")?.payment_id;
    return { ...fail("duplicate-slip", "สลิปนี้ใช้ชำระรายการอื่นที่อนุมัติแล้ว ใช้สลิปของการโอนครั้งนี้"), usedBy };
  }

  // Layer 2: the same bank transaction, even in another picture of the same slip.
  const qr = toQrCheck(await readSlipQr(upload.file));
  const holder = qr.reference ? await findReferenceHolder(admin, clubId, qr.reference, currentPaymentId) : null;
  if (holder) {
    await upload.discard();
    return { ...fail("duplicate-slip"), usedBy: holder.id };
  }

  return { ok: true, slip: { duplicates, qr, upload } };
}

// ---------- 2. store it ----------

type ExistingPayment = { id: string; slip_file_id: string | null; status: string; verification: unknown };

async function runAutomaticCheck({
  file,
  input,
  settings,
}: {
  file: { bytes: Uint8Array; ext: string; kind: string; mime: string };
  input: SlipPaymentInput;
  settings: PaymentSettings | null;
}): Promise<PaymentVerification["auto"]> {
  const config = getSlipOkConfig();
  if (!config || settings?.autoVerify === false || !(input.amount > 0)) return undefined;

  const checkedAt = new Date().toISOString();
  if (file.kind === "pdf") {
    return { checked_at: checkedAt, provider: "slipok", reasons: ["สลิปเป็นไฟล์ PDF ตรวจอัตโนมัติไม่ได้"], state: "skipped" };
  }

  const result = await checkSlipWithSlipOk(new Blob([file.bytes as BlobPart], { type: file.mime }), config, { fileName: `slip.${file.ext}` });
  if (result.kind === "unavailable") {
    console.warn("[payments] SlipOK unavailable:", result.code ?? "-", result.message);
    return { checked_at: checkedAt, code: result.code, message: result.message, provider: "slipok", reasons: [], state: "unavailable" };
  }

  const slip = result.slip;
  const evaluation = slip
    ? evaluateSlip({ expectedAmount: input.amount, notBefore: input.notBefore, settings, slip })
    : null;
  const reasons =
    result.kind === "rejected"
      ? [slipOkRejectionReason(result.code, result.message), ...(evaluation?.reasons ?? [])]
      : (evaluation?.reasons ?? []);

  return {
    amount: slip?.amount ?? null,
    checked_at: checkedAt,
    code: result.kind === "rejected" ? result.code : null,
    message: result.kind === "rejected" ? result.message : null,
    provider: "slipok",
    reasons: [...new Set(reasons)],
    receiver: slip ? { account: slip.receiver.account ?? slip.receiver.proxy, bank: slip.receiver.bank, name: slip.receiver.displayName ?? slip.receiver.name } : undefined,
    sender: slip ? { bank: slip.sender.bank, name: slip.sender.displayName ?? slip.sender.name } : undefined,
    state: result.kind === "ok" && evaluation?.passed ? "passed" : "failed",
    trans_ref: slip?.transRef ?? null,
    transferred_at: slip?.transferredAt ?? null,
  };
}

/** The entry a slip is for: the event's name for the notice, and whether it was made on the entry form. */
async function loadEntry(admin: SupabaseClient, registrationId: string | null | undefined) {
  if (!registrationId) return null;
  const { data } = await admin.from("event_registrations").select(decisionEntryColumns).eq("id", registrationId).maybeSingle();
  return data as unknown as DecidableEntry | null;
}

/**
 * Stores a slip that `checkPaymentSlip` let through:
 *  1. uploads it to the private `payment-proofs` bucket at `{purpose}/{yyyy}/{mm}/{uuid}.{ext}`
 *     and records it in `files`;
 *  2. runs the automatic slip check when SlipOK is configured (never blocks on errors);
 *  3. inserts or updates the `payment_records` row with status 'review', and when every check
 *     passes approves it in a second update (so "after update of status" triggers fire),
 *     writes audit_logs and notifies the member.
 * The bank reference on the row (from the automatic check, else from the slip's QR) is unique per
 * club, so of two people sending the same transfer at the same moment only one gets through.
 */
export async function saveCheckedSlip(admin: SupabaseClient, { duplicates, qr, upload }: CheckedSlip, input: SlipPaymentInput): Promise<StorePaymentSlipResult> {
  const file = upload.file;
  // A direct upload that is not used below is deleted, so no object is left without a `files` row.
  const refuse = async (error: StorePaymentSlipError, message?: string) => {
    await upload.discard();
    return fail(error, message);
  };

  let existing: ExistingPayment | null = null;
  if (input.existingPaymentId) {
    const { data, error } = await admin
      .from("payment_records")
      .select("id, status, slip_file_id, verification")
      .eq("id", input.existingPaymentId)
      .eq("club_id", input.clubId)
      .maybeSingle();
    if (error && classifyDbError(error) === "schema-outdated") {
      const legacy = await admin
        .from("payment_records")
        .select("id, status, slip_file_id")
        .eq("id", input.existingPaymentId)
        .eq("club_id", input.clubId)
        .maybeSingle();
      existing = legacy.data ? { ...(legacy.data as Omit<ExistingPayment, "verification">), verification: {} } : null;
    } else {
      existing = (data as ExistingPayment | null) ?? null;
    }
    if (!existing) return refuse("db-failed");
    if (existing.status === "approved" || existing.status === "refunded") {
      return refuse("db-failed", "รายการนี้ชำระเรียบร้อยแล้ว");
    }
  }

  const storedResult = await upload.store({
    category: PAYMENT_PROOF_CATEGORY,
    clubId: input.clubId,
    pathCategory: input.purpose,
    userId: input.userId,
  });
  if (!storedResult.ok) return fail(storedResult.error);
  const stored = storedResult.stored;

  const settings = await loadPaymentSettings(admin, input.clubId);
  let auto: PaymentVerification["auto"];
  try {
    auto = await runAutomaticCheck({ file, input, settings });
  } catch (error) {
    // Defensive: the slip is already stored; a bug in the check must not lose it.
    console.error("[payments] automatic check:", error instanceof Error ? error.message : String(error));
    auto = { checked_at: new Date().toISOString(), provider: "slipok", reasons: [], state: "unavailable" };
  }

  // The reference the automatic check returned, when it is not the one already looked up.
  if (auto?.trans_ref && auto.trans_ref !== qr.reference && (await findReferenceHolder(admin, input.clubId, auto.trans_ref, existing?.id))) {
    await discardStoredFile(admin, PAYMENT_PROOF_BUCKET, stored);
    return fail("duplicate-slip");
  }

  const now = new Date().toISOString();
  const previous = readVerification(existing?.verification);
  const verification: PaymentVerification = {
    auto,
    duplicates: duplicates.warnings,
    expected_amount: input.amount,
    file: { height: file.dimensions?.height ?? null, mime: file.mime, sha256: file.sha256, size: file.size, width: file.dimensions?.width ?? null },
    history: [
      ...(previous.history ?? []),
      ...(existing?.slip_file_id ? [{ file_id: existing.slip_file_id, reason: previous.rejection?.reason, replaced_at: now }] : []),
    ],
    qr,
    version: 1,
  };

  const legacyPayload = {
    amount: input.amount,
    club_id: input.clubId,
    event_registration_id: input.eventRegistrationId ?? null,
    slip_file_id: stored.fileId,
    status: "review",
    transferred_at: auto?.transferred_at ?? input.transferredAt ?? now,
    updated_by: input.userId,
  };
  const payload = {
    ...legacyPayload,
    description: input.description ?? null,
    member_id: input.memberId,
    purpose: input.purpose,
    reference_id: input.referenceId ?? null,
    slip_sha256: file.sha256,
    slip_transaction_ref: auto?.trans_ref ?? qr.reference ?? null,
    verification,
    // Only forms that ask for it: member payments keep working on a database without the column.
    ...(input.payerName === undefined ? {} : { payer_name: input.payerName }),
  };

  // The status condition: somebody may have approved this very payment since it was read above.
  const write = (values: Record<string, unknown>) =>
    existing
      ? admin.from("payment_records").update(values).eq("id", existing.id).eq("club_id", input.clubId).in("status", ["pending", "review", "rejected"]).select("id").single()
      : admin.from("payment_records").insert({ ...values, created_by: input.userId }).select("id").single();

  let saved = await write(payload);
  // Databases without the phase 2 columns still take an event slip the old way.
  if (saved.error && classifyDbError(saved.error) === "schema-outdated" && input.purpose === "event") {
    logPaymentError("slip (legacy retry)", saved.error);
    saved = await write(legacyPayload);
  }
  if (saved.error || !saved.data) {
    logPaymentError("slip", saved.error);
    await discardStoredFile(admin, PAYMENT_PROOF_BUCKET, stored);
    return fail(classifyDbError(saved.error) === "duplicate" ? "duplicate-slip" : "db-failed");
  }
  const paymentId = saved.data.id as string;
  const warnings = duplicates.warnings.map(duplicateWarningText);

  if (auto?.state !== "passed" || duplicates.warnings.length) {
    return { ok: true, paymentId, status: "review", warnings };
  }

  // Every check passed: approve in a second statement so status triggers (receipt number, lesson
  // credits, membership terms) see the change from 'review' to 'approved'.
  const approved = await admin
    .from("payment_records")
    .update({ reviewed_at: new Date().toISOString(), status: "approved", verification: { ...verification, verified_by: "slipok" } })
    .eq("id", paymentId)
    .eq("status", "review")
    .select("id")
    .maybeSingle();
  if (approved.error || !approved.data) {
    logPaymentError("auto approve", approved.error);
    return { ok: true, paymentId, status: "review", warnings };
  }

  await recordAudit(admin, {
    action: "payment.auto_approved",
    actorUserId: null,
    after: { status: "approved", trans_ref: auto.trans_ref, verified_by: "slipok" },
    before: { status: "review" },
    clubId: input.clubId,
    entityId: paymentId,
    entityType: "payment_records",
    metadata: { amount: input.amount, purpose: input.purpose, source: "slipok", uploaded_by: input.userId },
  });
  // receipt_no is assigned by a trigger (payments migration); older databases have none.
  const [{ data: receipt }, entry] = await Promise.all([admin.from("payment_records").select("receipt_no").eq("id", paymentId).maybeSingle(), loadEntry(admin, input.eventRegistrationId)]);
  await notifyPaymentDecision(admin, {
    actorUserId: null,
    amount: input.amount,
    clubId: input.clubId,
    formEntryId: entry?.event_entries ? entry.id : null,
    itemTitle: paymentItemTitle(input.purpose, { description: input.description, eventName: entry?.events?.name }),
    memberId: input.memberId,
    paymentId,
    purpose: input.purpose,
    receiptNo: (receipt as { receipt_no?: string | null } | null)?.receipt_no ?? null,
    status: "approved",
  });

  return { ok: true, paymentId, status: "approved", warnings };
}

/**
 * A member's transfer slip for any payment purpose: checks it (`checkPaymentSlip`) and stores it
 * (`saveCheckedSlip`) in one go. A file already used for an approved payment, or a bank
 * transaction already used at all, is refused; other re-use of the same file is only a warning.
 * Callers check first that this person may pay for this item; the service-role client is used.
 */
export async function storePaymentSlip({ file, ...input }: StorePaymentSlipInput): Promise<StorePaymentSlipResult> {
  const admin = createAdminClient();
  const checked = await checkPaymentSlip(admin, { clubId: input.clubId, currentPaymentId: input.existingPaymentId, file, userId: input.userId });
  return checked.ok ? saveCheckedSlip(admin, checked.slip, input) : fail(checked.error, checked.message);
}
