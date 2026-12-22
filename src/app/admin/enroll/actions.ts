"use server";

import { recordAudit } from "@/lib/audit";
import { requireStaffClub } from "@/lib/auth/staff";
import {
  HH69_MAX_CAPACITY,
  HH69_MIN_CAPACITY,
  type Hh69RoundInsert,
  hh69AdminHref,
  hh69BangkokDate,
  hh69CapacityStatus,
  hh69FromDateAndTime,
  hh69FromDatetimeLocal,
  hh69NormalizeSlug,
  hh69NormalizeTerms,
  hh69SafeReturnTo,
  hh69SchemaMissing,
  hh69SlugProblem,
  hh69WithStatus,
  isHh69Id,
} from "@/lib/hh69/admin";
import { HH69_COHORT_COLUMNS, HH69_ROUND_COLUMNS, hh69LoadCohort } from "@/lib/hh69/admin-data";
import { hh69Session } from "@/lib/hh69/db";
import { parseLearnerRules } from "@/lib/hh69/learner-rules";
import { hh69WriteLearnerRules } from "@/lib/hh69/learner-rules-save";
import { notifyGroupChange } from "@/lib/hh69/group-change-notify";
import { hh69ShiftDays } from "@/lib/hh69/project-flow";
import { hh69SyncSchedule } from "@/lib/hh69/schedule-sync";
import { HH69_MAX_SESSION_COUNT, hh69ParseSkipDates, hh69RoundWeekdays } from "@/lib/hh69/series";
import { HH69_ADMIN_PATH, type Hh69Cohort, type Hh69RegMode, type Hh69Round } from "@/lib/hh69/types";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { failureStatus, logDbError } from "@/lib/supabase/errors";
import { anyCorruptedText } from "@/lib/text-integrity";

/** Same roles as hh69.is_admin() in the database; RLS stays the real guard. */
const HH69_ADMIN_ROLES = ["platform_owner", "club_admin", "committee"];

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

/** The save went through; when the class sessions could not follow it, the banner says what to press. */
async function syncedStatus(db: Awaited<ReturnType<typeof hh69Session>>, cohortId: string, status: string) {
  const { result } = await hh69SyncSchedule(db, cohortId);
  return result ? status : "schedule-not-synced";
}

/** Status key for a failed write: schema not enabled, permission, or the action's own key. */
function failure(base: string, error: DbError) {
  if (hh69SchemaMissing(error)) return "hh69-schema-missing";
  if (error?.code === "P0001" && error.message === "FORBIDDEN") return "forbidden";
  // The only unique column a cohort save can hit is the link name.
  if (error?.code === "23505" && /slug/.test(`${error.message ?? ""} ${error.details ?? ""}`)) return "cohort-slug-taken";
  return failureStatus(base, error);
}

// ---------- projects (โครงการ = hh69.cohorts) ----------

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
  const slug = hh69NormalizeSlug(getString(formData, "slug"));
  const sessionCount = getInt(formData, "sessionCount");
  const skipDates = hh69ParseSkipDates(formData.getAll("skipDates").map((value) => String(value)));
  const pageTitle = getString(formData, "pageTitle").slice(0, 200);
  const contactText = getString(formData, "contactText").replace(/\r\n?/g, "\n").slice(0, 1000);

  if (!title) return { status: "cohort-title-missing" };
  const slugProblem = hh69SlugProblem(slug);
  if (slugProblem) return { status: slugProblem };
  if (!modes.includes(mode)) return { status: "cohort-mode-invalid" };
  if (openAt === undefined || closeAt === undefined) return { status: "cohort-time-invalid" };
  if (openAt && closeAt && Date.parse(closeAt) <= Date.parse(openAt)) return { status: "cohort-window-invalid" };
  if (maxPerPerson === null || maxPerPerson < 1 || maxPerPerson > 5) return { status: "cohort-max-invalid" };
  if (sessionCount === null || sessionCount < 1 || sessionCount > HH69_MAX_SESSION_COUNT) return { status: "cohort-sessions-invalid" };
  if ("error" in skipDates) return { status: skipDates.error === "too-many" ? "cohort-skip-too-many" : "cohort-skip-invalid" };
  if (lookupUrl) {
    let valid = false;
    try {
      valid = /^https:\/\//.test(lookupUrl) && new URL(lookupUrl).protocol === "https:";
    } catch {
      valid = false;
    }
    if (!valid) return { status: "cohort-url-invalid" };
  }
  if (!pageTitle) return { status: "cohort-page-title-missing" };
  if (anyCorruptedText([title, termsMd, lookupLabel, pageTitle, contactText])) return { status: "text-corrupted" };

  const requireRoster = getBoolean(formData, "requireRoster");
  return {
    payload: {
      close_at: closeAt,
      contact_text: contactText,
      is_published: getBoolean(formData, "isPublished"),
      is_test: getBoolean(formData, "isTest"),
      max_per_person: maxPerPerson,
      member_lookup_label: lookupLabel,
      member_lookup_url: lookupUrl || null,
      mode,
      must_scroll: getBoolean(formData, "mustScroll"),
      open_at: openAt,
      page_title: pageTitle,
      require_line_id: getBoolean(formData, "requireLineId"),
      // The roster check compares the member number, so it has to be asked for.
      require_member_no: requireRoster || getBoolean(formData, "requireMemberNo"),
      require_nickname: getBoolean(formData, "requireNickname"),
      require_roster: requireRoster,
      session_count: sessionCount,
      skip_dates: skipDates.dates,
      slug,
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
      metadata: { source: "admin.enroll" },
    });
    // Next step is adding the class groups, so go straight to that tab.
    redirect(hh69AdminHref({ cohort: created.id, status: created.is_published ? "cohort-created-published" : "cohort-created", tab: "rounds" }));
  }

  finish(formData, await updateCohort({ audit, clubId, db, userId }, cohortId, payload));
}

type Hh69Saver = Awaited<ReturnType<typeof requireHh69Admin>>;

/** The statuses of a project save that went through (the schedule may still need a press). */
function cohortSaved(status: string) {
  return status === "cohort-saved" || status === "schedule-not-synced" || status.startsWith("cohort-saved-terms:");
}

/** Saves an existing project and lets its class sessions follow; returns the status key. */
async function updateCohort({ audit, clubId, db, userId }: Hh69Saver, cohortId: string, payload: CohortPayload): Promise<string> {
  if (!isHh69Id(cohortId)) return "cohort-not-found";
  const before = await hh69LoadCohort(db, cohortId);
  if (before.error) {
    logDbError("hh69.cohorts.read", before.error);
    return failure("cohort-save-failed", before.error);
  }
  if (!before.data) return "cohort-not-found";

  // Unchanged terms are left out, so a save never bumps the terms version by itself.
  const update: Partial<CohortPayload> = { ...payload };
  if (payload.terms_md === hh69NormalizeTerms(before.data.terms_md)) delete update.terms_md;

  const { data, error } = await db.from("cohorts").update(update).eq("id", cohortId).select(HH69_COHORT_COLUMNS).maybeSingle();
  if (error || !data) {
    logDbError("hh69.cohorts.update", error);
    return error ? failure("cohort-save-failed", error) : "permission-denied";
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
    metadata: { source: "admin.enroll", terms_version: after.terms_version },
  });
  const status = after.terms_version > before.data.terms_version ? `cohort-saved-terms:${after.terms_version}` : "cohort-saved";
  const scheduleChanged = after.session_count !== before.data.session_count || after.skip_dates.join() !== before.data.skip_dates.join();
  return scheduleChanged ? await syncedStatus(db, cohortId, status) : status;
}

/**
 * The one "บันทึกการตั้งค่า" of a project's settings tab: the project itself, then its learner rules
 * when the form holds them (`rules=1`). Both are checked before anything is written, so a typo in
 * either saves nothing. One status comes back: the project's when both went through, else the
 * first thing that went wrong.
 */
export async function hh69SaveProjectSettings(formData: FormData) {
  const saver = await requireHh69Admin();
  const cohortId = getString(formData, "cohortId");
  if (!isHh69Id(cohortId)) finish(formData, "cohort-not-found");
  const parsed = cohortFromForm(formData);
  if ("status" in parsed) finish(formData, parsed.status);
  const withRules = formData.get("rules") === "1";
  const rules = withRules ? parseLearnerRules(formData) : null;
  if (rules && "status" in rules) finish(formData, rules.status);

  const status = await updateCohort(saver, cohortId, parsed.payload);
  if (!cohortSaved(status) || !rules) finish(formData, status);
  const rulesStatus = await hh69WriteLearnerRules(saver, cohortId, rules.value, formData);
  finish(formData, rulesStatus === "rules-saved" ? status : rulesStatus);
}

/**
 * ทำสำเนาโครงการ: a new project with every setting of this one under a new name and link name and,
 * if ticked, its class groups with every seat free. Bookings are never copied. A test copy is
 * published at once so it can be tried through its own link (/enroll never opens a test project);
 * a plain copy, e.g. next year's course, starts unpublished.
 */
export async function hh69DuplicateCohort(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const cohortId = getString(formData, "cohortId");
  const title = getString(formData, "title").slice(0, 200);
  const slug = hh69NormalizeSlug(getString(formData, "slug"));
  const isTest = getString(formData, "kind") !== "copy";
  const copyRounds = getBoolean(formData, "copyRounds");
  if (!isHh69Id(cohortId)) finish(formData, "cohort-not-found");
  if (!title) finish(formData, "cohort-title-missing");
  const slugProblem = hh69SlugProblem(slug);
  if (slugProblem) finish(formData, slugProblem);
  if (anyCorruptedText([title])) finish(formData, "text-corrupted");

  // Next year's project: its groups start on the date given, on the same weekdays and times.
  const firstDate = isTest ? "" : getString(formData, "firstDate");
  let shiftDays = 0;
  if (firstDate) {
    const { data: first, error: firstError } = await db.from("rounds").select("starts_at").eq("cohort_id", cohortId).order("starts_at").limit(1).maybeSingle();
    if (firstError) finish(formData, failure("cohort-duplicate-failed", firstError));
    const shift = first ? hh69ShiftDays(hh69BangkokDate(first.starts_at as string), firstDate) : 0;
    if (shift === null) finish(formData, "cohort-first-date-invalid");
    shiftDays = shift;
  }

  const { data, error } = await db.rpc("duplicate_cohort", {
    p_cohort_id: cohortId,
    p_copy_rounds: copyRounds,
    p_is_test: isTest,
    p_publish: isTest,
    p_shift_days: shiftDays,
    p_slug: slug,
    p_title: title,
  });
  if (error || typeof data !== "string" || !isHh69Id(data)) {
    logDbError("hh69.duplicate_cohort", error);
    finish(formData, error?.code === "P0001" && error.message === "NOT_FOUND" ? "cohort-not-found" : failure("cohort-duplicate-failed", error));
  }
  const created = await hh69LoadCohort(db, data);
  await recordAudit(audit, {
    action: "hh69_cohort.duplicated",
    actorUserId: userId,
    after: created.data ?? { id: data, is_test: isTest, slug, title },
    clubId,
    entityId: data,
    entityType: "hh69.cohorts",
    metadata: { copy_rounds: copyRounds, from_cohort_id: cohortId, shift_days: shiftDays, source: "admin.enroll" },
  });
  // Its sessions too, so whoever applies lands in them at once. "" = the copy itself is the news.
  const unsynced = copyRounds ? await syncedStatus(db, data, "") : "";
  if (unsynced) redirect(hh69AdminHref({ cohort: data, status: unsynced, tab: "sessions" }));
  redirect(hh69AdminHref({ cohort: data, status: isTest ? "cohort-duplicated-test" : "cohort-duplicated", tab: "overview" }));
}

/**
 * Deletes a project nobody ever signed up for (its class groups go with it). A project with any
 * booking, cancelled ones included, stays: its records are cleared with the PDPA tab instead.
 * A test project (is_test) goes with its bookings too (hh69.delete_test_cohort).
 */
export async function hh69DeleteCohort(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const cohortId = getString(formData, "cohortId");
  if (!isHh69Id(cohortId)) finish(formData, "cohort-not-found");
  const before = await hh69LoadCohort(db, cohortId);
  if (before.error) finish(formData, failure("cohort-delete-failed", before.error));
  if (!before.data) finish(formData, "cohort-not-found");

  if (before.data.is_test) {
    const { data: removed, error: testError } = await db.rpc("delete_test_cohort", { p_cohort_id: cohortId });
    if (testError) {
      logDbError("hh69.delete_test_cohort", testError);
      // NOT_TEST: someone unticked "โครงการทดสอบ" meanwhile, so the usual rule applies.
      finish(formData, testError.code === "P0001" && testError.message === "NOT_TEST" ? "cohort-has-bookings" : failure("cohort-delete-failed", testError));
    }
    const count = typeof removed === "number" ? removed : Number(removed ?? 0);
    // No names in the audit log (they would outlive the deletion): only how many bookings went.
    await recordAudit(audit, {
      action: "hh69_cohort.deleted",
      actorUserId: userId,
      before: before.data,
      clubId,
      entityId: cohortId,
      entityType: "hh69.cohorts",
      metadata: { deleted_bookings: count, is_test: true, source: "admin.enroll" },
    });
    redirect(hh69AdminHref({ status: `cohort-deleted-test:${count}` }));
  }

  const { count, error: countError } = await db.from("bookings").select("id", { count: "exact", head: true }).eq("cohort_id", cohortId);
  if (countError) finish(formData, failure("cohort-delete-failed", countError));
  if (count) finish(formData, "cohort-has-bookings");

  const { data, error } = await db.from("cohorts").delete().eq("id", cohortId).select("id");
  if (error?.code === "23503") finish(formData, "cohort-has-bookings");
  if (error) {
    logDbError("hh69.cohorts.delete", error);
    finish(formData, failure("cohort-delete-failed", error));
  }
  if (!data?.length) finish(formData, "permission-denied");
  await recordAudit(audit, {
    action: "hh69_cohort.deleted",
    actorUserId: userId,
    before: before.data,
    clubId,
    entityId: cohortId,
    entityType: "hh69.cohorts",
    metadata: { source: "admin.enroll" },
  });
  redirect(hh69AdminHref({ status: "cohort-deleted" }));
}

// ---------- class groups (กลุ่มเรียน = hh69.rounds) ----------

type RoundFields = Omit<Hh69RoundInsert, "cohort_id">;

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
  // The days ticked on the form (0 = Sunday) plus always the first session's own weekday.
  const weekdays = hh69RoundWeekdays({ starts_at: startsAt, weekdays: formData.getAll("weekdays").map((value) => Number(value)) });
  return { fields: { capacity, coach, ends_at: endsAt, is_open: getBoolean(formData, "isOpen"), location, starts_at: startsAt, weekdays } };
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
      metadata: { cohort_id: cohortId, source: "admin.enroll" },
    });
    finish(formData, await syncedStatus(db, cohortId, "round-created"));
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
    metadata: { cohort_id: before.round.cohort_id, source: "admin.enroll" },
  });
  finish(formData, await syncedStatus(db, before.round.cohort_id, "round-saved"));
}

/** เปิด/ปิดรับกลุ่มเรียนเดียว. Closing keeps the people already booked. */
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
    metadata: { cohort_id: data.cohort_id, source: "admin.enroll" },
  });
  finish(formData, open ? "round-opened" : "round-closed");
}

/** Only a group nobody ever booked can go (bookings.round_id is ON DELETE RESTRICT). */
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
    metadata: { cohort_id: before.round.cohort_id, source: "admin.enroll" },
  });
  finish(formData, "round-deleted");
}

// ---------- bookings ----------

/**
 * ย้าย / สลับกลุ่มเรียน: "round:<id>" moves the learner to a group with a free seat, "swap:<booking id>"
 * trades places with a learner of another group. Classes already attended stay where they were.
 * Everyone in both groups who has a member login is told in the app; the banner says who is left.
 */
export async function hh69MoveBooking(formData: FormData) {
  const { audit, clubId, db, userId } = await requireHh69Admin();
  const bookingId = getString(formData, "bookingId");
  const [kind, targetId] = getString(formData, "target").split(":");
  if (!isHh69Id(bookingId)) finish(formData, "booking-not-found");
  if (!isHh69Id(targetId) || !["round", "swap"].includes(kind)) finish(formData, "move-missing");

  const ids = kind === "swap" ? [bookingId, targetId] : [bookingId];
  const { data: rows, error: readError } = await db.from("bookings").select("id, ref, cohort_id, round_id").in("id", ids);
  if (readError) finish(formData, failure("move-failed", readError));
  const before = rows?.find((row) => row.id === bookingId);
  const other = rows?.find((row) => row.id === targetId);
  if (!before || (kind === "swap" && !other)) finish(formData, "booking-not-found");

  const targetRound = other ? other.round_id : targetId;
  const { data, error } = await db.rpc("move_booking", { swap_with: other?.id ?? null, target_booking: bookingId, target_round: targetRound });
  if (error) {
    logDbError("hh69.move_booking", error);
    finish(formData, failure("move-failed", error));
  }
  const result = String(data);
  if (result === "moved" || result === "swapped") {
    await recordAudit(audit, {
      action: "hh69_booking.moved",
      actorUserId: userId,
      after: { round_id: targetRound },
      before: { ref: before.ref, round_id: before.round_id },
      clubId,
      entityId: bookingId,
      entityType: "hh69.bookings",
      metadata: { cohort_id: before.cohort_id, source: "admin.enroll", swapped_with: other?.ref ?? null },
    });
    const notice = await notifyGroupChange(audit, db, {
      actorUserId: userId,
      cohortId: before.cohort_id,
      fromRoundId: before.round_id,
      movedBookingIds: ids,
      toRoundId: targetRound,
    });
    if (notice.state === "failed") finish(formData, `booking-${result}-untold`);
    if (notice.state === "sent") finish(formData, `booking-${result}:${notice.told}/${notice.total}`);
  }
  finish(formData, `booking-${result}`);
}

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
    metadata: { cohort_id: booking.cohort_id, ref: booking.ref, source: "admin.enroll" },
  });
  finish(formData, "booking-cancelled");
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
    metadata: { source: "admin.enroll", title: cohort.data.title },
  });
  finish(formData, `anonymized:${count}`);
}
