"use server";

import { randomUUID } from "node:crypto";

import type { FormAnswer } from "@/components/use-form-answer";
import { recordAudit } from "@/lib/audit";
import { eventOperationRoles, getStaffClub } from "@/lib/auth/staff";
import type { FlightMode } from "@/lib/events/flights";
import { isPairable, isValidTime } from "@/lib/events/pairing";
import { type MoveAnswer, type SeatMove, checkMoves, planSeatWrites, seatsOf, undoMoves } from "@/lib/events/pairing-board";
import { loadPairingBoard } from "@/lib/events/pairing-board-load";
import { type DrawSettings, nextGroupSlot, planDraw } from "@/lib/events/pairing-draw";
import { auditEvent, backToEvent, eventAdminPath, requireEventStaff } from "@/lib/events/staff";
import { redirectAfterAction } from "@/lib/navigation";
import { dbFailureMessages, failureStatus, logDbError } from "@/lib/supabase/errors";
import type { createClient } from "@/lib/supabase/server";
import { anyCorruptedText } from "@/lib/text-integrity";

type Client = Awaited<ReturnType<typeof createClient>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (value: unknown) => typeof value === "string" && UUID.test(value);

function text(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

/** The posted value when it is one of `allowed`, else the first of them. */
function choice<T extends string>(formData: FormData, key: string, allowed: readonly T[]): T {
  return allowed.find((item) => item === text(formData, key)) ?? allowed[0];
}

// ---------- players ----------

/** One write per group. False when a write failed or somebody did not end up where they should. */
async function writeSeats(supabase: Client, userId: string, eventId: string, { fill, release }: ReturnType<typeof planSeatWrites>) {
  const put = async (groupId: string | null, playerIds: string[]) => {
    const { data, error } = await supabase
      .from("event_registrations")
      .update({ pairing_group_id: groupId, updated_by: userId })
      .eq("event_id", eventId)
      .in("id", playerIds)
      .select("pairing_group_id");
    if (error) logDbError("event_pairing.seats", error);
    return data?.length === playerIds.length && data.every((row) => row.pairing_group_id === groupId);
  };
  if (release.length && !(await put(null, release))) return false;
  return (await Promise.all(fill.map((item) => put(item.groupId, item.playerIds)))).every(Boolean);
}

/**
 * Every move on the board: one player, a swap, or many at once. Called by the board itself, so it
 * answers instead of redirecting and refreshes nothing: the screen already shows the move.
 */
export async function movePlayers(eventId: string, moves: SeatMove[]): Promise<MoveAnswer> {
  const valid =
    isId(eventId) &&
    Array.isArray(moves) &&
    moves.length > 0 &&
    moves.length <= 1000 &&
    new Set(moves.map((move) => move?.playerId)).size === moves.length &&
    moves.every((move) => isId(move.playerId) && [move.from, move.to].every((id) => id === null || isId(id)));
  if (!valid) return { status: "failed" };

  const staff = await getStaffClub(eventOperationRoles);
  if (staff.status !== "ok") return { status: staff.status === "anonymous" ? "signed-out" : "forbidden" };
  const { clubId, supabase, userId } = staff;

  const [{ data: groupRows }, { data: playerRows }] = await Promise.all([
    supabase.from("event_pairing_groups").select("id, group_no, capacity").eq("club_id", clubId).eq("event_id", eventId),
    supabase.from("event_registrations").select("id, status, pairing_group_id").eq("club_id", clubId).eq("event_id", eventId).limit(1000),
  ]);
  if (!groupRows || !playerRows) return { status: "failed" };
  const groups = groupRows.map((row) => ({ capacity: row.capacity, id: row.id, no: row.group_no }));
  const seats = seatsOf(playerRows.filter((row) => isPairable(row.status)).map((row) => ({ groupId: row.pairing_group_id, id: row.id })));

  const problem = checkMoves(groups, seats, moves);
  if (problem) return problem;

  if (!(await writeSeats(supabase, userId, eventId, planSeatWrites(groups, seats, moves)))) {
    // Nobody may stay without a group because the second half of a swap failed: put them back.
    await writeSeats(supabase, userId, eventId, {
      fill: planSeatWrites(groups, {}, undoMoves(moves)).fill,
      release: moves.map((move) => move.playerId),
    });
    return { status: "failed" };
  }

  const numberOf = new Map(groups.map((group) => [group.id, group.no]));
  await recordAudit(supabase, {
    action: "event_pairing.board_saved",
    actorUserId: userId,
    after: { player_count: moves.length },
    clubId,
    entityId: eventId,
    entityType: "events",
    metadata: {
      event_id: eventId,
      moves: moves.map((move) => ({ from_group: numberOf.get(move.from ?? "") ?? null, registration_id: move.playerId, to_group: numberOf.get(move.to ?? "") ?? null })),
      source: "admin.event_ops",
    },
  });
  return { status: "saved" };
}

// ---------- the automatic draw ----------

export async function drawPairings(formData: FormData) {
  const eventId = text(formData, "eventId");
  const staff = await requireEventStaff(eventId, "pairing");
  const settings: DrawSettings = {
    firstTeeTime: text(formData, "firstTeeTime"),
    flights: choice<FlightMode>(formData, "flights", ["single", "thirds", "ranges"]),
    groupCount: Number(text(formData, "groupCount")),
    groupSize: Number(text(formData, "groupSize")),
    intervalMinutes: Number(text(formData, "intervalMinutes")),
    mix: choice<DrawSettings["mix"]>(formData, "mix", ["balanced", "handicap", "registration", "empty"]),
    separateDivisions: text(formData, "separateDivisions") === "on",
    start: choice<DrawSettings["start"]>(formData, "start", ["one_tee", "two_tees", "shotgun"]),
  };
  const paidOnly = text(formData, "paidOnly") === "on";

  const board = await loadPairingBoard(staff.supabase, staff.clubId, eventId);
  if (!board || board.error) backToEvent(eventId, "pairing", "groups-failed", "draw");
  const plan = planDraw(
    board.players.filter((player) => !paidOnly || !player.unpaid),
    settings,
    { divisions: board.event.divisions, ranges: board.ranges },
  );
  if ("error" in plan) backToEvent(eventId, "pairing", plan.error, "draw");

  // Group 1 stays group 1: its row is used again, so a scoring link (QR) that was handed out still
  // opens it. Both lists ascend, so a number is always free by the time a row takes it.
  const rows = plan.groups.map((group, index) => ({
    capacity: group.capacity,
    club_id: staff.clubId,
    created_by: staff.userId,
    event_id: eventId,
    flight: group.flight,
    group_no: group.group_no,
    id: board.groups[index]?.id ?? randomUUID(),
    note: null,
    start_hole: group.start_hole,
    tee_time: group.tee_time,
    updated_by: staff.userId,
  }));
  const extra = board.groups.slice(rows.length).map((group) => group.id);
  const { error } = await staff.supabase.from("event_pairing_groups").upsert(rows);
  const { error: deleteError } = error || !extra.length ? { error } : await staff.supabase.from("event_pairing_groups").delete().eq("event_id", eventId).in("id", extra);
  if (deleteError) {
    logDbError("event_pairing.draw", deleteError);
    backToEvent(eventId, "pairing", failureStatus("groups-failed", deleteError), "draw");
  }

  const placeOf = new Map(plan.groups.flatMap((group, index) => group.playerIds.map((playerId) => [playerId, rows[index].id])));
  const seats = seatsOf(board.players.map((player) => ({ groupId: extra.includes(player.groupId ?? "") ? null : player.groupId, id: player.id })));
  const moves = board.players
    .map((player) => ({ from: seats[player.id], playerId: player.id, to: placeOf.get(player.id) ?? null }))
    .filter((move) => move.from !== move.to);
  const groups = rows.map((row) => ({ capacity: row.capacity, id: row.id, no: row.group_no }));
  const complete = await writeSeats(staff.supabase, staff.userId, eventId, planSeatWrites(groups, seats, moves));

  await auditEvent(staff, "event_pairing.auto_assigned", "events", eventId, {
    after: { group_count: rows.length, player_count: placeOf.size },
    metadata: { complete, paid_only: paidOnly, settings },
  });
  backToEvent(eventId, "pairing", complete ? "groups-drawn" : "groups-drawn-partial", "board");
}

// ---------- groups ----------

/** Adds one group that goes on the way the last ones do (some minutes later, or the next hole). */
export async function addGroup(formData: FormData) {
  const eventId = text(formData, "eventId");
  const staff = await requireEventStaff(eventId, "pairing");
  const { data } = await staff.supabase.from("event_pairing_groups").select("group_no, tee_time, start_hole, capacity").eq("event_id", eventId).order("group_no");
  const slot = nextGroupSlot(
    (data ?? []).map((row) => ({ startHole: row.start_hole, teeTime: row.tee_time?.slice(0, 5) ?? null })),
    staff.event.tee_off_time?.slice(0, 5) ?? null,
  );
  const last = data?.at(-1);
  const after = { capacity: last?.capacity ?? 4, group_no: (last?.group_no ?? 0) + 1, start_hole: slot.startHole, tee_time: slot.teeTime };
  const id = randomUUID();
  const { error } = await staff.supabase
    .from("event_pairing_groups")
    .insert({ ...after, club_id: staff.clubId, created_by: staff.userId, event_id: eventId, id, updated_by: staff.userId });
  if (error) {
    logDbError("event_pairing.add_group", error);
    backToEvent(eventId, "pairing", failureStatus("groups-failed", error), "board");
  }
  await auditEvent(staff, "event_pairing.groups_generated", "event_pairing_groups", id, { after });
  backToEvent(eventId, "pairing", "group-added", `group-${id}`);
}

/** Answers a refusal in place, so the panel keeps what was typed. */
export async function updateGroup(_previous: FormAnswer, formData: FormData): Promise<FormAnswer> {
  const eventId = text(formData, "eventId");
  const groupId = text(formData, "groupId");
  const staff = await requireEventStaff(eventId, "pairing");
  const after = {
    capacity: Number(text(formData, "capacity")),
    note: text(formData, "note").slice(0, 200) || null,
    start_hole: Number(text(formData, "startHole")),
    tee_time: text(formData, "teeTime") || null,
  };
  if (after.tee_time && !isValidTime(after.tee_time)) return { message: "เลือกเวลาออกตัวใหม่" };
  if (anyCorruptedText([after.note])) return { field: "note", message: "หมายเหตุภาษาไทยเสียหาย (แสดงเป็น ???) พิมพ์ใหม่ก่อนบันทึก" };

  const [{ data: before }, { count }] = await Promise.all([
    staff.supabase.from("event_pairing_groups").select("group_no, capacity, note, start_hole, tee_time").eq("event_id", eventId).eq("id", groupId).maybeSingle(),
    staff.supabase.from("event_registrations").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("pairing_group_id", groupId),
  ]);
  if (!before) backToEvent(eventId, "pairing", "group-not-found", "board");
  if (after.capacity < (count ?? 0)) return { field: "capacity", message: `ตอนนี้มีผู้เล่นในก๊วน ${count} คน ย้ายออกก่อน แล้วลดจำนวน` };

  const { error } = await staff.supabase.from("event_pairing_groups").update({ ...after, updated_by: staff.userId }).eq("event_id", eventId).eq("id", groupId);
  if (error) {
    logDbError("event_pairing.update_group", error);
    return { message: dbFailureMessages[failureStatus("", error)] ?? "บันทึกข้อมูลก๊วนไม่สำเร็จ ลองอีกครั้ง" };
  }
  await auditEvent(staff, "event_pairing.group_updated", "event_pairing_groups", groupId, { after, before, metadata: { group_no: before.group_no } });
  backToEvent(eventId, "pairing", "group-updated", `group-${groupId}`);
}

/** The players of the group stay in the field, without a group. Its scoring link ends with it. */
export async function deleteGroup(formData: FormData) {
  const eventId = text(formData, "eventId");
  const groupId = text(formData, "groupId");
  const staff = await requireEventStaff(eventId, "pairing");
  const { data, error } = await staff.supabase.from("event_pairing_groups").delete().eq("event_id", eventId).eq("id", groupId).select("group_no, tee_time, start_hole, capacity");
  if (error) logDbError("event_pairing.delete_group", error);
  if (!data?.length) backToEvent(eventId, "pairing", error ? failureStatus("group-delete-failed", error) : "group-not-found", "board");
  await auditEvent(staff, "event_pairing.group_deleted", "event_pairing_groups", groupId, { before: data[0] });
  backToEvent(eventId, "pairing", "group-deleted", "board");
}

// ---------- telling the players ----------

/** The database function writes the audit line and the notifications, and says how many were told. */
export async function publishPairings(formData: FormData) {
  const eventId = text(formData, "eventId");
  const on = text(formData, "publish") === "on";
  const staff = await requireEventStaff(eventId, "pairing");
  const { data: told, error } = await staff.supabase.rpc("publish_event_pairing", { p_event: eventId, p_on: on });
  if (error) logDbError("event_pairing.publish", error);
  if (error || told < 0) backToEvent(eventId, "pairing", error ? failureStatus("publish-failed", error) : "permission-denied", "publish");
  redirectAfterAction(`${eventAdminPath(eventId, "pairing", on ? "pairing-published" : "pairing-hidden")}&told=${told}#publish`);
}
