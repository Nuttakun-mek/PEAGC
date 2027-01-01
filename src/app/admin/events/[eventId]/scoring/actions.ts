"use server";

import { refresh } from "next/cache";

import type { FormAnswer } from "@/components/use-form-answer";
import { requireStaffClub } from "@/lib/auth/staff";
import { auditEvent, requireEventStaff } from "@/lib/events/staff";
import { receiveUpload } from "@/lib/files/direct-receive";
import { readUploadSource } from "@/lib/files/direct-upload";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { isOcrConfigured, readScorecard } from "@/lib/ocr/claude";
import { interpretRow, matchRows } from "@/lib/ocr/notation";
import { checkCard, describeCheck } from "@/lib/ocr/validate";
import { forEachFew } from "@/lib/parallel";
import { loadScoringData, parseCardInputs, scoringRoles, verifiedPlayerInputs } from "@/lib/scoring/data";
import {
  type CompetitionRules,
  type Flight,
  type HandicapSource,
  type ScoringFormat,
  HOLES,
  computeLeaderboard,
  defaultPeoriaHoles,
  handicapSources,
  selectableFormats,
  validateRules,
} from "@/lib/scoring/engine";
import { parseScorerMode } from "@/lib/scoring/group-card";
import { PCC_MAX, PCC_MIN } from "@/lib/scoring/handicap";
import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError, failureStatus, logDbError } from "@/lib/supabase/errors";

import { scoringMessages } from "./messages";

function str(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function base(eventId: string) {
  return `/admin/events/${eventId}/scoring`;
}

function back(eventId: string, status: string, anchor = ""): never {
  redirect(`${base(eventId)}?status=${status}${anchor ? `#${anchor}` : ""}`);
}

/** Guard for changes that need nothing but the event. */
const requireScoringStaff = (eventId: string) => requireEventStaff(eventId, "scoring", scoringRoles);

/** Guard for changes that need the players, the rules or the cards. */
async function requireScorer(eventId: string) {
  if (!eventId) redirect("/admin/events");
  const staff = await requireStaffClub(scoringRoles, base(eventId));
  const data = await loadScoringData(staff.supabase, staff.clubId, eventId);
  if (!data.event) redirect("/admin/events?status=missing-event");
  return { ...staff, data };
}

type Scorer = Awaited<ReturnType<typeof requireScorer>>;

async function audit(scorer: Scorer, action: string, entityType: string, entityId: string | null, payload: Record<string, unknown>) {
  await scorer.supabase.from("audit_logs").insert({
    action,
    actor_user_id: scorer.userId,
    after_data: payload,
    club_id: scorer.clubId,
    entity_id: entityId,
    entity_type: entityType,
    metadata: { event_id: scorer.data.event!.id, source: "admin.scoring" },
  });
}

function requireCompetition(scorer: Scorer, eventId: string) {
  if (!scorer.data.competition || !scorer.data.rules) back(eventId, "no-competition", "setup");
  return { competition: scorer.data.competition, rules: scorer.data.rules };
}

// ---------- rules ----------

function parseFlights(text: string): Flight[] | null {
  const flights: Flight[] = [];
  for (const line of text.split(/\r?\n/).map((item) => item.trim()).filter(Boolean)) {
    const match = line.match(/^(.+?)\s*[:,]\s*(-?\d+(?:\.\d+)?)\s*[-–,]\s*(-?\d+(?:\.\d+)?)$/);
    if (!match) return null;
    flights.push({ maxHandicap: Number(match[3]), minHandicap: Number(match[2]), name: match[1].trim() });
  }
  return flights;
}

function optionalNumber(formData: FormData, key: string) {
  const value = str(formData, key);
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

/** "2, 4, 5 7" -> [2, 4, 5, 7] */
function parseHoleList(text: string) {
  return text
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map(Number);
}

type TeeRow = {
  course_id: string;
  course_rating: number | null;
  golf_courses: { name: string } | null;
  id: string;
  name: string;
  par: number[];
  slope_rating: number | null;
  stroke_index: number[];
};

/** Refusals answer in place, so nothing typed is lost; `field` gets the cursor. */
const refuse = (status: string, field?: string): FormAnswer => ({ field, message: scoringMessages[status] ?? scoringMessages["rules-failed"] });

/** The rules, and with the first save also whether the groups keep their own score. */
export async function saveCompetitionRules(_previous: FormAnswer, formData: FormData): Promise<FormAnswer> {
  const eventId = str(formData, "eventId");
  const staff = await requireScoringStaff(eventId);
  const flightBy = str(formData, "flightBy");
  const flights = flightBy === "handicap" ? parseFlights(str(formData, "flights")) : [];
  if (!flights || (flightBy === "handicap" && !flights.length)) return refuse("invalid-flights", "flights");

  const rawSource = str(formData, "handicapSource") as HandicapSource;
  const handicapSource: HandicapSource = handicapSources.includes(rawSource) ? rawSource : "club";
  const rawFormat = str(formData, "format") as ScoringFormat;
  const chosenFormat: ScoringFormat = [...selectableFormats, "system36"].includes(rawFormat) ? rawFormat : "stroke_net";
  // System 36 and Double Peoria are net stroke play with a handicap worked out from the card.
  const format: ScoringFormat =
    handicapSource === "system36" ? "system36" : handicapSource === "double_peoria" || chosenFormat === "system36" ? "stroke_net" : chosenFormat;

  // A tee from the course list supplies pars, SI and ratings; otherwise the typed grid is used.
  const teeId = str(formData, "courseTeeId");
  const [existing, teeResult] = await Promise.all([
    staff.supabase.from("competitions").select("id, name, rules, status").eq("event_id", eventId).maybeSingle(),
    teeId
      ? staff.supabase
          .from("golf_course_tees")
          .select("id, course_id, name, course_rating, slope_rating, par, stroke_index, golf_courses(name)")
          .eq("club_id", staff.clubId)
          .eq("id", teeId)
          .maybeSingle()
      : null,
  ]);
  if (existing.error || teeResult?.error) {
    logDbError("scoring.rules load", existing.error ?? teeResult?.error);
    return refuse(failureStatus("rules-failed", existing.error ?? teeResult?.error));
  }
  if (teeId && !teeResult?.data) return refuse("tee-missing", "courseTeeId");
  const tee = (teeResult?.data ?? null) as unknown as TeeRow | null;

  const pars = tee ? tee.par.map(Number) : Array.from({ length: HOLES }, (_, i) => Number(str(formData, `par${i + 1}`)));
  const strokeIndex = tee ? tee.stroke_index.map(Number) : Array.from({ length: HOLES }, (_, i) => Number(str(formData, `si${i + 1}`)));
  const courseRating = tee ? (tee.course_rating === null ? null : Number(tee.course_rating)) : optionalNumber(formData, "courseRating");
  const slopeRating = tee ? tee.slope_rating : optionalNumber(formData, "slopeRating");
  const missing = (rating: number | null, other: number | null) => Number.isNaN(rating) || (rating === null && other !== null);
  if (missing(courseRating, slopeRating)) return refuse("invalid-rating", "courseRating");
  if (missing(slopeRating, courseRating)) return refuse("invalid-rating", "slopeRating");
  const peoriaText = str(formData, "peoriaHoles");

  const rules: CompetitionRules = {
    countback: formData.get("countback") === "on",
    courseId: tee?.course_id ?? null,
    courseName: tee?.golf_courses?.name ?? null,
    courseRating,
    courseTeeId: tee?.id ?? null,
    divisions: staff.event.entry_divisions ?? [],
    flightBy: flightBy === "division" ? "division" : "handicap",
    flights,
    format,
    handicapAllowance: Number(str(formData, "allowance") || 100),
    handicapSource,
    pars,
    peoriaHoles: peoriaText ? parseHoleList(peoriaText) : defaultPeoriaHoles(pars),
    peoriaMaxHandicap: optionalNumber(formData, "peoriaMax") ?? 36,
    slopeRating,
    strokeIndex,
    teeName: tee?.name ?? null,
  };
  const errors = validateRules(rules);
  if (errors.some((error) => error.startsWith("Double Peoria") || error.startsWith("แต้มต่อสูงสุด"))) return refuse("invalid-peoria", "peoriaHoles");
  if (errors.some((error) => error.startsWith("Course rating") || error.startsWith("Slope"))) return refuse("invalid-rating", "courseRating");
  if (errors.some((error) => error.startsWith("ไฟลท์"))) return refuse("invalid-flights", "flights");
  if (errors.length) return refuse("invalid-rules");

  const before = existing.data;
  const payload = { name: str(formData, "name") || staff.event.name, rules, updated_by: staff.userId };
  const { data: saved, error } = before
    ? await staff.supabase
        .from("competitions")
        // Rules are what a competition waits for: from here on it is scored.
        .update(before.status === "setup" ? { ...payload, status: "scoring" } : payload)
        .eq("id", before.id)
        .select("id")
        .single()
    : await staff.supabase
        .from("competitions")
        .insert({ ...payload, club_id: staff.clubId, created_by: staff.userId, event_id: eventId, player_scoring: formData.get("playerScoring") === "on", status: "scoring" })
        .select("id")
        .single();
  if (error || !saved) {
    logDbError("scoring.rules save", error);
    return refuse(failureStatus("rules-failed", error));
  }
  await auditEvent(staff, before ? "competition.rules_updated" : "competition.created", "competitions", saved.id, { after: { rules }, before: before && { rules: before.rules } });

  // The event's default tee follows the competition's tee: per-player tees are checked against
  // the event's course. Service role: scoring officers cannot edit events; checked above.
  if (tee && staff.event.course_tee_id !== tee.id) {
    const { error: teeError } = await createAdminClient()
      .from("events")
      .update({ course_id: null, course_tee_id: tee.id, updated_by: staff.userId })
      .eq("club_id", staff.clubId)
      .eq("id", eventId);
    if (teeError) logDbError("scoring.rules event tee", teeError);
    else await auditEvent(staff, "event.default_tee_synced", "events", eventId, { after: { course_tee_id: tee.id }, before: { course_tee_id: staff.event.course_tee_id } });
  }
  back(eventId, before ? "rules-saved" : "rules-created", before ? "setup" : "");
}

// ---------- playing conditions (PCC) ----------

export async function savePlayingConditions(formData: FormData) {
  const eventId = str(formData, "eventId");
  const scorer = await requireScorer(eventId);
  const { competition } = requireCompetition(scorer, eventId);
  const value = Number(str(formData, "pcc"));
  if (!Number.isInteger(value) || value < PCC_MIN || value > PCC_MAX) back(eventId, "invalid-pcc", "handicaps");
  if (!scorer.data.golfRound3) back(eventId, "db-outdated", "handicaps");

  const { error } = await scorer.supabase
    .from("competitions")
    .update({ pcc: value, updated_by: scorer.userId })
    .eq("id", competition.id)
    .eq("club_id", scorer.clubId);
  if (error) {
    logDbError("scoring.pcc", error);
    back(eventId, classifyDbError(error) === "schema-outdated" ? "db-outdated" : "pcc-failed", "handicaps");
  }
  await scorer.supabase.from("audit_logs").insert({
    action: "competition.pcc_set",
    actor_user_id: scorer.userId,
    after_data: { pcc: value },
    before_data: { pcc: scorer.data.pcc },
    club_id: scorer.clubId,
    entity_id: competition.id,
    entity_type: "competitions",
    metadata: { event_id: eventId, source: "admin.scoring" },
  });
  back(eventId, "pcc-saved", "handicaps");
}

// ---------- manual entry & verification ----------

async function insertEntry(
  scorer: Scorer,
  competitionId: string,
  registrationId: string,
  card: { pickups: boolean[]; strokes: (number | null)[] },
  source: "manual" | "ocr",
  extra: { note?: string | null; ocrJobId?: string | null } = {},
) {
  return scorer.supabase
    .from("score_entries")
    .insert({
      club_id: scorer.clubId,
      competition_id: competitionId,
      created_by: scorer.userId,
      event_registration_id: registrationId,
      note: extra.note ?? null,
      ocr_job_id: extra.ocrJobId ?? null,
      pickups: card.pickups,
      source,
      strokes: card.strokes,
    })
    .select("id")
    .single();
}

async function markVerified(scorer: Scorer, competitionId: string, registrationId: string, entryId: string) {
  return scorer.supabase.from("verified_scores").upsert(
    {
      club_id: scorer.clubId,
      competition_id: competitionId,
      event_registration_id: registrationId,
      score_entry_id: entryId,
      verified_at: new Date().toISOString(),
      verified_by: scorer.userId,
    },
    { onConflict: "competition_id,event_registration_id" },
  );
}

export async function saveScoreEntry(formData: FormData) {
  const eventId = str(formData, "eventId");
  const registrationId = str(formData, "registrationId");
  const scorer = await requireScorer(eventId);
  const { competition } = requireCompetition(scorer, eventId);
  if (!scorer.data.players.some((player) => player.registrationId === registrationId)) back(eventId, "missing-player", "cards");

  const card = parseCardInputs(Array.from({ length: HOLES }, (_, i) => str(formData, `h${i + 1}`)));
  if (card.invalid) back(eventId, "invalid-strokes", `card-${registrationId}`);
  if (card.strokes.every((value) => value === null) && !card.pickups.some(Boolean)) back(eventId, "empty-card", `card-${registrationId}`);

  const { data: entry, error } = await insertEntry(scorer, competition.id, registrationId, card, "manual", { note: str(formData, "note") || null });
  if (error || !entry) back(eventId, "entry-failed", `card-${registrationId}`);

  const verifyNow = formData.get("verifyNow") === "on";
  if (verifyNow) {
    const { error: verifyError } = await markVerified(scorer, competition.id, registrationId, entry.id);
    if (verifyError) back(eventId, "verify-failed", `card-${registrationId}`);
  }

  await audit(scorer, verifyNow ? "score.entered_and_verified" : "score.entered", "score_entries", entry.id, {
    registration_id: registrationId,
    source: "manual",
    strokes: card.strokes,
  });
  // To the top of the list: the cards still waiting for something stand first there.
  back(eventId, verifyNow ? "entry-verified" : "entry-saved", "cards");
}

export async function verifyScoreEntry(formData: FormData) {
  const eventId = str(formData, "eventId");
  const entryId = str(formData, "entryId");
  const scorer = await requireScorer(eventId);
  const { competition } = requireCompetition(scorer, eventId);
  const entry = scorer.data.entryById.get(entryId);
  if (!entry) back(eventId, "missing-entry", "cards");

  const previous = scorer.data.verified.get(entry.event_registration_id) ?? null;
  const { error } = await markVerified(scorer, competition.id, entry.event_registration_id, entry.id);
  if (error) back(eventId, "verify-failed", `card-${entry.event_registration_id}`);

  await audit(scorer, "score.verified", "verified_scores", entry.id, {
    previous_entry_id: previous,
    registration_id: entry.event_registration_id,
  });
  back(eventId, "entry-verified", "cards");
}

// ---------- OCR ----------

export async function uploadScorecard(formData: FormData) {
  const eventId = str(formData, "eventId");
  const scorer = await requireScorer(eventId);
  const { competition, rules } = requireCompetition(scorer, eventId);
  // The photo in the form, or a ticket for one the browser uploaded straight to storage (big files).
  const source = readUploadSource(formData, "photo");
  if (!source) back(eventId, "photo-missing", "ocr");

  // 1) keep the photo first, so it is preserved even if reading fails. Type from magic bytes,
  //    10 MB limit, sha256; stored at {club id}/{yyyy}/{mm}/{uuid}.{ext} in the private bucket.
  const admin = createAdminClient();
  const received = await receiveUpload(admin, source, { clubId: scorer.clubId, target: "scorecard", userId: scorer.userId });
  if (!received.ok) {
    back(eventId, received.problem === "too-large" ? "photo-too-large" : received.problem === "upload-missing" ? "photo-upload-failed" : "photo-invalid", "ocr");
  }
  const mediaType = received.file.mime as "image/jpeg" | "image/png" | "image/webp";
  const bytes = Buffer.from(received.file.bytes);
  const stored = await received.store({ category: "scorecard_photo", clubId: scorer.clubId, pathCategory: scorer.clubId, userId: scorer.userId });
  if (!stored.ok) back(eventId, "photo-upload-failed", "ocr");
  const fileRow = { id: stored.stored.fileId };
  const objectPath = stored.stored.objectPath;

  const { data: job, error: jobError } = await admin
    .from("scorecard_ocr_jobs")
    .insert({
      club_id: scorer.clubId,
      competition_id: competition.id,
      created_by: scorer.userId,
      file_id: fileRow.id,
      status: isOcrConfigured() ? "processing" : "needs_review",
      error: isOcrConfigured() ? null : "OCR_NOT_CONFIGURED",
    })
    .select("id")
    .single();
  if (jobError || !job) back(eventId, "photo-upload-failed", "ocr");

  await audit(scorer, "scorecard.uploaded", "scorecard_ocr_jobs", job.id, { file_id: fileRow.id, object_path: objectPath });

  // 2) read it (skipped when no API key: the review board still shows the photo for manual entry)
  if (isOcrConfigured()) {
    try {
      const { model, reading, usage } = await readScorecard({ base64: bytes.toString("base64"), mediaType });
      const interpreted = reading.players.map((row) => ({
        name: row.name,
        nameConfidence: row.nameConfidence,
        printedTotals: row.totals ?? null,
        ...interpretRow(row, rules.pars, reading.notation),
      }));
      const matches = matchRows(
        reading.players.map((row) => row.name),
        scorer.data.players.map((player) => ({
          id: player.registrationId,
          names: [player.name, player.nickname, player.memberCode].filter((value): value is string => Boolean(value)),
        })),
      );
      await admin
        .from("scorecard_ocr_jobs")
        .update({
          extracted: {
            notes: reading.notes,
            printedPars: reading.printedPars,
            raw: reading.players,
            rows: interpreted.map((row, index) => ({ ...row, match: matches[index] })),
          },
          model,
          notation: reading.notation,
          status: "needs_review",
          usage,
        })
        .eq("id", job.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : "OCR_FAILED";
      console.error("[ocr] scorecard read failed:", message);
      await admin
        .from("scorecard_ocr_jobs")
        .update({ error: message.slice(0, 500), status: "failed" })
        .eq("id", job.id);
    }
  }

  redirect(`${base(eventId)}/ocr/${job.id}`);
}

export async function confirmOcrJob(formData: FormData) {
  const eventId = str(formData, "eventId");
  const jobId = str(formData, "jobId");
  const rowCount = Math.min(12, Math.max(0, Number(str(formData, "rowCount")) || 0));
  const scorer = await requireScorer(eventId);
  const { competition } = requireCompetition(scorer, eventId);
  const verifyNow = formData.get("verifyNow") === "on";
  const reviewPath = `${base(eventId)}/ocr/${jobId}`;

  const { data: job } = await scorer.supabase
    .from("scorecard_ocr_jobs")
    .select("id, status, extracted")
    .eq("id", jobId)
    .eq("competition_id", competition.id)
    .maybeSingle();
  if (!job || job.status === "confirmed" || job.status === "discarded") redirect(`${reviewPath}?status=job-closed`);

  const suggested = ((job.extracted as { rows?: { cells: { strokes: number | null }[] }[] } | null)?.rows ?? []);
  const acceptIssues = formData.get("acceptIssues") === "on";
  const seen = new Set<string>();
  const rows: {
    card: ReturnType<typeof parseCardInputs>;
    confirmMarker: boolean;
    confirmPlayer: boolean;
    corrected: number;
    note: string;
    registrationId: string;
  }[] = [];

  for (let r = 0; r < rowCount; r += 1) {
    const registrationId = str(formData, `player${r}`);
    if (!registrationId) continue; // row skipped by the reviewer
    if (seen.has(registrationId)) redirect(`${reviewPath}?status=duplicate-player`);
    if (!scorer.data.players.some((player) => player.registrationId === registrationId)) redirect(`${reviewPath}?status=missing-player`);
    seen.add(registrationId);
    const typed = Array.from({ length: HOLES }, (_, i) => str(formData, `r${r}h${i + 1}`));
    const card = parseCardInputs(typed);
    if (card.invalid) redirect(`${reviewPath}?status=invalid-strokes`);
    // Fixed rules (audit step 4): every hole 1-15 or X, sums equal OUT / IN / TOTAL on the card.
    const check = checkCard(typed, { in: str(formData, `r${r}in`), out: str(formData, `r${r}out`), total: str(formData, `r${r}total`) });
    if (!check.ok && !acceptIssues) redirect(`${reviewPath}?status=check-failed`);
    const corrected = card.strokes.filter((value, i) => value !== (suggested[r]?.cells[i]?.strokes ?? null)).length;
    const problems = describeCheck(check);
    rows.push({
      card,
      confirmMarker: formData.get(`r${r}marker`) === "on",
      confirmPlayer: formData.get(`r${r}player`) === "on",
      corrected,
      note: problems.length ? `บันทึกทั้งที่ไม่ผ่านการตรวจ: ${problems.slice(0, 4).join(" · ")}` : "ผลรวมตรงกับการ์ด",
      registrationId,
    });
  }
  if (!rows.length) redirect(`${reviewPath}?status=no-rows`);

  let confirmFailed = false;
  for (const row of rows) {
    const { data: entry, error } = await insertEntry(scorer, competition.id, row.registrationId, row.card, "ocr", { note: row.note, ocrJobId: jobId });
    if (error || !entry) redirect(`${reviewPath}?status=entry-failed`);
    if (verifyNow) {
      await markVerified(scorer, competition.id, row.registrationId, entry.id);
    } else {
      // Player first, then marker (recorded by staff on their behalf); both = verified.
      if (row.confirmPlayer || row.confirmMarker) {
        const player = await scorer.supabase.rpc("confirm_score_entry", { p_entry_id: entry.id, p_role: "player" });
        if (player.error) confirmFailed = true;
        if (!player.error && row.confirmMarker) {
          const marker = await scorer.supabase.rpc("confirm_score_entry", { p_entry_id: entry.id, p_role: "marker" });
          if (marker.error) confirmFailed = true;
        }
      }
    }
  }

  await scorer.supabase
    .from("scorecard_ocr_jobs")
    .update({ confirmed_at: new Date().toISOString(), confirmed_by: scorer.userId, status: "confirmed" })
    .eq("id", jobId);

  // corrections = cells the reviewer changed vs. what OCR suggested (OCR accuracy history)
  await audit(scorer, "scorecard.confirmed", "scorecard_ocr_jobs", jobId, {
    accepted_issues: acceptIssues,
    corrected_cells: rows.reduce((sum, row) => sum + row.corrected, 0),
    players: rows.map((row) => row.registrationId),
    verified: verifyNow,
  });
  back(eventId, confirmFailed ? "ocr-confirm-partial" : verifyNow ? "ocr-confirmed-verified" : "ocr-confirmed", "cards");
}

export async function discardOcrJob(formData: FormData) {
  const eventId = str(formData, "eventId");
  const jobId = str(formData, "jobId");
  const scorer = await requireScorer(eventId);
  const { competition } = requireCompetition(scorer, eventId);
  await scorer.supabase
    .from("scorecard_ocr_jobs")
    .update({ status: "discarded" })
    .eq("id", jobId)
    .eq("competition_id", competition.id)
    .neq("status", "confirmed");
  await audit(scorer, "scorecard.discarded", "scorecard_ocr_jobs", jobId, {});
  back(eventId, "ocr-discarded", "ocr");
}

// ---------- player / marker confirmation recorded by staff ----------

const confirmErrorStatus: Record<string, string> = {
  COMPETITION_LOCKED: "competition-locked",
  ENTRY_NOT_FOUND: "missing-entry",
  ENTRY_SUPERSEDED: "entry-superseded",
  NOT_ALLOWED: "permission-denied",
  PLAYER_NOT_CONFIRMED: "player-first",
};

export async function confirmEntryAsStaff(formData: FormData) {
  const eventId = str(formData, "eventId");
  const entryId = str(formData, "entryId");
  const role = str(formData, "role") === "marker" ? "marker" : "player";
  const scorer = await requireScorer(eventId);
  requireCompetition(scorer, eventId);
  const entry = scorer.data.entryById.get(entryId);
  if (!entry) back(eventId, "missing-entry", "cards");

  const { data, error } = await scorer.supabase.rpc("confirm_score_entry", { p_entry_id: entryId, p_role: role });
  if (error) {
    logDbError("scoring.confirm", error);
    const code = (error.message ?? "").match(/[A-Z_]{6,}/)?.[0];
    back(eventId, classifyDbError(error) === "schema-outdated" ? "db-outdated" : (code && confirmErrorStatus[code]) || "confirm-failed", `card-${entry.event_registration_id}`);
  }
  if ((data as { verified?: boolean } | null)?.verified) back(eventId, "entry-verified", "cards");
  back(eventId, role === "player" ? "player-confirmed" : "marker-confirmed", `card-${entry.event_registration_id}`);
}

// ---------- official handicap index (Handicap Index ทางการ) ----------

export async function setOfficialHandicap(formData: FormData) {
  const eventId = str(formData, "eventId");
  const memberId = str(formData, "memberId");
  const raw = str(formData, "officialIndex").replace(/^\+/, "-");
  const scorer = await requireScorer(eventId);
  if (!scorer.data.players.some((player) => player.memberId === memberId)) back(eventId, "missing-player", "handicaps");
  const value = raw ? Number(raw) : null;
  if (value !== null && (!Number.isFinite(value) || value < -10 || value > 54)) back(eventId, "invalid-official-index", "handicaps");

  const { error } = await scorer.supabase.rpc("set_official_handicap_index", { p_index: value, p_member_id: memberId });
  if (error) {
    logDbError("scoring.official_index", error);
    back(eventId, classifyDbError(error) === "schema-outdated" ? "db-outdated" : "official-index-failed", "handicaps");
  }
  back(eventId, "official-index-saved", "handicaps");
}

// ---------- publish ----------

export async function publishLeaderboard(formData: FormData) {
  const eventId = str(formData, "eventId");
  const scorer = await requireScorer(eventId);
  const { competition, rules } = requireCompetition(scorer, eventId);
  const inputs = verifiedPlayerInputs(scorer.data);
  if (!inputs.length) back(eventId, "nothing-verified", "leaderboard");

  const board = computeLeaderboard(rules, inputs);
  // Not from published_version: an attempt that stopped half-way has used up a number already.
  const { data: newest } = await scorer.supabase
    .from("leaderboard_snapshots")
    .select("version")
    .eq("competition_id", competition.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  const version = (newest?.version ?? 0) + 1;
  const publishedAt = new Date().toISOString();
  const { error: snapshotError } = await scorer.supabase.from("leaderboard_snapshots").insert({
    club_id: scorer.clubId,
    competition_id: competition.id,
    published_by: scorer.userId,
    rows: board,
    rule_version: competition.rule_version,
    version,
  });

  // The members' pages read their own result from the registration and the hole table.
  // Service role: scoring officers have no write access to registrations by design.
  const admin = createAdminClient();
  const problems = snapshotError ? [snapshotError] : [];
  if (!snapshotError) {
    await forEachFew(board.overall, async (row) => {
      const { error } = await admin
        .from("event_registrations")
        .update({
          flight: row.flight || null,
          gross_score: row.gross,
          handicap_used: row.handicapIndex,
          net_score: row.net,
          // Divisions are ranked apart, so "อันดับ 3" is the third of the division.
          overall_rank: rules.flightBy === "division" ? row.flightRank : row.rank,
          score_status: "published",
          scored_at: publishedAt,
          scored_by: scorer.userId,
          stableford_points: row.points,
        })
        .eq("id", row.id)
        .eq("club_id", scorer.clubId);
      if (error) problems.push(error);
    });

    const players = new Map(scorer.data.players.map((player) => [player.registrationId, player]));
    const holes = board.overall.flatMap((row) => {
      const player = players.get(row.id);
      const memberId = player?.memberId;
      if (!memberId) return [];
      const pars = player.tee?.pars ?? rules.pars;
      return row.strokes.flatMap((strokes, index) =>
        strokes === null
          ? []
          : [{
              club_id: scorer.clubId,
              created_by: scorer.userId,
              event_registration_id: row.id,
              hole_number: index + 1,
              member_id: memberId,
              par: pars[index],
              strokes,
              updated_by: scorer.userId,
            }],
      );
    });
    if (holes.length) {
      const { error } = await admin.from("golf_hole_scores").upsert(holes, { onConflict: "event_registration_id,hole_number" });
      if (error) problems.push(error);
    }
  }

  // Announced only when all of it is stored; pressing again does it all over.
  if (!problems.length) {
    const { error } = await scorer.supabase
      .from("competitions")
      .update({ published_at: publishedAt, published_by: scorer.userId, published_version: version, status: "published", updated_by: scorer.userId })
      .eq("id", competition.id);
    if (error) problems.push(error);
  }
  if (problems.length) {
    logDbError("scoring.publish", problems[0]);
    back(eventId, "publish-failed", "leaderboard");
  }
  await audit(scorer, "leaderboard.published", "competitions", competition.id, { players: inputs.length, rule_version: competition.rule_version, version });
  back(eventId, "published", "leaderboard");
}

// ---------- group scoring and live standings ----------

/** Staff switches: groups keep their own score, who types it, and whether the live standings show publicly. */
export async function saveLiveSettings(formData: FormData) {
  const eventId = str(formData, "eventId");
  const staff = await requireScoringStaff(eventId);
  const settings = {
    live_board_hidden: formData.get("boardHidden") === "on",
    player_scoring: formData.get("playerScoring") === "on",
    scorer_mode: parseScorerMode(formData.get("scorerMode")),
  };
  const { data, error } = await staff.supabase
    .from("competitions")
    .update({ ...settings, updated_by: staff.userId })
    .eq("event_id", eventId)
    .select("id")
    .maybeSingle();
  if (error) logDbError("scoring.live settings", error);
  if (error || !data) back(eventId, error ? failureStatus("live-failed", error) : "no-competition", "live");
  await auditEvent(staff, "competition.live_settings", "competitions", data.id, { after: settings });
  back(eventId, "live-saved", "live");
}

/** One link (QR) for every group that has none yet. */
export async function createScoreLinks(formData: FormData) {
  const eventId = str(formData, "eventId");
  const staff = await requireScoringStaff(eventId);
  const { data, error } = await staff.supabase.from("event_pairing_groups").select("id, group_no, event_score_links(enabled)").eq("event_id", eventId).order("group_no");
  if (error) logDbError("scoring.links groups", error);
  const missing = ((data ?? []) as unknown as { event_score_links: object | null; group_no: number; id: string }[]).filter((group) => !group.event_score_links);
  if (missing.length) {
    const { error: failed } = await staff.supabase.from("event_score_links").upsert(
      missing.map((group) => ({ club_id: staff.clubId, created_by: staff.userId, event_id: eventId, pairing_group_id: group.id })),
      { ignoreDuplicates: true, onConflict: "pairing_group_id" },
    );
    if (failed) {
      logDbError("scoring.links create", failed);
      back(eventId, failureStatus("link-failed", failed), "groups");
    }
    await auditEvent(staff, "score_link.created", "event_score_links", null, { after: { groups: missing.map((group) => group.group_no) } });
  }
  back(eventId, error ? failureStatus("link-failed", error) : "links-created", "groups");
}

const linkChanges = {
  /** A new address for the group; the old QR stops at once. */
  new: () => ({ action: "score_link.renewed", status: "link-changed", values: { enabled: true, sign_failures: 0, sign_locked_until: null, token: crypto.randomUUID() } }),
  off: () => ({ action: "score_link.switched_off", status: "link-off-saved", values: { enabled: false } }),
  on: () => ({ action: "score_link.switched_on", status: "link-on-saved", values: { enabled: true } }),
};

export async function changeScoreLink(formData: FormData) {
  const eventId = str(formData, "eventId");
  const groupId = str(formData, "groupId");
  const staff = await requireScoringStaff(eventId);
  const change = linkChanges[str(formData, "change") as keyof typeof linkChanges]?.();
  if (!change) back(eventId, "link-failed", "groups");
  const { data, error } = await staff.supabase
    .from("event_score_links")
    .update(change.values)
    .eq("event_id", eventId)
    .eq("pairing_group_id", groupId)
    .select("event_pairing_groups(group_no)")
    .maybeSingle();
  if (error) logDbError("scoring.link change", error);
  if (error || !data) back(eventId, failureStatus("link-failed", error), "groups");
  const groupNo = (data as unknown as { event_pairing_groups: { group_no: number } }).event_pairing_groups.group_no;
  // Never the address itself: whoever reads the log must not be able to open the group's page.
  await auditEvent(staff, change.action, "event_score_links", groupId, { metadata: { group_no: groupNo } });
  back(eventId, change.status, `group-${groupNo}`);
}

/** Who keeps score for one group (null = nobody in particular). Called by the picker, so it answers. */
export async function setGroupScorer(eventId: string, groupId: string, registrationId: string | null) {
  const staff = await requireScoringStaff(eventId);
  const { data, error } = await staff.supabase.rpc("set_group_scorer", { p_group: groupId, p_registration: registrationId });
  if (error) logDbError("scoring.scorer", error);
  refresh();
  return !error && data === "saved";
}

/** The group's finished cards at once: paper cards that were signed, or players without a phone number. */
export async function confirmGroupCards(formData: FormData) {
  const eventId = str(formData, "eventId");
  const groupId = str(formData, "groupId");
  const staff = await requireScoringStaff(eventId);
  const { data, error } = await staff.supabase.rpc("confirm_group_cards", { p_group: groupId });
  if (error) {
    logDbError("scoring.group cards", error);
    back(eventId, failureStatus("confirm-failed", error), "groups");
  }
  if (!data) back(eventId, "group-confirm-pending", "groups");
  await auditEvent(staff, "score.group_confirmed", "event_pairing_groups", groupId, { after: { cards: Number(data) } });
  back(eventId, "group-confirm-saved", "groups");
}
