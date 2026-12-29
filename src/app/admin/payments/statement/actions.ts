"use server";

import type { SupabaseClient } from "@supabase/supabase-js";

import { recordAudit } from "@/lib/audit";
import { requireStaffClub } from "@/lib/auth/staff";
import { isUuid } from "@/lib/lessons/admin";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { forEachFew } from "@/lib/parallel";
import { type DecidableEntry, type DecidablePayment, type FinanceStaff, decisionColumns, decisionEntryColumns, financeRoles } from "@/lib/payments/decision";
import { logPaymentError } from "@/lib/payments/log";
import {
  type StatementEntry,
  type StatementGrid,
  type StatementLayout,
  type StatementReading,
  guessStatementLayout,
  readStatement,
  statementColumnChoices,
  statementColumns,
} from "@/lib/payments/statement";
import { confirmPair, undoPair } from "@/lib/payments/statement-confirm";
import { STATEMENT_MAX_BYTES, readStatementFile, statementFileProblems, statementLineHash } from "@/lib/payments/statement-file";
import { loadStatement } from "@/lib/payments/statement-load";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { classifyDbError, dbFailureMessages } from "@/lib/supabase/errors";

const PATH = "/admin/payments/statement";
/** Years of a club's account. A file with more is not a statement. */
const MAX_LINES = 5000;
const INSERT_CHUNK = 500;

/** What was understood of a file, before anything is stored. */
export type StatementPreview = Omit<StatementReading, "lines"> & {
  choices: Array<{ index: number; label: string; sample: string }>;
  columns: StatementLayout["columns"];
  /** Lines that no earlier file had. */
  fresh: number;
  incoming: number;
  /** The first lines, as they would be stored. */
  lines: StatementEntry[];
};

type Upload = { grid: StatementGrid; layout: StatementLayout; name: string; ok: true; reading: StatementReading } | { message: string; ok: false };

/** The file in the form, read with the columns the person chose, or with guessed ones the first time. */
async function readUpload(formData: FormData): Promise<Upload> {
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size) return { message: "เลือกไฟล์รายการเดินบัญชีก่อน", ok: false };
  if (file.size > STATEMENT_MAX_BYTES) return { message: statementFileProblems["too-large"], ok: false };
  const result = readStatementFile(new Uint8Array(await file.arrayBuffer()));
  if (!result.ok) return { message: statementFileProblems[result.problem], ok: false };

  const layout = guessStatementLayout(result.grid);
  if (formData.has("column-date")) {
    const chosen = statementColumns.flatMap((column) => {
      const value = String(formData.get(`column-${column}`) ?? "");
      return /^\d{1,2}$/.test(value) ? [[column, Number(value)] as const] : [];
    });
    layout.columns = Object.fromEntries(chosen);
  }
  return { grid: result.grid, layout, name: file.name, ok: true, reading: readStatement(result.grid, layout) };
}

/** Which of these lines an earlier file already had; null when that cannot be looked up. */
async function storedHashes(supabase: SupabaseClient, clubId: string, { from, to }: StatementReading) {
  if (!from || !to) return new Set<string>();
  const { data, error } = await fetchAllRows<{ line_hash: string }>((first, last) =>
    supabase
      .from("bank_statement_lines")
      .select("line_hash")
      .eq("club_id", clubId)
      .gte("booked_at", `${from}T00:00:00+07:00`)
      .lte("booked_at", `${to}T23:59:59+07:00`)
      .order("id")
      .range(first, last),
  );
  if (error) logPaymentError("statement stored lines", error);
  return data ? new Set(data.map((row) => row.line_hash)) : null;
}

const failed = (error: { code?: string } | null) =>
  classifyDbError(error) === "schema-outdated" ? dbFailureMessages["db-outdated"] : "ติดต่อฐานข้อมูลไม่สำเร็จ ยังไม่ได้บันทึกอะไร ลองอีกครั้ง";

/** Reads a statement file and shows what would be stored. Stores nothing. */
export async function previewStatement(formData: FormData): Promise<{ preview: StatementPreview } | { message: string }> {
  const { clubId, supabase } = await requireStaffClub(financeRoles, PATH);
  const upload = await readUpload(formData);
  if (!upload.ok) return { message: upload.message };
  const { grid, layout, reading } = upload;
  const stored = await storedHashes(supabase, clubId, reading);
  if (!stored) return { message: failed(null) };
  return {
    preview: {
      ...reading,
      choices: statementColumnChoices(grid, layout.headerRow),
      columns: layout.columns,
      fresh: reading.lines.filter((line) => !stored.has(statementLineHash(line.key))).length,
      incoming: reading.lines.length,
      lines: reading.lines.slice(0, 5),
    },
  };
}

/** Stores the money that came in, each line once however often it is in a file. */
export async function saveStatement(formData: FormData): Promise<{ message: string }> {
  const { clubId, supabase, userId } = await requireStaffClub(financeRoles, PATH);
  const upload = await readUpload(formData);
  if (!upload.ok) return { message: upload.message };
  const { name, reading } = upload;
  if (!reading.lines.length) return { message: "ไม่พบเงินเข้าในไฟล์นี้ ตรวจคอลัมน์วันที่และเงินเข้าอีกครั้ง" };
  if (reading.lines.length > MAX_LINES) return { message: `ไฟล์นี้มีเงินเข้ามากกว่า ${MAX_LINES.toLocaleString("th-TH")} รายการ เลือกช่วงวันที่ให้สั้นลงแล้วดาวน์โหลดใหม่` };
  const stored = await storedHashes(supabase, clubId, reading);
  if (!stored) return { message: failed(null) };

  const fresh = reading.lines.map((line) => ({ hash: statementLineHash(line.key), line })).filter(({ hash }) => !stored.has(hash));
  const counts = { date_from: reading.from, date_to: reading.to, line_count: reading.lines.length, new_count: fresh.length };
  const { data: created, error } = await supabase
    .from("bank_statement_imports")
    .insert({ ...counts, club_id: clubId, created_by: userId, file_name: name.slice(0, 200) })
    .select("id")
    .single();
  if (error) {
    logPaymentError("statement import", error);
    return { message: failed(error) };
  }

  for (let start = 0; start < fresh.length; start += INSERT_CHUNK) {
    const rows = fresh.slice(start, start + INSERT_CHUNK).map(({ hash, line }) => ({
      amount: line.amount,
      booked_at: line.bookedAt,
      club_id: clubId,
      counterparty: line.counterparty,
      description: line.description,
      has_time: line.hasTime,
      import_id: created.id,
      line_hash: hash,
      reference: line.reference,
    }));
    const { error: lineError } = await supabase.from("bank_statement_lines").upsert(rows, { ignoreDuplicates: true, onConflict: "club_id,line_hash" });
    if (!lineError) continue;
    logPaymentError("statement lines", lineError);
    // All or nothing: taking the import back takes its lines along.
    await supabase.from("bank_statement_imports").delete().eq("club_id", clubId).eq("id", created.id);
    return { message: failed(lineError) };
  }

  // The nightly job deletes old lines without a payment too, but only runs where its secret is set.
  const { error: purgeError } = await createAdminClient().rpc("purge_unmatched_bank_lines");
  if (purgeError) logPaymentError("purge statement lines", purgeError);
  await recordAudit(supabase, { action: "bank_statement.imported", actorUserId: userId, after: counts, clubId, entityId: created.id, entityType: "bank_statement_imports" });
  redirect(`${PATH}?status=imported-${fresh.length}`);
}

type Pair = { lineId: string; payment: DecidablePayment & { event_registrations: DecidableEntry | null } };

/** Confirms pairs, a few at a time, with one audit line for the press. Gives the problems. */
async function confirmPairs(staff: FinanceStaff, pairs: Pair[]) {
  const done: Pair[] = [];
  const problems: string[] = [];
  await forEachFew(pairs, async (pair) => {
    const problem = await confirmPair(staff, { entry: pair.payment.event_registrations, lineId: pair.lineId, payment: pair.payment });
    if (problem) problems.push(problem);
    // The money is recorded also when only the entry could not be moved.
    if (!problem || problem === "registration-update-failed") done.push(pair);
  });
  if (done.length) {
    await recordAudit(staff.supabase, {
      action: "bank_statement.matched",
      actorUserId: staff.userId,
      clubId: staff.clubId,
      entityId: done.length === 1 ? done[0].lineId : null,
      entityType: "bank_statement_lines",
      metadata: { count: done.length, lines: done.map((pair) => pair.lineId), payments: done.map((pair) => pair.payment.id) },
    });
  }
  return { done: done.length, problems };
}

/**
 * "ยืนยันที่ตรงกันทั้งหมด": only pairs the person has seen, and only those that still are the one
 * possible pair now. Anything ambiguous never gets here.
 */
export async function confirmMatches(formData: FormData) {
  const staff = await requireStaffClub(financeRoles, PATH);
  const shown = new Set(formData.getAll("pair").map(String));
  const { error, matches, payments } = await loadStatement(staff.supabase, staff.clubId);
  if (error) logPaymentError("confirm matches", error);
  const pairs = payments.flatMap((payment) => {
    const match = matches.get(payment.id);
    return match?.state === "sure" && shown.has(`${payment.id}:${match.line.id}`) ? [{ lineId: match.line.id, payment }] : [];
  });
  const { done } = await confirmPairs(staff, pairs);
  redirect(`${PATH}?status=confirmed-${done}-${shown.size - done}`);
}

/** One pair, chosen by a person. The database lets a line go to one payment only. */
export async function confirmMatch(formData: FormData) {
  const staff = await requireStaffClub(financeRoles, PATH);
  const [lineId, paymentId] = ["lineId", "paymentId"].map((key) => String(formData.get(key) ?? ""));
  const { data, error } =
    isUuid(lineId) && isUuid(paymentId)
      ? await staff.supabase
          .from("payment_records")
          .select(`${decisionColumns}, event_registrations(${decisionEntryColumns})`)
          .eq("club_id", staff.clubId)
          .eq("id", paymentId)
          .maybeSingle()
      : { data: null, error: null };
  if (error) logPaymentError("confirm match", error);
  if (!data) redirect(`${PATH}?status=line-taken`);
  const { problems } = await confirmPairs(staff, [{ lineId, payment: data as unknown as Pair["payment"] }]);
  redirect(`${PATH}?status=${problems[0] ?? "confirmed-1-0"}`);
}

export async function undoMatch(formData: FormData) {
  const staff = await requireStaffClub(financeRoles, PATH);
  const lineId = String(formData.get("lineId") ?? "");
  const problem = isUuid(lineId) ? await undoPair(staff, lineId) : "line-taken";
  if (!problem) await recordAudit(staff.supabase, { action: "bank_statement.unmatched", actorUserId: staff.userId, clubId: staff.clubId, entityId: lineId, entityType: "bank_statement_lines" });
  redirect(`${PATH}?status=${problem ?? "unmatched"}`);
}

/** Takes an imported file back, as long as none of its lines is the proof of a payment. */
export async function deleteStatement(formData: FormData) {
  const { clubId, supabase, userId } = await requireStaffClub(financeRoles, PATH);
  const importId = String(formData.get("importId") ?? "");
  if (!isUuid(importId)) redirect(`${PATH}?status=delete-failed`);
  const { data, error } = await supabase.from("bank_statement_imports").delete().eq("club_id", clubId).eq("id", importId).select("date_from, date_to, line_count, new_count").maybeSingle();
  if (error) logPaymentError("delete statement", error);
  if (error || !data) redirect(`${PATH}?status=${error?.message.includes("IMPORT_IN_USE") ? "import-in-use" : "delete-failed"}`);
  await recordAudit(supabase, { action: "bank_statement.deleted", actorUserId: userId, before: data, clubId, entityId: importId, entityType: "bank_statement_imports" });
  redirect(`${PATH}?status=import-deleted`);
}
