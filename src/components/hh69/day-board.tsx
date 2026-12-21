import { ChevronLeft, ChevronRight, MapPin, UserRound } from "lucide-react";
import Link from "next/link";

import { hh69MarkDay } from "@/app/admin/enroll/session-actions";
import { hh69CoachMarkAttendance } from "@/app/coach/actions";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { formatThaiDateWithWeekday } from "@/lib/display";
import { hh69BangkokClock } from "@/lib/hh69/admin";
import { type DayClass, type DaySeat, type DayViewer, dayFree, daySummary } from "@/lib/hh69/day-board";
import { type Hh69ApplicantMember, hh69MemberState } from "@/lib/hh69/project-flow";
import type { WithCheckinMinutes } from "@/lib/hh69/learner-rules";
import { HH69_CHECKIN_MINUTES, hh69CanMarkAttendance, hh69CheckinText, hh69OffScheduleName } from "@/lib/hh69/session-plan";
import { lessonsAdminHref } from "@/lib/lessons/admin";
import { addDays } from "@/lib/lessons/booking";

const seatView = {
  absent: { label: "ขาด", tone: "danger" },
  attended: { label: "มาแล้ว", tone: "success" },
  booked: { label: "ยังไม่เช็กชื่อ", tone: "neutral" },
  cancelled: { label: "ยกเลิก", tone: "neutral" },
  late: { label: "มาสาย", tone: "warning" },
} as const;

const marks = [
  { key: "attended", label: "มา" },
  { key: "late", label: "สาย" },
  { key: "absent", label: "ขาด" },
] as const;

/** Previous day / next day around the day shown. */
export function DayNav({ day, href, today }: { day: string; href: (day: string) => string; today: string }) {
  return (
    <nav aria-label="เลือกวัน" className="flex flex-wrap items-center justify-between gap-2">
      <Link className={buttonClass("ghost", "sm")} href={href(addDays(day, -1))}>
        <ChevronLeft aria-hidden="true" className="size-4" />
        วันก่อน
      </Link>
      <p className="order-first w-full text-center text-base font-semibold text-ink sm:order-none sm:w-auto">
        {day === today ? "วันนี้ · " : ""}
        {formatThaiDateWithWeekday(day)}
        {day === today ? null : (
          <Link className="ml-3 text-sm font-semibold text-brand-600 underline-offset-4 hover:underline" href={href(today)}>
            กลับมาวันนี้
          </Link>
        )}
      </p>
      <Link className={buttonClass("ghost", "sm")} href={href(addDays(day, 1))}>
        วันถัดไป
        <ChevronRight aria-hidden="true" className="size-4" />
      </Link>
    </nav>
  );
}

/** On /coach: whose schedule is open (staff looking at one instructor), and whether a staff member is looking. */
type CoachPage = { coachId: string | null; staff: boolean };

function SeatRow({ canMark, coachPage, day, member, seat }: { canMark: boolean; coachPage?: CoachPage; day: string; member: ReturnType<typeof hh69MemberState> | null; seat: DaySeat }) {
  if (!seat.learner) return <li className="rounded-md bg-canvas px-3 py-2 text-sm text-ink-muted">ไม่ว่าง</li>;
  const view = seatView[seat.status ?? "booked"];
  return (
    <li className={`flex flex-wrap items-center justify-between gap-2 rounded-md px-3 py-2 text-sm ${seat.mine ? "bg-brand-50" : "bg-canvas"}`}>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium text-ink">
          {seat.learner} {seat.number ? <span className="tabular-nums">{seat.number}</span> : null}
          {seat.mine ? <span className="font-normal text-ink-muted"> (คุณ)</span> : null}
        </span>
        <StatusBadge tone={view.tone}>{seat.mine && seat.status === "booked" ? "จองแล้ว" : view.label}</StatusBadge>
        {member?.memberId ? (
          <Link className="underline-offset-4 hover:underline" href={`/admin/members/${member.memberId}`}>
            <StatusBadge tone={member.tone}>{member.label}</StatusBadge>
          </Link>
        ) : member ? (
          <StatusBadge tone={member.tone}>{member.label}</StatusBadge>
        ) : null}
      </span>
      {canMark && seat.id ? (
        <span className="flex gap-1.5">
          {marks.map((mark) => (
            <form action={coachPage ? hh69CoachMarkAttendance : hh69MarkDay} key={mark.key}>
              <input name="seatId" type="hidden" value={seat.id} />
              <input name="mark" type="hidden" value={mark.key} />
              {coachPage ? (
                <>
                  <input name="day" type="hidden" value={day} />
                  <input name="coach" type="hidden" value={coachPage.coachId ?? ""} />
                </>
              ) : (
                <input name="returnTo" type="hidden" value={lessonsAdminHref({ date: day, tab: "today" })} />
              )}
              <SubmitButton
                aria-label={`${mark.label}: ${seat.learner}`}
                aria-pressed={seat.status === mark.key}
                className={`${buttonClass(seat.status === mark.key ? "primary" : "secondary", "sm")} min-w-12`}
                pendingText="…"
              >
                {mark.label}
              </SubmitButton>
            </form>
          ))}
        </span>
      ) : null}
    </li>
  );
}

/**
 * Every project class of one day. The database already removed what the viewer may not see: a
 * learner's data holds other seats without a name (shown as "ไม่ว่าง"). Staff tick attendance for
 * every class, instructors for their own (`own`); hh69.mark_attendance checks it again.
 */
export function DayBoard({
  classes,
  coachPage,
  day,
  disabled = false,
  members,
  nowMs,
  viewer,
}: {
  classes: Array<DayClass & WithCheckinMinutes>;
  /** shown on /coach: ticks go back there */
  coachPage?: CoachPage;
  day: string;
  disabled?: boolean;
  /** staff: the club member behind each application, by booking id */
  members?: ReadonlyMap<string, Hh69ApplicantMember>;
  nowMs: number;
  viewer: DayViewer;
}) {
  if (!classes.length) return <p className="rounded-lg bg-canvas px-4 py-3 text-base text-ink-muted">ไม่มีคาบเรียนในวันนี้</p>;
  const total = daySummary(classes, nowMs);
  const memberOf = (seat: DaySeat) => (members && seat.booking_id ? hh69MemberState(members.get(seat.booking_id)) : null);
  const outside = new Set(members ? classes.flatMap((item) => item.seats).filter((seat) => seat.booking_id && !members.has(seat.booking_id)).map((seat) => seat.booking_id) : []).size;

  return (
    <div className="grid gap-3">
      {viewer === "student" ? null : (
        <p className="text-sm text-ink-muted">
          {total.classes} คาบ · ผู้เรียน {total.learners} คน · มาแล้ว {total.came} · ขาด {total.absent}
          {total.waiting ? <span className="font-semibold text-warning"> · รอเช็กชื่อ {total.waiting}</span> : null}
        </p>
      )}
      {outside ? (
        <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
          {outside} คนยังไม่สมัครสมาชิก จึงดูตารางของตนเองไม่ได้ และเปลี่ยนเวลาเรียนเองไม่ได้ ต้องให้เจ้าหน้าที่ย้ายให้
        </p>
      ) : null}
      <ul className="grid gap-3 md:grid-cols-2">
        {classes.map((item) => {
          const canMark = (viewer === "staff" || coachPage?.staff || (viewer === "coach" && item.own)) && !disabled && hh69CanMarkAttendance(item.starts_at, new Date(nowMs), item.checkin_open_minutes);
          const free = dayFree(item);
          return (
            <li className={`min-w-0 rounded-xl border bg-white p-4 ${item.own || item.seats.some((seat) => seat.mine) ? "border-brand-600" : "border-line"}`} key={item.id}>
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-h3 font-semibold tabular-nums text-ink">
                  {hh69BangkokClock(item.starts_at)}–{hh69BangkokClock(item.ends_at)}
                </span>
                {item.own ? <span className="text-sm font-semibold text-brand-600">คาบของฉัน</span> : null}
              </p>
              <p className="text-sm text-ink-muted">
                {item.project}
                {item.is_test ? " (ทดสอบ)" : ""} · {item.kind === "makeup" ? hh69OffScheduleName(item) : `ครั้งที่ ${item.session_index}${viewer === "student" ? "" : " ของกลุ่ม"}`}
              </p>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-muted">
                <span className="inline-flex items-center gap-1">
                  <UserRound aria-hidden="true" className="size-4 shrink-0" />
                  {item.coach || "ยังไม่ระบุผู้สอน"}
                </span>
                {item.location ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin aria-hidden="true" className="size-4 shrink-0" />
                    {item.location}
                  </span>
                ) : null}
              </p>
              <ul className="mt-3 grid gap-2">
                {item.seats.map((seat, index) => (
                  <SeatRow canMark={canMark} coachPage={coachPage} day={day} key={seat.id ?? index} member={memberOf(seat)} seat={seat} />
                ))}
                {free ? <li className="rounded-md border border-dashed border-line px-3 py-2 text-sm text-ink-muted">ว่าง {free} ที่</li> : null}
              </ul>
              {viewer === "staff" ? (
                <Link className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-600 underline-offset-4 hover:underline" href={lessonsAdminHref({ bypass: disabled, date: day, extra: { class: item.id } })}>
                  เบอร์โทรและสิทธิ์ชดเชย
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
      {viewer === "student" ? null : (
        <p className="text-sm text-ink-muted">
          {hh69CheckinText(classes.map((item) => item.checkin_open_minutes ?? HH69_CHECKIN_MINUTES))}
          {viewer === "coach" && !coachPage?.staff ? " เฉพาะคาบที่ขึ้นว่า \"คาบของฉัน\" ถ้าคาบที่สอนไม่ขึ้น ให้เจ้าหน้าที่เลือกผู้สอนประจำกลุ่ม" : ""}
        </p>
      )}
    </div>
  );
}
