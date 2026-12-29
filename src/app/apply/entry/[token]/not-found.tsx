import { CalendarX2 } from "lucide-react";
import Link from "next/link";

import { EntryNotice } from "@/components/entry/entry-notice";
import { EventsPublicShell } from "@/components/events-public-shell";
import { buttonClass } from "@/components/ui/styles";
import { ENTRY_KEEP_DAYS } from "@/lib/entries/labels";

export default function EntryNotFound() {
  return (
    <EventsPublicShell>
      <EntryNotice
        actions={
          <Link className={buttonClass("primary", "lg")} href="/apply">
            ค้นหาด้วยเลขที่ใบสมัคร
          </Link>
        }
        icon={CalendarX2}
        title="ไม่พบใบสมัครนี้"
      >
        <p>ลิงก์อาจไม่ครบ หรือข้อมูลถูกลบแล้ว ชมรมลบใบสมัครของผู้ที่ไม่ได้เป็นสมาชิก {ENTRY_KEEP_DAYS} วันหลังวันแข่งขัน</p>
      </EntryNotice>
    </EventsPublicShell>
  );
}
