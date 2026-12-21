import { ArrowLeft, CalendarDays } from "lucide-react";
import Link from "next/link";

import { MemberClassBoard } from "@/components/hh69/member-class-board";
import { memberCard } from "@/components/member-section";
import { StatusBanner } from "@/components/status-banner";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { MOVE_PATH, boardNotice, sampleClassBoards } from "@/lib/hh69/class-board";
import { loadMyClassBoards } from "@/lib/hh69/class-board-load";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "ย้ายหรือยกเลิกคาบเรียน" };

/** One timestamp per request (server component). */
function requestTime() {
  return Date.now();
}

type PageProps = { searchParams: Promise<{ booking?: string; bypass?: string; from?: string; status?: string }> };

/** A linked learner cancels, moves and queues for classes themselves. ?booking=&from= = the class being moved. */
export default async function MemberMovePage({ searchParams }: PageProps) {
  const params = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "member", nextPath: MOVE_PATH, searchParams: params });
  const now = requestTime();
  const { boards, failed } = access.isBypass ? { boards: sampleClassBoards(now), failed: false } : await loadMyClassBoards(await createClient());
  const bypass = access.isBypass ? "?bypass=member" : "";
  const notice = boardNotice(params.status);

  return (
    <main className="px-4 py-6 text-ink sm:px-6 lg:px-8">
      <div className="mx-auto grid w-full max-w-4xl gap-5">
        <PageHeader
          actions={
            <>
              <Link className={buttonClass("secondary", "md")} href={`/member${bypass}#project-lessons`}>
                <ArrowLeft aria-hidden="true" className="size-4" />
                คาบเรียนของฉัน
              </Link>
              <Link className={buttonClass("ghost", "md")} href={`/member/classes${bypass}`}>
                <CalendarDays aria-hidden="true" className="size-4" />
                ตารางรายวัน
              </Link>
            </>
          }
          title="ย้ายหรือยกเลิกคาบเรียน"
        />
        {notice ? (
          <StatusBanner floating tone={notice.tone}>
            {notice.text}
          </StatusBanner>
        ) : null}
        {access.isBypass ? <StatusBanner tone="warning">โหมดทดลอง ข้อมูลในหน้านี้เป็นตัวอย่าง ปุ่มที่บันทึกข้อมูลจึงกดไม่ได้</StatusBanner> : null}
        {failed ? (
          <StatusBanner tone="error">โหลดคาบเรียนไม่สำเร็จ ลองโหลดหน้าใหม่</StatusBanner>
        ) : boards.length ? (
          boards.map((board) => <MemberClassBoard board={board} from={params.booking === board.booking_id ? params.from : undefined} key={board.booking_id} nowMs={now} preview={access.isBypass} />)
        ) : (
          <p className={`${memberCard} text-base text-ink-muted`}>ยังไม่มีคาบเรียนที่จัดการเองได้ ถ้าสมัครเรียนแล้ว ติดต่อเจ้าหน้าที่ชมรม</p>
        )}
      </div>
    </main>
  );
}
