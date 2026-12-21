import { ArrowLeft, ArrowRightLeft, CalendarDays } from "lucide-react";
import Link from "next/link";

import { DayBoard, DayNav } from "@/components/hh69/day-board";
import { MemberSection } from "@/components/member-section";
import { StatusBanner } from "@/components/status-banner";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { boardOpen, moveHref, sampleClassBoards } from "@/lib/hh69/class-board";
import { loadMyClassBoards } from "@/lib/hh69/class-board-load";
import { dayParam, sampleDay } from "@/lib/hh69/day-board";
import { loadDay } from "@/lib/hh69/day-board-load";
import { bangkokDate } from "@/lib/lessons/booking";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "ตารางเรียนรายวัน" };

/** One timestamp per request (server component). */
function requestTime() {
  return Date.now();
}

/** A learner's day: the classes of their project, their own name, and other seats only as taken or free. */
export default async function MemberClassesPage({ searchParams }: { searchParams: Promise<{ bypass?: string; date?: string }> }) {
  const params = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "member", nextPath: "/member/classes", searchParams: params });
  const now = requestTime();
  const today = bangkokDate(now);
  const day = dayParam(params.date, today);
  const supabase = access.isBypass ? null : await createClient();
  const [{ classes, failed }, { boards }] = supabase
    ? await Promise.all([loadDay(supabase, day, "student"), loadMyClassBoards(supabase)])
    : [{ classes: sampleDay(day, "student"), failed: false }, { boards: sampleClassBoards(now) }];
  const bypass = access.isBypass ? "bypass=member" : "";

  return (
    <main className="px-4 py-6 text-ink sm:px-6 lg:px-8">
      <div className="mx-auto grid w-full max-w-4xl gap-5">
        <PageHeader
          actions={
            <>
              <Link className={buttonClass("secondary", "md")} href={`/member${bypass ? `?${bypass}` : ""}#project-lessons`}>
                <ArrowLeft aria-hidden="true" className="size-4" />
                คาบเรียนของฉัน
              </Link>
              {boards.some((board) => boardOpen(board.rules)) ? (
                <Link className={buttonClass("secondary", "md")} href={moveHref({ bypass: access.isBypass })}>
                  <ArrowRightLeft aria-hidden="true" className="size-4" />
                  ย้ายหรือยกเลิกคาบเรียน
                </Link>
              ) : null}
            </>
          }
          description="ดูว่าคาบไหนว่างหรือไม่ว่าง"
          title="ตารางเรียนรายวัน"
        />
        <MemberSection icon={CalendarDays} title="ทุกคาบของวัน">
          {failed ? (
            <StatusBanner tone="error">โหลดตารางเรียนไม่สำเร็จ ลองโหลดหน้าใหม่</StatusBanner>
          ) : classes ? (
            <div className="grid gap-4">
              <DayNav day={day} href={(date) => `/member/classes?date=${date}${bypass ? `&${bypass}` : ""}`} today={today} />
              <DayBoard classes={classes} day={day} nowMs={now} viewer="student" />
              <p className="text-sm text-ink-muted">ชื่อของผู้เรียนคนอื่นไม่แสดงในหน้านี้</p>
            </div>
          ) : (
            <p className="text-base text-ink-muted">หน้านี้สำหรับสมาชิกที่สมัครเรียนในโครงการ ถ้าสมัครเรียนแล้วแต่ไม่เห็นตาราง ติดต่อเจ้าหน้าที่ชมรม</p>
          )}
        </MemberSection>
      </div>
    </main>
  );
}
