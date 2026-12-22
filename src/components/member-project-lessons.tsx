import { ArrowRightLeft, CalendarCheck2, Hourglass, MapPin, NotebookPen, UserRound } from "lucide-react";
import Link from "next/link";

import { MemberSection } from "@/components/member-section";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { hh69BangkokClock } from "@/lib/hh69/admin";
import { type MyProjectWithBoard, boardOpen, moveHref, waitRows } from "@/lib/hh69/class-board";
import type { MyProjectLesson } from "@/lib/hh69/project-flow";

const statusView: Record<string, { label: string; tone: "danger" | "info" | "success" | "warning" }> = {
  absent: { label: "ขาด", tone: "danger" },
  attended: { label: "มาเรียน", tone: "success" },
  booked: { label: "จองแล้ว", tone: "info" },
  late: { label: "มาสาย", tone: "warning" },
};

function when(lesson: MyProjectLesson) {
  return `${formatThaiDateShort(lesson.startsAt)} · ${hh69BangkokClock(lesson.startsAt)}–${hh69BangkokClock(lesson.endsAt)} น.`;
}

const name = (lesson: MyProjectLesson) => (lesson.extra ? "คาบพิเศษ" : lesson.number ? `ครั้งที่ ${lesson.number}${lesson.makeup ? " (คาบสำรอง)" : ""}` : "คาบที่ขาด");

/** The way to the learner's own board, and what they are waiting for. Nothing when the project leaves it to staff. */
function SelfService({ board, bypass, nowMs }: { board: MyProjectWithBoard["board"]; bypass: boolean; nowMs: number }) {
  if (!board || !boardOpen(board.rules)) return null;
  return (
    <div className="mt-3">
      {waitRows(board, nowMs).map((wait) => (
        <p className="mb-2 flex items-start gap-2 text-sm text-ink" key={wait.id}>
          <Hourglass aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            รอคิว {wait.title} · คิวที่ {wait.position}
          </span>
        </p>
      ))}
      <Link className={buttonClass("secondary", "md")} href={moveHref({ booking: board.booking_id, bypass })}>
        <ArrowRightLeft aria-hidden="true" className="size-4" />
        ย้ายหรือยกเลิกคาบเรียน
      </Link>
    </div>
  );
}

/** One timestamp per request (server component). */
function requestTime() {
  return Date.now();
}

/**
 * "คาบเรียนของฉัน": the member's classes in sign-up projects, straight from the project's own
 * sessions. Shown whether or not the club's booking module is open: these seats are already theirs.
 */
export function MemberProjectLessons({ bypass = false, projects }: { bypass?: boolean; projects: MyProjectWithBoard[] }) {
  if (!projects.length) return null;
  const now = requestTime();
  const allOpen = projects.every((project) => project.board && boardOpen(project.board.rules));
  return (
    <MemberSection icon={CalendarCheck2} id="project-lessons" title="คาบเรียนของฉัน">
      <ul className="grid gap-5">
        {projects.map((project) => {
          const next = project.upcoming[0];
          const noted = project.lessons.filter((lesson) => lesson.note).at(-1);
          return (
            <li className="min-w-0" key={project.bookingId}>
              <h3 className="text-base font-semibold text-ink">{project.title}</h3>
              <p className="text-sm text-ink-muted">
                เรียนแล้ว {project.attended} จาก {project.sessionCount} ครั้ง
                {project.absent ? ` · ขาด ${project.absent} ครั้ง` : ""}
                {project.lessons.length && project.remaining ? ` · ยังไม่ได้ลงคาบ ${project.remaining} ครั้ง` : ""}
              </p>
              {next ? (
                <div className="mt-3 rounded-lg bg-brand-50 px-4 py-3">
                  <p className="text-sm font-medium text-ink-muted">ครั้งถัดไป · {name(next)}</p>
                  <p className="text-h3 font-semibold tabular-nums text-ink">{when(next)}</p>
                  <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-muted">
                    {next.location ? (
                      <span className="inline-flex items-center gap-1">
                        <MapPin aria-hidden="true" className="size-4 shrink-0" />
                        {next.location}
                      </span>
                    ) : null}
                    {next.coach ? (
                      <span className="inline-flex items-center gap-1">
                        <UserRound aria-hidden="true" className="size-4 shrink-0" />
                        {next.coach}
                      </span>
                    ) : null}
                  </p>
                </div>
              ) : (
                <p className="mt-3 rounded-lg bg-canvas px-4 py-3 text-base text-ink-muted">
                  {project.lessons.length ? "ไม่มีคาบที่กำลังจะถึง" : "รอเจ้าหน้าที่จัดตารางเรียน"}
                </p>
              )}
              {noted ? (
                <div className="mt-3 rounded-lg border border-line px-4 py-3">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-ink-muted">
                    <NotebookPen aria-hidden="true" className="size-4 shrink-0" />
                    บันทึกจากผู้สอน · {name(noted)} {formatThaiDateShort(noted.startsAt)}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-base text-ink">{noted.note}</p>
                </div>
              ) : null}
              <SelfService board={project.board} bypass={bypass} nowMs={now} />
              {project.lessons.length ? (
                <details className="mt-1">
                  <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-brand-600">ดูทั้งหมด {project.lessons.length} คาบ</summary>
                  <ol className="divide-y divide-line">
                    {project.lessons.map((lesson) => {
                      const view = statusView[lesson.status] ?? statusView.booked;
                      return (
                        <li className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm" key={lesson.id}>
                          <span className="min-w-0">
                            <span className="font-medium text-ink">{name(lesson)}</span> <span className="tabular-nums text-ink-muted">{when(lesson)}</span>
                          </span>
                          <StatusBadge tone={view.tone}>{lesson.makeupGranted ? `${view.label} · ได้สิทธิ์ชดเชย` : view.label}</StatusBadge>
                          {lesson.note && lesson !== noted ? <p className="w-full whitespace-pre-line text-ink-muted">ผู้สอน: {lesson.note}</p> : null}
                        </li>
                      );
                    })}
                  </ol>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Link className="mt-3 inline-flex min-h-11 items-center text-base font-semibold text-brand-600 underline-offset-4 hover:underline" href={`/member/classes${bypass ? "?bypass=member" : ""}`}>
        ดูที่ว่างของทุกกลุ่ม
      </Link>
      {allOpen ? null : <p className="mt-1 text-sm text-ink-muted">ถ้ามาไม่ได้หรือต้องการเปลี่ยนกลุ่ม ติดต่อเจ้าหน้าที่ชมรม</p>}
    </MemberSection>
  );
}
