"use server";

import { recordAudit } from "@/lib/audit";
import { requireStaffClub } from "@/lib/auth/staff";
import {
  HH69_MAX_CAPACITY,
  HH69_MIN_CAPACITY,
  type Hh69RoundInsert,
  hh69AddDays,
  hh69AdminHref,
  hh69CapacityStatus,
  hh69DuplicateRound,
  hh69FromDateAndTime,
  hh69FromDatetimeLocal,
  hh69NormalizeTerms,
  hh69ParseTimeRanges,
  hh69SafeReturnTo,
  hh69SchemaMissing,
  hh69WithStatus,
  isHh69Id,
} from "@/lib/hh69/admin";
import { HH69_COHORT_COLUMNS, HH69_ROUND_COLUMNS, hh69LoadCohort } from "@/lib/hh69/admin-data";
import { hh69Session } from "@/lib/hh69/db";
import { HH69_ADMIN_PATH, type Hh69Cohort, type Hh69RegMode, type Hh69Round } from "@/lib/hh69/types";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { failureStatus, logDbError } from "@/lib/supabase/errors";
import { anyCorruptedText } from "@/lib/text-integrity";

/** Same roles as hh69.is_admin() in the database; RLS stays the real guard. */
const HH69_ADMIN_ROLES = ["platform_owner", "club_admin", "committee"];
const MAX_BULK_ROUNDS = 60;

type DbError = { code?: string | null; details?: string | null; hint?: string | null; message?: string | null } | null;

function getString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function getBoolean(formData: FormData, key: string) {
  return formData.get(key) === "on";
}

function getInt(formData: FormData, key: string) {
  const value = getString(formData, key);
  if (!/^-?\d+$/.test(value)) return null;
  return Number(value);
}

/** Signed-in lesson staff: the hh69 client (their session, RLS) and the public client for the audit log. */
async function requireHh69Admin() {
  const staff = await requireStaffClub(HH69_ADMIN_ROLES, HH69_ADMIN_PATH);
  return { audit: staff.supabase, clubId: staff.clubId as string | null, db: await hh69Session(), userId: staff.userId };
}

/** Back to the tab the form came from, with the result for the banner. */
function finish(formData: FormData, status: string): never {
  redirect(hh69WithStatus(hh69SafeReturnTo(formData.get("returnTo")), status));
}

/** Status key for a failed write: schema not enabled, permission, or the action's own key. */
function failure(base: string, error: DbError) {
  if (hh69SchemaMissing(error)) return "hh69-schema-missing";
  if (error?.code === "P0001" && error.message === "FORBIDDEN") return "forbidden";
  return failureStatus(base, error);
}

// ---------- cohorts (รุ่น) ----------

const modes: Hh69RegMode[] = ["auto", "open", "closed"];

type CohortPayload = Omit<Hh69Cohort, "club_id" | "created_at" | "id" | "terms_version" | "updated_at">;

function cohortFromForm(formData: FormData): { payload: CohortPayload } | { status: string } {
  const title = getString(formData, "title").slice(0, 200);
  const mode = getString(formData, "mode") as Hh69RegMode;
  const openAt = hh69FromDatetimeLocal(getString(formData, "openAt"));
  const closeAt = hh69FromDatetimeLocal(getString(formData, "closeAt"));
  const maxPerPerson = getInt(formData, "maxPerPerson");
  const termsMd = hh69NormalizeTerms(String(formData.get("termsMd") ?? "")).slice(0, 20_000);
  const lookupUrl = getString(formData, "memberLookupUrl");
  const lookupLabel = getString(formData, "memberLookupLabel").slice(0, 80) || "ค้นหาหมายเลขสมาชิก";

  if (!title) return { status: "cohort-title-missing" };
  if (!modes.includes(mode)) return { status: "cohort-mode-invalid" };
  if (openAt === undefined || closeAt === undefined) return { status: "cohort-time-invalid" };
  if (openAt && closeAt && Date.parse(closeAt) <= Date.parse(openAt)) return { status: "cohort-window-invalid" };
  if (maxPerPerson === null || maxPerPerson < 1 || maxPerPerson > 5) return { status: "cohort-max-invalid" };
  if (lookupUrl) {
    let valid = false;
    try {
      valid = /^https:\/\//.test(lookupUrl) && new URL(lookupUrl).protocol === "https:";
    } catch {
      valid = false;
    }
    if (!valid) return { status: "cohort-url-invalid" };
  }
  if (anyCorruptedText([title, termsMd, lookupLabel])) return { status: "text-corrupted" };

  const requireRoster = getBoolean(formData, "requireRoster");
  return {
    payload: {
      close_at: closeAt,
      is_published: getBoolean(formData, "isPublished"),
      max_per_person: maxPerPerson,
      member_lookup_label: lookupLabel,
      member_lookup_url: lookupUrl || null,
      mode,
      must_scroll: getBoolean(formData, "mustScroll"),
      open_at: openAt,
      require_line_id: getBoolean(formData, "requireLineId"),
      // The roster check compares the member number, so it has to be asked for.
      require_member_no: requireRoster || getBoolean(formData, "requireMemberNo"),
      require_nickname: getBoolean(formData, "requireNickname"),
      require_roster: requireRoster,
      terms_md: termsMd,
      title,
    },
  };
}

export async function hh69SaveCohort(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const cohortId = getString(formData, "cohortId");
  const parsed = cohortFromForm(formData);
  if ("status" in parsed) finish(formData, parsed.status);
  const { payload } = parsed;

  if (!cohortId) {
    const { data, error } = await db
      .from("cohorts")
      .insert({ ...payload, club_id: clubId, created_by: userId })
      .select(HH69_COHORT_COLUMNS)
      .single();
    if (error || !data) {
      logDbError("hh69.cohorts.insert", error);
      finish(formData, failure("cohort-save-failed", error));
    }
    const created = data as Hh69Cohort;
    await recordAudit(audit, {
      action: "hh69_cohort.created",
      actorUserId: userId,
      after: created,
      clubId,
      entityId: created.id,
      entityType: "hh69.cohorts",
      metadata: { source: "admin.half-half-69" },
    });
    redirect(hh69AdminHref({ cohort: created.id, status: created.is_published ? "cohort-created-published" : "cohort-created", tab: "cohort" }));
  }

  if (!isHh69Id(cohortId)) finish(formData, "cohort-not-found");
  const before = await hh69LoadCohort(db, cohortId);
  if (before.error) {
    logDbError("hh69.cohorts.read", before.error);
    finish(formData, failure("cohort-save-failed", before.error));
  }
  if (!before.data) finish(formData, "cohort-not-found");

  // Unchanged terms are left out, so a save never bumps the terms version by itself.
  const update: Partial<CohortPayload> = { ...payload };
  if (payload.terms_md === hh69NormalizeTerms(before.data.terms_md)) delete update.terms_md;

  const { data, error } = await db.from("cohorts").update(update).eq("id", cohortId).select(HH69_COHORT_COLUMNS).maybeSingle();
  if (error || !data) {
    logDbError("hh69.cohorts.update", error);
    finish(formData, error ? failure("cohort-save-failed", error) : "permission-denied");
  }
  const after = data as Hh69Cohort;
  await recordAudit(audit, {
    action: "hh69_cohort.updated",
    actorUserId: userId,
    after,
    before: before.data,
    clubId,
    entityId: cohortId,
    entityType: "hh69.cohorts",
    metadata: { source: "admin.half-half-69", terms_version: after.terms_version },
  });
  finish(formData, after.terms_version > before.data.terms_version ? `cohort-saved-terms:${after.terms_version}` : "cohort-saved");
}

// ---------- rounds (รอบเรียน) ----------

type RoundFields = Pick<Hh69Round, "capacity" | "coach" | "ends_at" | "is_open" | "location" | "starts_at">;

function roundFromForm(formData: FormData): { fields: RoundFields } | { status: string } {
  const date = getString(formData, "date");
  const start = getString(formData, "startTime");
  const end = getString(formData, "endTime");
  const coach = getString(formData, "coach").slice(0, 120);
  const location = getString(formData, "location").slice(0, 200);
  const capacity = getInt(formData, "capacity");
  if (!date || !start || !end || !coach || capacity === null) return { status: "round-missing" };
  const startsAt = hh69FromDateAndTime(date, start);
  const endsAt = hh69FromDateAndTime(date, end);
  if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) return { status: "round-time-invalid" };
  if (capacity < HH69_MIN_CAPACITY || capacity > HH69_MAX_CAPACITY) return { status: "round-capacity-invalid" };
  if (anyCorruptedText([coach, location])) return { status: "text-corrupted" };
  return { fields: { capacity, coach, ends_at: endsAt, is_open: getBoolean(formData, "isOpen"), location, starts_at: startsAt } };
}

async function loadRound(db: Awaited<ReturnType<typeof hh69Session>>, roundId: string) {
  const { data, error } = await db.from("rounds").select(HH69_ROUND_COLUMNS).eq("id", roundId).maybeSingle();
  return { error, round: (data ?? null) as Hh69Round | null };
}

export async function hh69SaveRound(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const cohortId = getString(formData, "cohortId");
  const roundId = getString(formData, "roundId");
  const parsed = roundFromForm(formData);
  if ("status" in parsed) finish(formData, parsed.status);
  const { fields } = parsed;

  if (!roundId) {
    if (!isHh69Id(cohortId)) finish(formData, "cohort-not-found");
    const insert: Hh69RoundInsert = { ...fields, cohort_id: cohortId };
    const { data, error } = await db.from("rounds").insert(insert).select(HH69_ROUND_COLUMNS).single();
    if (error || !data) {
      logDbError("hh69.rounds.insert", error);
      finish(formData, failure("round-save-failed", error));
    }
    await recordAudit(audit, {
      action: "hh69_round.created",
      actorUserId: userId,
      after: data,
      clubId,
      entityId: (data as Hh69Round).id,
      entityType: "hh69.rounds",
      metadata: { cohort_id: cohortId, source: "admin.half-half-69" },
    });
    finish(formData, "round-created");
  }

  if (!isHh69Id(roundId)) finish(formData, "round-not-found");
  const before = await loadRound(db, roundId);
  if (before.error) finish(formData, failure("round-save-failed", before.error));
  if (!before.round) finish(formData, "round-not-found");
  const tooLow = hh69CapacityStatus(fields.capacity, before.round.booked);
  if (tooLow) finish(formData, tooLow);

  const { data, error } = await db.from("rounds").update(fields).eq("id", roundId).select(HH69_ROUND_COLUMNS).maybeSingle();
  if (error?.code === "23514") {
    // check (booked <= capacity): someone booked between the read and the save.
    const latest = await loadRound(db, roundId);
    const status = latest.round ? hh69CapacityStatus(fields.capacity, latest.round.booked) : null;
    finish(formData, status ?? "round-save-failed");
  }
  if (error || !data) {
    logDbError("hh69.rounds.update", error);
    finish(formData, error ? failure("round-save-failed", error) : "permission-denied");
  }
  await recordAudit(audit, {
    action: "hh69_round.updated",
    actorUserId: userId,
    after: data,
    before: before.round,
    clubId,
    entityId: roundId,
    entityType: "hh69.rounds",
    metadata: { cohort_id: before.round.cohort_id, source: "admin.half-half-69" },
  });
  finish(formData, "round-saved");
}

/** "เพิ่มหลายรอบ": one day (optionally repeated weekly) × several time ranges, same coach and seats. */
export async function hh69BulkAddRounds(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const cohortId = getString(formData, "cohortId");
  if (!isHh69Id(cohortId)) finish(formData, "cohort-not-found");
  const date = getString(formData, "date");
  const coach = getString(formData, "coach").slice(0, 120);
  const location = getString(formData, "location").slice(0, 200);
  const capacity = getInt(formData, "capacity");
  const weeks = Math.min(Math.max(getInt(formData, "weeks") ?? 1, 1), 12);
  if (!date || !coach || capacity === null) finish(formData, "round-missing");
  if (capacity < HH69_MIN_CAPACITY || capacity > HH69_MAX_CAPACITY) finish(formData, "round-capacity-invalid");
  if (anyCorruptedText([coach, location])) finish(formData, "text-corrupted");
  const parsed = hh69ParseTimeRanges(getString(formData, "ranges"));
  if ("error" in parsed) finish(formData, "rounds-bulk-invalid");

  const rows: Hh69RoundInsert[] = [];
  for (let week = 0; week < weeks; week += 1) {
    for (const range of parsed.ranges) {
      const startsAt = hh69FromDateAndTime(date, range.start);
      const endsAt = hh69FromDateAndTime(date, range.end);
      if (!startsAt || !endsAt) finish(formData, "round-time-invalid");
      const shiftedStart = hh69AddDays(startsAt, week * 7);
      const shiftedEnd = hh69AddDays(endsAt, week * 7);
      if (!shiftedStart || !shiftedEnd) finish(formData, "round-time-invalid");
      rows.push({ capacity, coach, cohort_id: cohortId, ends_at: shiftedEnd, is_open: getBoolean(formData, "isOpen"), location, starts_at: shiftedStart });
    }
  }
  if (rows.length > MAX_BULK_ROUNDS) finish(formData, "rounds-bulk-too-many");

  const { data, error } = await db.from("rounds").insert(rows).select("id");
  if (error) {
    logDbError("hh69.rounds.bulk_insert", error);
    finish(formData, failure("round-save-failed", error));
  }
  await recordAudit(audit, {
    action: "hh69_round.bulk_created",
    actorUserId: userId,
    after: rows,
    clubId,
    entityId: cohortId,
    entityType: "hh69.rounds",
    metadata: { cohort_id: cohortId, count: data?.length ?? rows.length, source: "admin.half-half-69" },
  });
  finish(formData, `rounds-created:${data?.length ?? rows.length}`);
}

/** "ทำซ้ำ +7 วัน". */
export async function hh69DuplicateRoundAction(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const roundId = getString(formData, "roundId");
  if (!isHh69Id(roundId)) finish(formData, "round-not-found");
  const source = await loadRound(db, roundId);
  if (source.error) finish(formData, failure("round-save-failed", source.error));
  if (!source.round) finish(formData, "round-not-found");
  const copy = hh69DuplicateRound(source.round);
  if (!copy) finish(formData, "round-time-invalid");

  const { data, error } = await db.from("rounds").insert(copy).select(HH69_ROUND_COLUMNS).single();
  if (error || !data) {
    logDbError("hh69.rounds.duplicate", error);
    finish(formData, failure("round-save-failed", error));
  }
  await recordAudit(audit, {
    action: "hh69_round.duplicated",
    actorUserId: userId,
    after: data,
    clubId,
    entityId: (data as Hh69Round).id,
    entityType: "hh69.rounds",
    metadata: { cohort_id: source.round.cohort_id, source: "admin.half-half-69", source_round_id: roundId },
  });
  finish(formData, "round-duplicated");
}

/** เปิด/ปิดรับรอบเดียว. Closing keeps the people already booked. */
export async function hh69SetRoundOpen(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const roundId = getString(formData, "roundId");
  const open = getString(formData, "open") === "1";
  if (!isHh69Id(roundId)) finish(formData, "round-not-found");

  const { data, error } = await db.from("rounds").update({ is_open: open }).eq("id", roundId).select("id, cohort_id").maybeSingle();
  if (error || !data) {
    logDbError("hh69.rounds.set_open", error);
    finish(formData, error ? failure("round-save-failed", error) : "round-not-found");
  }
  await recordAudit(audit, {
    action: open ? "hh69_round.opened" : "hh69_round.closed",
    actorUserId: userId,
    after: { is_open: open },
    clubId,
    entityId: roundId,
    entityType: "hh69.rounds",
    metadata: { cohort_id: data.cohort_id, source: "admin.half-half-69" },
  });
  finish(formData, open ? "round-opened" : "round-closed");
}

/** Only a round nobody ever booked can go (bookings.round_id is ON DELETE RESTRICT). */
export async function hh69DeleteRound(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const roundId = getString(formData, "roundId");
  if (!isHh69Id(roundId)) finish(formData, "round-not-found");
  const before = await loadRound(db, roundId);
  if (before.error) finish(formData, failure("round-save-failed", before.error));
  if (!before.round) finish(formData, "round-not-found");

  const { data, error } = await db.from("rounds").delete().eq("id", roundId).select("id");
  if (error?.code === "23503") finish(formData, "round-has-bookings");
  if (error) {
    logDbError("hh69.rounds.delete", error);
    finish(formData, failure("round-save-failed", error));
  }
  if (!data?.length) finish(formData, "permission-denied");
  await recordAudit(audit, {
    action: "hh69_round.deleted",
    actorUserId: userId,
    before: before.round,
    clubId,
    entityId: roundId,
    entityType: "hh69.rounds",
    metadata: { cohort_id: before.round.cohort_id, source: "admin.half-half-69" },
  });
  finish(formData, "round-deleted");
}

// ---------- bookings ----------

/** Cancels one booking with a reason (hh69.cancel_booking frees the seat under a row lock). */
export async function hh69CancelBooking(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const bookingId = getString(formData, "bookingId");
  const reason = getString(formData, "reason").slice(0, 300);
  if (!isHh69Id(bookingId)) finish(formData, "booking-not-found");
  if (!reason) finish(formData, "cancel-reason-missing");
  if (anyCorruptedText([reason])) finish(formData, "text-corrupted");

  const { data: booking, error: readError } = await db
    .from("bookings")
    .select("id, ref, cohort_id, round_id, cancelled_at")
    .eq("id", bookingId)
    .maybeSingle();
  if (readError) finish(formData, failure("cancel-failed", readError));
  if (!booking || booking.cancelled_at) finish(formData, "booking-not-found");

  const { error } = await db.rpc("cancel_booking", { p_booking_id: bookingId, p_reason: reason });
  if (error) {
    logDbError("hh69.cancel_booking", error);
    finish(formData, error.code === "P0001" && error.message === "NOT_FOUND" ? "booking-not-found" : failure("cancel-failed", error));
  }
  // No names or phone numbers in the audit log: they would outlive the PDPA clean-up of the cohort.
  await recordAudit(audit, {
    action: "hh69_booking.cancelled",
    actorUserId: userId,
    after: { cancel_reason: reason },
    before: { cancelled_at: null, ref: booking.ref, round_id: booking.round_id },
    clubId,
    entityId: bookingId,
    entityType: "hh69.bookings",
    metadata: { cohort_id: booking.cohort_id, ref: booking.ref, source: "admin.half-half-69" },
  });
  finish(formData, "booking-cancelled");
}

// ---------- page settings ----------

export async function hh69SaveSettings(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const pageTitle = getString(formData, "pageTitle").slice(0, 200);
  const contactText = getString(formData, "contactText").replace(/\r\n?/g, "\n").slice(0, 1000);
  if (!pageTitle || !contactText) finish(formData, "settings-missing");
  if (anyCorruptedText([pageTitle, contactText])) finish(formData, "text-corrupted");

  const { data: before } = await db.from("settings").select("page_title, contact_text").eq("id", true).maybeSingle();
  const { data, error } = await db
    .from("settings")
    .update({ contact_text: contactText, page_title: pageTitle, updated_at: new Date().toISOString(), updated_by: userId })
    .eq("id", true)
    .select("page_title, contact_text")
    .maybeSingle();
  if (error || !data) {
    logDbError("hh69.settings.update", error);
    finish(formData, error ? failure("settings-save-failed", error) : "permission-denied");
  }
  await recordAudit(audit, {
    action: "hh69_settings.updated",
    actorUserId: userId,
    after: data,
    before,
    clubId,
    entityId: "hh69.settings",
    entityType: "hh69.settings",
    metadata: { source: "admin.half-half-69" },
  });
  finish(formData, "settings-saved");
}

// ---------- PDPA ----------

/** Strips names, phones, LINE IDs and employee codes of one cohort (refs and seat counts stay). */
export async function hh69AnonymizeCohort(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const cohortId = getString(formData, "cohortId");
  if (!isHh69Id(cohortId)) finish(formData, "cohort-not-found");
  const cohort = await hh69LoadCohort(db, cohortId);
  if (cohort.error) finish(formData, failure("anonymize-failed", cohort.error));
  if (!cohort.data) finish(formData, "cohort-not-found");
  if (getString(formData, "confirmTitle") !== cohort.data.title.trim()) finish(formData, "anonymize-mismatch");

  const { data, error } = await db.rpc("anonymize_cohort", { p_cohort_id: cohortId });
  if (error) {
    logDbError("hh69.anonymize_cohort", error);
    finish(formData, failure("anonymize-failed", error));
  }
  const count = typeof data === "number" ? data : Number(data ?? 0);
  await recordAudit(audit, {
    action: "hh69_cohort.anonymized",
    actorUserId: userId,
    after: { anonymized_rows: count },
    clubId,
    entityId: cohortId,
    entityType: "hh69.cohorts",
    metadata: { source: "admin.half-half-69", title: cohort.data.title },
  });
  finish(formData, `anonymized:${count}`);
}
