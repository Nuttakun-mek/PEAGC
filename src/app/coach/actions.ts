"use server";

import { redirectAfterAction as redirect } from "@/lib/navigation";

import { withStatus } from "@/lib/lessons/admin";
import { bangkokDate } from "@/lib/lessons/booking";
import { parseAwayDays } from "@/lib/lessons/coach-away";
import { coachOpenLimits, parseCoachOpenForm } from "@/lib/lessons/coach-open";
import { rpcErrorCode } from "@/lib/lessons/errors";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { hh69Session } from "@/lib/hh69/db";
import { createClient } from "@/lib/supabase/server";

// Coach portal actions. The RPCs check who may do what (the slot's coach from 30 minutes before
// the start, lesson staff any time) and write the audit rows; these actions only pass the form on.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const skillLevels = new Set(["beginner", "intermediate", "advanced"]);

function getString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

/** Back to the roster, at the learner's row. `coach` keeps a staff member's coach choice. */
function rosterUrl(formData: FormData, query: string, bookingId?: string) {
  const slotId = getString(formData, "slotId");
  if (!UUID.test(slotId)) return "/coach";
  const coach = getString(formData, "coach");
  const coachParam = UUID.test(coach) ? `&coach=${coach}` : "";
  return `/coach/slots/${slotId}?${query}${coachParam}${bookingId && UUID.test(bookingId) ? `#learner-${bookingId}` : ""}`;
}

function errorQuery(error: { code?: string; message: string }) {
  if (classifyDbError(error) === "schema-outdated") return "error=outdated";
  const code = rpcErrorCode(error.message);
  if (!code) logDbError("coach action", error);
  return `error=${code ?? "failed"}`;
}

async function requireSignedIn(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    const slotId = getString(formData, "slotId");
    redirect(`/login?next=${encodeURIComponent(UUID.test(slotId) ? `/coach/slots/${slotId}` : "/coach")}`);
  }
  return supabase;
}

/** One tap: มาเรียน (attended) / ขาด (no_show) / ล้าง (back to booked). */
export async function markLessonAttendance(formData: FormData) {
  const bookingId = getString(formData, "bookingId");
  const mark = getString(formData, "mark");

  if (!UUID.test(bookingId) || !["attended", "no_show", "undo"].includes(mark)) {
    redirect(rosterUrl(formData, "error=failed"));
  }

  const supabase = await requireSignedIn(formData);
  const { error } = await supabase.rpc("mark_lesson_attendance", {
    p_attended: mark === "attended" ? true : mark === "no_show" ? false : null,
    p_booking_id: bookingId,
  });

  if (error) {
    redirect(rosterUrl(formData, errorQuery(error), bookingId));
  }

  redirect(rosterUrl(formData, `status=attendance-${mark}`, bookingId));
}

/** Coach note after the lesson, optional new skill level and swing video link. */
export async function addLessonCoachNote(formData: FormData) {
  const bookingId = getString(formData, "bookingId");
  const note = getString(formData, "note");
  const skillLevel = getString(formData, "skillLevel");
  const videoUrl = getString(formData, "videoUrl");
  const visible = formData.get("visibleToMember") === "on";

  if (!UUID.test(bookingId)) {
    redirect(rosterUrl(formData, "error=failed"));
  }
  if (!note) {
    redirect(rosterUrl(formData, "error=NOTE_REQUIRED", bookingId));
  }
  if (note.length > 2000) {
    redirect(rosterUrl(formData, "error=note-too-long", bookingId));
  }
  if (skillLevel && !skillLevels.has(skillLevel)) {
    redirect(rosterUrl(formData, "error=INVALID_SKILL", bookingId));
  }
  if (videoUrl && !/^https?:\/\//i.test(videoUrl)) {
    redirect(rosterUrl(formData, "error=INVALID_URL", bookingId));
  }

  const supabase = await requireSignedIn(formData);
  const { error } = await supabase.rpc("add_lesson_coach_note", {
    p_booking_id: bookingId,
    p_note: note,
    p_skill_level: skillLevel || null,
    p_video_url: videoUrl || null,
    p_visible_to_member: visible,
  });

  if (error) {
    redirect(rosterUrl(formData, errorQuery(error), bookingId));
  }

  redirect(rosterUrl(formData, "status=note-saved", bookingId));
}

// ---------- leave / swap requests (lesson_coach_requests, migration 20261126090000) ----------

/** /coach with its calendar and open class, as a form names it. Null for anything else. */
function coachPage(formData: FormData) {
  const returnTo = getString(formData, "returnTo");
  return /^\/coach(\?[\w=&-]*)?$/.test(returnTo) ? returnTo : null;
}

/** Where a request form sends the coach back: the round, the open project class, or the request list on /coach. */
function requestUrl(formData: FormData, query: string) {
  const page = getString(formData, "from") === "class" ? coachPage(formData) : null;
  if (page) return `${page}${page.includes("?") ? "&" : "?"}${query}`;
  const slotId = getString(formData, "slotId");
  if (getString(formData, "from") === "list" || !UUID.test(slotId)) return `/coach?${query}#requests`;
  return `/coach/slots/${slotId}?${query}#coach-request`;
}

/** "ขอลา" (reason required) or "ขอให้ผู้สอนคนอื่นสอนแทน" (other coach required); staff approve later. */
export async function requestCoachChange(formData: FormData) {
  const slotId = getString(formData, "slotId");
  const sessionId = getString(formData, "sessionId");
  const kind = getString(formData, "kind");
  const targetCoachId = getString(formData, "targetCoachId");
  const reason = getString(formData, "reason");

  if (!UUID.test(sessionId || slotId)) redirect("/coach?error=failed");
  if (kind !== "leave" && kind !== "swap") redirect(requestUrl(formData, "error=INVALID_KIND"));
  if (kind === "swap" && !UUID.test(targetCoachId)) redirect(requestUrl(formData, "error=COACH_REQUIRED"));
  if (kind === "leave" && !reason) redirect(requestUrl(formData, "error=NOTE_REQUIRED"));
  if (reason.length > 500) redirect(requestUrl(formData, "error=TEXT_TOO_LONG"));

  const supabase = await requireSignedIn(formData);
  const request = { p_kind: kind, p_reason: reason || null, p_target_coach_id: kind === "swap" ? targetCoachId : null };
  // A project class (schema hh69) or one of the club's own rounds.
  const { error } = sessionId
    ? await supabase.rpc("request_class_coach_change", { ...request, p_session_id: sessionId })
    : await supabase.rpc("request_lesson_coach_change", { ...request, p_slot_id: slotId });

  if (error) {
    redirect(requestUrl(formData, errorQuery(error)));
  }

  redirect(requestUrl(formData, "status=coach-request-sent"));
}

/** The coach takes back a request that is still waiting. */
export async function cancelCoachRequest(formData: FormData) {
  const requestId = getString(formData, "requestId");
  if (!UUID.test(requestId)) redirect(requestUrl(formData, "error=NO_REQUEST"));

  const supabase = await requireSignedIn(formData);
  const { error } = await supabase.rpc("cancel_lesson_coach_request", { p_request_id: requestId });

  if (error) {
    redirect(requestUrl(formData, errorQuery(error)));
  }

  redirect(requestUrl(formData, "status=coach-request-cancelled"));
}

/** Pair lessons (hh69): มา / สาย / ขาด for a learner in one of the coach's sessions. hh69.mark_attendance checks the caller. */
export async function hh69CoachMarkAttendance(formData: FormData) {
  const seatId = getString(formData, "seatId");
  const mark = getString(formData, "mark");
  const coach = getString(formData, "coach");
  // From "วันนี้ใครเรียน" the form names its day; from the calendar's class panel it names the page to return to.
  const day = getString(formData, "day");
  const page =
    coachPage(formData) ??
    `/coach?${new URLSearchParams({ ...(UUID.test(coach) ? { coach } : {}), ...(/^\d{4}-\d{2}-\d{2}$/.test(day) ? { day } : {}) }).toString()}#all-classes`;
  const back = (status: string) => withStatus(page, `hh69-${status}`);
  if (!UUID.test(seatId) || !["attended", "late", "absent"].includes(mark)) redirect(back("invalid"));
  await requireSignedIn(formData);
  const { data, error } = await (await hh69Session()).rpc("mark_attendance", { new_status: mark, target_seat: seatId });
  if (error) logDbError("hh69.mark_attendance (coach)", error);
  redirect(back(error ? "failed" : String(data)));
}

/** What the learner worked on in one class; an empty text removes it. hh69.save_class_note checks the caller and the time. */
export async function hh69SaveClassNote(formData: FormData) {
  const seatId = getString(formData, "seatId");
  const back = (status: string) => withStatus(coachPage(formData) ?? "/coach", `hh69-${status}`);
  if (!UUID.test(seatId)) redirect(back("invalid"));
  await requireSignedIn(formData);
  const { data, error } = await (await hh69Session()).rpc("save_class_note", { body: getString(formData, "note"), show_learner: formData.get("shown") === "on", target_seat: seatId });
  if (error) logDbError("hh69.save_class_note", error);
  redirect(back(error ? "failed" : String(data)));
}

// ---------- วันที่ไม่ว่าง (lesson_coach_away, migration 20261223100000) ----------

/** Back to the away list on /coach; `coach` keeps the instructor a staff member is looking at. */
function awayUrl(formData: FormData, query: string) {
  const coach = getString(formData, "coach");
  const params = new URLSearchParams(query);
  if (UUID.test(coach)) params.set("coach", coach);
  return `/coach?${params.toString()}#away`;
}

/** Days the instructor cannot teach (one day, or from-to), with an optional reason. add_coach_away checks the caller. */
export async function addCoachAway(formData: FormData) {
  const coach = getString(formData, "coach");
  const reason = getString(formData, "reason");
  const days = parseAwayDays(getString(formData, "from"), getString(formData, "to"), bangkokDate());
  if ("error" in days) redirect(awayUrl(formData, `error=${days.error}`));
  if (reason.length > 500) redirect(awayUrl(formData, "error=TEXT_TOO_LONG"));

  const supabase = await requireSignedIn(formData);
  const { data, error } = await supabase.rpc("add_coach_away", {
    p_coach_id: UUID.test(coach) ? coach : null,
    p_from: days.from,
    p_reason: reason || null,
    p_to: days.to,
  });
  if (error) redirect(awayUrl(formData, errorQuery(error)));
  const classes = Number((data as { classes?: number } | null)?.classes ?? 0);
  redirect(awayUrl(formData, `status=${classes > 0 ? "away-added-clash" : "away-added"}`));
}

/** Takes days back (the instructor while they are still to come; staff any time). */
export async function removeCoachAway(formData: FormData) {
  const awayId = getString(formData, "awayId");
  if (!UUID.test(awayId)) redirect(awayUrl(formData, "error=NO_AWAY"));
  const supabase = await requireSignedIn(formData);
  const { error } = await supabase.rpc("remove_coach_away", { p_id: awayId });
  if (error) redirect(awayUrl(formData, errorQuery(error)));
  redirect(awayUrl(formData, "status=away-removed"));
}

// ---------- เปิดรอบสอนเอง ----------

function openUrl(query: string) {
  return `/coach?${query}#open`;
}

/**
 * The instructor opens a round for themselves: a club round members book (coach_open_lesson_slot)
 * or a make-up class of a project learners take with their credit (coach_open_project_class). The
 * database checks the switches and every clash.
 */
export async function openCoachSlot(formData: FormData) {
  const supabase = await requireSignedIn(formData);
  const form = Object.fromEntries(["target", "programId", "date", "start", "end", "capacity", "venueId", "bayLabel", "note"].map((key) => [key, getString(formData, key)]));
  const nowTime = new Date(Date.now() + 7 * 3600_000).toISOString().slice(11, 16);
  // The form is checked again by the database with the club's real limits; here only the shape.
  const parsed = parseCoachOpenForm(form, { daysAhead: coachOpenLimits.daysAhead.max, maxSeats: coachOpenLimits.maxSeats.max }, bangkokDate(), nowTime);
  if ("error" in parsed) redirect(openUrl(`error=${parsed.error}`));
  const input = parsed.value;

  if (input.target.kind === "project") {
    // A project class has a free-text place: the venue's name (and bay), then the note.
    let place: string | null = null;
    if (input.venueId) {
      const { data: venue } = await supabase.from("lesson_venues").select("name").eq("id", input.venueId).maybeSingle();
      if (!venue) redirect(openUrl("error=NO_VENUE"));
      place = `${venue.name}${input.bayLabel ? ` · ช่อง ${input.bayLabel}` : ""}`;
    }
    if (input.note) place = place ? `${place} · ${input.note}` : input.note;
    const { data, error } = await supabase.rpc("coach_open_project_class", {
      p_date: input.date,
      p_end: input.end,
      p_place: place,
      p_seats: input.capacity,
      p_start: input.start,
      target_cohort: input.target.cohortId,
    });
    if (error) redirect(openUrl(errorQuery(error)));
    const told = Number((data as { told?: number } | null)?.told ?? 0);
    redirect(openUrl(`status=${told > 0 ? "class-opened-told" : "class-opened"}`));
  }

  const { data, error } = await supabase.rpc("coach_open_lesson_slot", {
    p_bay_label: input.bayLabel,
    p_capacity: input.capacity,
    p_date: input.date,
    p_end: input.end,
    p_note: input.note,
    p_program_id: input.target.programId,
    p_start: input.start,
    p_venue_id: input.venueId,
  });
  if (error) redirect(openUrl(errorQuery(error)));
  const id = (data as { id?: string } | null)?.id;
  redirect(`/coach?status=slot-opened${id ? `&opened=${id}` : ""}#open`);
}

/** Takes back a make-up class the instructor opened, while nobody is in it. */
export async function removeCoachClass(formData: FormData) {
  const sessionId = getString(formData, "sessionId");
  if (!UUID.test(sessionId)) redirect(openUrl("error=NO_SESSION"));
  const supabase = await requireSignedIn(formData);
  const { error } = await supabase.rpc("coach_remove_project_class", { target_session: sessionId });
  if (error) redirect(openUrl(errorQuery(error)));
  redirect(openUrl("status=class-removed"));
}

/** Takes back a round the instructor opened, while nobody has booked it. */
export async function removeCoachSlot(formData: FormData) {
  const slotId = getString(formData, "slotId");
  if (!UUID.test(slotId)) redirect(openUrl("error=NO_SESSION"));
  const supabase = await requireSignedIn(formData);
  const { error } = await supabase.rpc("coach_remove_lesson_slot", { p_slot_id: slotId });
  if (error) redirect(openUrl(errorQuery(error)));
  redirect(openUrl("status=slot-removed"));
}
