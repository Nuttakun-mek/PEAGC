"use server";

import { headers } from "next/headers";

import { hh69Server } from "@/lib/hh69/db";
import { hh69CodeFromDbError } from "@/lib/hh69/errors";
import { hh69ClientIp, hh69VerifyTurnstile } from "@/lib/hh69/turnstile";
import type { Hh69BookingResult } from "@/lib/hh69/types";
import { HH69_FORMAT_ONLY, hh69BookingRequestSchema, hh69ValidateApplicant } from "@/lib/hh69/validation";

type BookRow = { booking_id: string; capacity: number; confirmed_at: string; queue_no: number; ref: string; round_id: string };

/**
 * The confirm button of /half-half-69. Public (no login): everything from the browser is
 * re-validated here, the bot check runs on the server, and the seat is taken only inside
 * hh69.book_rounds (database time, row locks, all-or-nothing), which validates once more.
 */
export async function hh69ConfirmBooking(raw: unknown): Promise<Hh69BookingResult> {
  const parsed = hh69BookingRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues;
    const paths = issues.map((issue) => issue.path[0]);
    if (issues.some((issue) => issue.path.length === 1 && issue.path[0] === "roundIds" && (issue.code === "too_small" || issue.code === "invalid_type"))) {
      return { code: "EMPTY", ok: false };
    }
    if (issues.some((issue) => issue.path[0] === "roundIds" && issue.path.length === 2)) return { code: "ROUND_NOT_FOUND", ok: false };
    if (paths.includes("cohortId")) return { code: "NOT_FOUND", ok: false };
    if (paths.includes("termsVersion")) return { code: "TERMS_CHANGED", ok: false };
    return { code: "ERROR", ok: false };
  }
  const request = parsed.data;

  // Formats only; which optional fields this cohort requires is enforced by the database.
  const applicant = hh69ValidateApplicant(request.applicant, HH69_FORMAT_ONLY);
  if (!applicant.ok) return { code: "INVALID", detail: applicant.fields[0], ok: false };

  const headerList = await headers();
  const verdict = await hh69VerifyTurnstile(request.turnstileToken, hh69ClientIp(headerList.get("x-forwarded-for"), headerList.get("x-real-ip")));
  if (verdict === "failed") return { code: "BOT", ok: false };
  if (verdict === "unavailable") return { code: "ERROR", ok: false };

  try {
    const { data, error } = await hh69Server().rpc("book_rounds", {
      p_applicant: applicant.value,
      p_cohort_id: request.cohortId,
      p_round_ids: request.roundIds,
      p_terms_version: request.termsVersion,
    });
    if (error) {
      const code = hh69CodeFromDbError(error);
      if (code === "ERROR") console.error("[hh69] book_rounds failed:", error.code, error.message);
      return { code, detail: error.details || undefined, ok: false };
    }
    const rows = (data ?? []) as BookRow[];
    if (!rows.length) {
      console.error("[hh69] book_rounds returned no rows");
      return { code: "ERROR", ok: false };
    }
    return {
      confirmedAt: rows[0].confirmed_at,
      items: rows.map((row) => ({ capacity: row.capacity, queueNo: row.queue_no, roundId: row.round_id })),
      ok: true,
      ref: rows[0].ref,
    };
  } catch (error) {
    console.error("[hh69] book_rounds threw:", error instanceof Error ? error.message : error);
    return { code: "ERROR", ok: false };
  }
}
