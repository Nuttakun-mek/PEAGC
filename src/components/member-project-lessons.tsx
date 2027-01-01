import { ArrowRightLeft, CalendarCheck2, Hourglass, MapPin, NotebookPen, Star, UserRound } from "lucide-react";
import Link from "next/link";

import { ClassRatingForm, ClassRatingPrompt } from "@/components/class-rating-form";
import { CourseProgress, CourseSummaryCard } from "@/components/member-course-summary";
import { MemberSection } from "@/components/member-section";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { hh69BangkokClock } from "@/lib/hh69/admin";
import { type MyProjectWithBoard, boardOpen, moveHref, waitRows } from "@/lib/hh69/class-board";
import { type LearnerExtras, canRate, courseSummary, latestUnrated } from "@/lib/hh69/learner-summary";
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
 * With `learner` (the member's own figures and ratings): a progress bar, the summary and certificate
 * once the course is over, and stars for the classes they came to in the last 7 days.
 */
export function MemberProjectLessons({ bypass = false, learner, projects }: { bypass?: boolean; learner?: LearnerExtras; projects: MyProjectWithBoard[] }) {
  if (!projects.length) return null;
  const now = requestTime();
  const allOpen = projects.every((project) => project.board && boardOpen(project.board.rules));
  const unrated = learner ? latestUnrated(projects, learner.ratings, now) : null;
  return (
    <MemberSection icon={CalendarCheck2} id="project-lessons" title="คาบเรียนของฉัน">
      {unrated ? <ClassRatingPrompt demo={bypass} label={`${unrated.title} · ${name(unrated.lesson)} ${when(unrated.lesson)}`} seatId={unrated.lesson.id} /> : null}
      <ul className="grid gap-5">
        {projects.map((project) => {
          const next = project.upcoming[0];
          const noted = project.lessons.filter((lesson) => lesson.note).at(-1);
          const progress = learner?.progress[project.bookingId];
          const summary = courseSummary(project, progress);
          return (
            <li className="min-w-0" key={project.bookingId}>
              <h3 className="text-base font-semibold text-ink">{project.title}</h3>
              <p className="text-sm text-ink-muted">
                เรียนแล้ว {project.attended} จาก {project.sessionCount} ครั้ง
                {project.absent ? ` · ขาด ${project.absent} ครั้ง` : ""}
                {project.lessons.length && project.remaining ? ` · ยังไม่ได้ลงคาบ ${project.remaining} ครั้ง` : ""}
              </p>
              {project.lessons.length && !summary.finished ? <CourseProgress summary={summary} /> : null}
              {summary.finished ? (
                <CourseSummaryCard learnerName={learner ? (progress?.learner_name ?? null) : null} preview={bypass} summary={summary} title={project.title} />
              ) : next ? (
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
              {noted && !summary.finished ? (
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
                      const rating = learner?.ratings[lesson.id];
                      const rateable = learner && canRate(lesson, now);
                      return (
                        <li className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm" key={lesson.id}>
                          <span className="min-w-0">
                            <span className="font-medium text-ink">{name(lesson)}</span> <span className="tabular-nums text-ink-muted">{when(lesson)}</span>
                          </span>
                          <StatusBadge tone={view.tone}>{lesson.makeupGranted ? `${view.label} · ได้สิทธิ์ชดเชย` : view.label}</StatusBadge>
                          {lesson.note && lesson !== noted ? <p className="w-full whitespace-pre-line text-ink-muted">ผู้สอน: {lesson.note}</p> : null}
                          {rating && !rateable ? (
                            <p className="flex w-full items-center gap-1 text-ink-muted">
                              <Star aria-hidden="true" className="size-4 fill-current text-gold-500" />
                              คุณให้ {rating.stars} ดาว
                            </p>
                          ) : null}
                          {rateable ? (
                            <details className="w-full">
                              <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 font-semibold text-brand-600">
                                <Star aria-hidden="true" className={`size-4 ${rating ? "fill-current text-gold-500" : ""}`} />
                                {rating ? `คุณให้ ${rating.stars} ดาว · แก้คะแนน` : "ให้คะแนนคาบนี้"}
                              </summary>
                              <ClassRatingForm comment={rating?.comment ?? ""} demo={bypass} seatId={lesson.id} stars={rating?.stars ?? 0} />
                            </details>
                          ) : null}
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
