import { CalendarX2 } from "lucide-react";
import Link from "next/link";

import { EntryNotice } from "@/components/entry/entry-notice";
import { EventsPublicShell } from "@/components/events-public-shell";
import { buttonClass } from "@/components/ui/styles";

export default function ApplyNotFound() {
  return (
    <EventsPublicShell>
      <EntryNotice
        actions={
          <Link className={buttonClass("secondary", "lg")} href="/apply">
            ดูสถานะใบสมัคร
          </Link>
        }
        icon={CalendarX2}
        title="ไม่พบหน้าสมัครนี้"
      >
        <p>ลิงก์อาจพิมพ์ผิด หรือรายการนี้ยังไม่เปิดให้สมัคร ตรวจลิงก์จากประกาศของชมรมอีกครั้ง</p>
      </EntryNotice>
    </EventsPublicShell>
  );
}
