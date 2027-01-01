import type { SupabaseClient } from "@supabase/supabase-js";
import { CalendarPlus } from "lucide-react";

import { openCoachSlot, removeCoachClass, removeCoachSlot } from "@/app/coach/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { formatTimeRange } from "@/components/lesson-slot-table";
import { MemberSection } from "@/components/member-section";
import { SubmitButton } from "@/components/submit-button";
import { DateField, TimeField } from "@/components/ui/date-fields";
import { buttonClass, fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { hh69BangkokClock, hh69BangkokDate } from "@/lib/hh69/admin";
import { addDays } from "@/lib/lessons/booking";
import { PROJECT_CLASS_MAX_SEATS } from "@/lib/lessons/coach-open";
import { loadCoachOpenSettings } from "@/lib/lessons/coach-open-load";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

type OpenedRow = {
  bay_label: string | null;
  capacity: number;
  end_time: string;
  id: string;
  lesson_date: string;
  seats_taken: number | null;
  start_time: string;
  status: string;
  title: string;
  venue: string | null;
  waitlist_count: number | null;
};

type ProjectClass = { capacity: number; ends_at: string; id: string; kept: number; location: string | null; project: string; starts_at: string; taken: number };
type ProjectChoices = { classes: ProjectClass[]; projects: { id: string; title: string }[] };

/**
 * "เปิดรอบสอนเอง" on /coach: the instructor opens a round of an active course for themselves; it
 * opens for booking at once. Shown only while staff have switched it on. Lists the rounds they
 * opened that are still to come, with "ลบ" while nobody has booked.
 */
export async function CoachOpenSlots({ clubId, coachId, supabase, today }: { clubId: string; coachId: string; supabase: SupabaseClient; today: string }) {
  const settings = await loadCoachOpenSettings(supabase, clubId);
  if (!settings.available || !settings.open) return null;

  const [programs, venues, opened, project] = await Promise.all([
    supabase.from("lesson_programs").select("id, name").eq("club_id", clubId).eq("status", "active").is("archived_at", null).order("name"),
    supabase.from("lesson_venues").select("id, name, bay_count").eq("club_id", clubId).eq("status", "active").is("archived_at", null).order("name"),
    supabase
      .from("lesson_slots")
      .select("id, title, lesson_date, start_time, end_time, capacity, seats_taken, waitlist_count, venue, bay_label, status")
      .eq("coach_id", coachId)
      .eq("opened_by_coach", true)
      .is("archived_at", null)
      .gte("lesson_date", today)
      .order("lesson_date")
      .order("start_time")
      .limit(50),
    supabase.rpc("my_opened_project_classes"),
  ]);
  for (const [label, result] of [["programs", programs], ["venues", venues], ["opened", opened], ["project", project]] as const) {
    if (result.error && classifyDbError(result.error) !== "schema-outdated") logDbError(`coach.open ${label}`, result.error);
  }
  const courseList = (programs.data ?? []) as { id: string; name: string }[];
  const venueList = (venues.data ?? []) as { bay_count: number; id: string; name: string }[];
  const rows = (opened.data ?? []) as OpenedRow[];
  const last = addDays(today, settings.daysAhead);
  const choices = (project.data ?? null) as ProjectChoices | null;
  const projects = choices?.projects ?? [];
  const classes = choices?.classes ?? [];

  return (
    <MemberSection
      className="scroll-mt-4"
      description={`${projects.length ? "เลือกรอบเรียนของชมรมหรือคาบสำรองของโครงการ" : "เลือกคอร์ส"} วัน และเวลาที่สอนได้ เปิดให้จองทันที · ล่วงหน้าได้ไม่เกิน ${settings.daysAhead} วัน · ไม่เกิน ${settings.maxSeats} ที่นั่งต่อรอบ`}
      icon={CalendarPlus}
      id="open"
      title="เปิดรอบสอนเอง"
    >
      <div className="grid gap-4" data-coach-open>
        {rows.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line bg-white" data-coach-opened-list>
            {rows.map((row) => {
              const taken = (row.seats_taken ?? 0) + (row.waitlist_count ?? 0);
              const when = `${formatThaiDateShort(row.lesson_date)} ${formatTimeRange(row.start_time, row.end_time)}`;
              return (
                <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3" data-coach-opened={row.id} key={row.id}>
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-ink">{when}</p>
                    <p className="text-sm text-ink-muted">
                      {row.title}
                      {row.venue ? ` · ${row.venue}` : ""} · จองแล้ว {row.seats_taken ?? 0}/{row.capacity}
                    </p>
                  </div>
                  {taken === 0 ? (
                    <form action={removeCoachSlot}>
                      <input name="slotId" type="hidden" value={row.id} />
                      <ConfirmSubmitButton
                        aria-label={`ลบรอบ ${when}`}
                        className={`${buttonClass("ghost", "sm")} min-h-11`}
                        confirmLabel="ลบ"
                        message={`ลบรอบ ${when}? สมาชิกจะจองรอบนี้ไม่ได้อีก`}
                        title="ลบรอบที่เปิดไว้"
                      >
                        ลบ
                      </ConfirmSubmitButton>
                    </form>
                  ) : (
                    <span className="text-sm text-ink-subtle">มีคนจองแล้ว ขอลาได้จากหน้ารอบ</span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : classes.length ? null : (
          <p className="text-base text-ink-muted">ยังไม่มีรอบที่คุณเปิดเอง</p>
        )}

        {classes.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line bg-white" data-coach-opened-classes>
            {classes.map((item) => {
              const when = `${formatThaiDateShort(hh69BangkokDate(item.starts_at))} ${hh69BangkokClock(item.starts_at)}–${hh69BangkokClock(item.ends_at)} น.`;
              return (
                <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3" data-coach-opened-class={item.id} key={item.id}>
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-ink">{when}</p>
                    <p className="text-sm text-ink-muted">
                      คาบสำรอง {item.project}
                      {item.location ? ` · ${item.location}` : ""} · ลงแล้ว {item.taken}/{item.capacity}
                    </p>
                  </div>
                  {item.taken === 0 && !item.kept ? (
                    <form action={removeCoachClass}>
                      <input name="sessionId" type="hidden" value={item.id} />
                      <ConfirmSubmitButton
                        aria-label={`ลบคาบ ${when}`}
                        className={`${buttonClass("ghost", "sm")} min-h-11`}
                        confirmLabel="ลบ"
                        message={`ลบคาบสำรอง ${when}? ผู้เรียนจะลงคาบนี้ไม่ได้อีก`}
                        title="ลบคาบที่เปิดไว้"
                      >
                        ลบ
                      </ConfirmSubmitButton>
                    </form>
                  ) : (
                    <span className="text-sm text-ink-subtle">{item.taken ? "มีผู้เรียนลงแล้ว ขอลาได้จากหน้าคาบ" : "มีผู้ยกเลิกช้าที่ใช้สิทธิ์ไปแล้ว ติดต่อเจ้าหน้าที่"}</span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}

        {courseList.length || projects.length ? (
          <details className="group/open rounded-xl border border-line bg-white" open={!rows.length && !classes.length}>
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-base font-semibold text-brand-600 [&::-webkit-details-marker]:hidden">
              <CalendarPlus aria-hidden="true" className="size-5" />
              เปิดรอบใหม่
            </summary>
            <form action={openCoachSlot} className="grid gap-4 px-4 pb-4 pt-1">
              {projects.length ? (
                <label className="block">
                  <span className={fieldLabel}>เปิดเป็น *</span>
                  <select className={fieldInputClass("md")} defaultValue={courseList.length ? "club" : projects[0].id} name="target" required>
                    {courseList.length ? <option value="club">รอบเรียนของชมรม (สมาชิกจอง)</option> : null}
                    {projects.map((item) => (
                      <option key={item.id} value={item.id}>คาบสำรอง {item.title} (ผู้เรียนใช้สิทธิ์ที่เหลือ)</option>
                    ))}
                  </select>
                  <span className={fieldHint}>คาบสำรองรับได้ไม่เกิน {Math.min(settings.maxSeats, PROJECT_CLASS_MAX_SEATS)} คน ผู้เรียนทุกกลุ่มของโครงการลงได้ แต่ละคนใช้ 1 สิทธิ์</span>
                </label>
              ) : (
                <input name="target" type="hidden" value="club" />
              )}
              {courseList.length ? (
                <label className="block">
                  <span className={fieldLabel}>คอร์ส{projects.length ? " (สำหรับรอบเรียนของชมรม)" : " *"}</span>
                  <select className={fieldInputClass("md")} defaultValue={courseList.length === 1 ? courseList[0].id : ""} name="programId" required={!projects.length}>
                    {courseList.length > 1 ? <option value="">เลือกคอร์ส</option> : null}
                    {courseList.map((course) => (
                      <option key={course.id} value={course.id}>{course.name}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-3">
                <DateField label="วันที่" max={last} min={today} name="date" required />
                <TimeField label="เริ่ม" name="start" required />
                <TimeField hint="30 นาที ถึง 4 ชั่วโมง" label="เลิก" name="end" required />
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="block">
                  <span className={fieldLabel}>ที่นั่ง *</span>
                  <input className={fieldInputClass("md")} defaultValue={1} inputMode="numeric" max={settings.maxSeats} min={1} name="capacity" required type="number" />
                </label>
                <label className="block">
                  <span className={fieldLabel}>สถานที่</span>
                  <select className={fieldInputClass("md")} defaultValue="" name="venueId">
                    <option value="">ไม่ระบุ</option>
                    {venueList.map((venue) => (
                      <option key={venue.id} value={venue.id}>{venue.name}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={fieldLabel}>ช่อง</span>
                  <input className={fieldInputClass("md")} maxLength={50} name="bayLabel" placeholder="เช่น 3" />
                </label>
              </div>
              <label className="block">
                <span className={fieldLabel}>หมายเหตุถึงผู้เรียน (ไม่บังคับ)</span>
                <input className={fieldInputClass("md")} maxLength={500} name="note" placeholder="เช่น เน้นพัตต์ นำไม้มาเอง" />
                <span className={fieldHint}>ระบบไม่ให้เปิดทับรอบหรือคาบโครงการของคุณ วันที่แจ้งไม่ว่าง วันงดเรียน หรือช่องที่มีรอบอยู่แล้ว · เจ้าหน้าที่ได้รับแจ้งทุกครั้งที่เปิด</span>
              </label>
              <SubmitButton className={`${buttonClass("primary", "md")} w-full sm:w-fit`} pendingText="กำลังเปิดรอบ...">
                เปิดรอบสอน
              </SubmitButton>
            </form>
          </details>
        ) : (
          <p className="text-sm text-ink-muted">ยังไม่มีคอร์สที่เปิดอยู่ ติดต่อเจ้าหน้าที่ให้เพิ่มคอร์สก่อน</p>
        )}
      </div>
    </MemberSection>
  );
}
