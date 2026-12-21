import { Users } from "lucide-react";

import { hh69CoachMarkAttendance } from "@/app/coach/actions";
import { MemberSection } from "@/components/member-section";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { hh69BangkokClock, hh69BangkokDate } from "@/lib/hh69/admin";
import { hh69Session } from "@/lib/hh69/db";
import { withoutEmptyNickname } from "@/lib/hh69/nickname";
import { type Hh69SeatStatus, hh69CanMarkAttendance, hh69OffScheduleName, hh69SeatLabels, hh69SessionResults } from "@/lib/hh69/session-plan";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

type Row = {
  capacity: number;
  cohort_title: string;
  ends_at: string;
  /** missing before migration 20261221100000 */
  is_extra?: boolean;
  kind: "makeup" | "regular";
  learner: string | null;
  location: string | null;
  min_to_run: number;
  seat_id: string | null;
  seat_status: Hh69SeatStatus | null;
  session_id: string;
  session_index: number | null;
  starts_at: string;
};

type Session = Omit<Row, "learner" | "seat_id" | "seat_status"> & { seats: Array<{ id: string; learner: string; status: Hh69SeatStatus }> };

const resultMessages: Record<string, string> = { ...hh69SessionResults, failed: "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };

/**
 * Coach portal: the coach's pair-lesson sessions (hh69) today and the next 7 days, with มา / สาย /
 * ขาด for each learner once the session is about to start. Hidden when the coach has none.
 */
export async function Hh69CoachSessions({ coachId, isBypass, status }: { coachId: string | null; isBypass: boolean; status?: string }) {
  if (isBypass) return null;
  const now = new Date();
  const from = new Date(now.getTime() - 12 * 60 * 60 * 1000).toISOString();
  const to = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await (await hh69Session()).rpc("coach_sessions", { from_at: from, target_coach: coachId, to_at: to });
  if (error) {
    // Before migration 20261219110000 (or without the hh69 schema) there is simply nothing to show.
    if (classifyDbError(error) !== "schema-outdated") logDbError("hh69.coach_sessions", error);
    return null;
  }

  const sessions = new Map<string, Session>();
  for (const row of (data ?? []) as Row[]) {
    const session = sessions.get(row.session_id) ?? { ...row, seats: [] };
    if (row.seat_id && row.seat_status && row.learner) session.seats.push({ id: row.seat_id, learner: withoutEmptyNickname(row.learner), status: row.seat_status });
    sessions.set(row.session_id, session);
  }
  const result = status?.startsWith("hh69-") ? status.slice(5) : null;
  if (!sessions.size && !result) return null;

  const days = new Map<string, Session[]>();
  for (const session of sessions.values()) {
    const day = hh69BangkokDate(session.starts_at) ?? session.starts_at.slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), session]);
  }

  return (
    <MemberSection className="scroll-mt-4" description="เช็คชื่อได้ตั้งแต่ 30 นาทีก่อนเริ่มคาบ" icon={Users} id="pair-lessons" title="คาบเรียนคู่ (คนละครึ่ง)">
      {result ? (
        <StatusBanner className="mb-3" tone={result === "marked" || result === "unchanged" ? "success" : "error"}>
          {resultMessages[result] ?? resultMessages.failed}
        </StatusBanner>
      ) : null}
      {sessions.size === 0 ? (
        <p className="text-base text-ink-muted">ไม่มีคาบเรียนคู่ในวันนี้และ 7 วันถัดไป</p>
      ) : (
        <div className="grid gap-5">
          {[...days.entries()].map(([day, list]) => (
            <section aria-label={formatThaiDateShort(day)} key={day}>
              <h3 className="mb-2 text-base font-semibold text-ink">{formatThaiDateShort(day)}</h3>
              <ul className="grid gap-3">
                {list.map((session) => {
                  const canMark = hh69CanMarkAttendance(session.starts_at, now);
                  return (
                    <li className="rounded-lg border border-line bg-white p-3" key={session.session_id}>
                      <p className="text-sm">
                        <span className="font-semibold tabular-nums text-ink">
                          {hh69BangkokClock(session.starts_at)}–{hh69BangkokClock(session.ends_at)}
                        </span>{" "}
                        <span className="text-ink-muted">
                          · {session.kind === "makeup" ? hh69OffScheduleName(session) : `ครั้งที่ ${session.session_index}`} · {session.cohort_title}
                          {session.location ? ` · ${session.location}` : ""}
                        </span>
                      </p>
                      {session.seats.length < session.min_to_run ? (
                        <p className="mt-1 text-sm font-medium text-warning">
                          ผู้เรียน {session.seats.length}/{session.capacity} คน ต้องมีอย่างน้อย {session.min_to_run} คนจึงเปิดสอน
                        </p>
                      ) : null}
                      <ul className="mt-2 grid gap-2">
                        {session.seats.map((seat) => (
                          <li className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-canvas px-3 py-2 text-sm" key={seat.id}>
                            <span className="font-medium text-ink">
                              {seat.learner} <span className="ml-1 text-xs text-ink-subtle">{hh69SeatLabels[seat.status]}</span>
                            </span>
                            {canMark ? (
                              <span className="flex gap-1.5">
                                {(["attended", "late", "absent"] as const).map((mark) => (
                                  <form action={hh69CoachMarkAttendance} key={mark}>
                                    <input name="seatId" type="hidden" value={seat.id} />
                                    <input name="mark" type="hidden" value={mark} />
                                    {coachId ? <input name="coach" type="hidden" value={coachId} /> : null}
                                    <SubmitButton
                                      aria-pressed={seat.status === mark}
                                      className={`${buttonClass(seat.status === mark ? "primary" : "secondary", "sm")} min-w-12`}
                                      pendingText="…"
                                    >
                                      {hh69SeatLabels[mark]}
                                    </SubmitButton>
                                  </form>
                                ))}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </MemberSection>
  );
}
