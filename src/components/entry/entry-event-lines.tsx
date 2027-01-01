import { CalendarClock, CalendarDays, MapPin, Receipt, UserCheck, UsersRound } from "lucide-react";

import { formatFee, formatThaiDateLong, formatThaiDateTimeLong, formatThaiTime } from "@/lib/display";
import type { EntryEvent } from "@/lib/entries/load";

/** Who may enter, in one line. */
function whoMayEnter(event: EntryEvent) {
  const who = event.entryMode === "form_members" ? (event.requireAssociation ? "สมาชิกชมรมที่เป็นสมาชิกสมาคมสโมสร" : "สมาชิกชมรม") : event.requireAssociation ? "สมาชิกสมาคมสโมสร" : "ทุกคนที่ได้รับลิงก์";
  return `รับสมัคร${who}${event.requireClubMember ? " และต้องสมัครสมาชิกชมรมก่อนวันแข่งขัน" : ""}`;
}

/** Day, place, fee and places of an event as short lines, so that the form starts on the first screen of a phone. */
export function EntryEventLines({ event, seats }: { event: EntryEvent; /** "เหลือ 8 ที่"; only on the sign-up page. */ seats?: string | null }) {
  const lines = [
    { icon: CalendarDays, label: "วันแข่งขัน", value: `${formatThaiDateLong(event.eventDate)}${event.teeOffTime ? ` · ออกรอบ ${formatThaiTime(event.teeOffTime)}` : ""}` },
    { icon: MapPin, label: "สนาม", value: event.place },
    { icon: Receipt, label: "ค่าสมัคร", value: `ค่าสมัคร ${formatFee(event.fee)}` },
    ...(seats === undefined
      ? []
      : [
          ...(event.capacity ? [{ icon: UsersRound, label: "จำนวนรับ", value: `รับ ${event.capacity} คน${seats ? ` · ${seats}` : ""}` }] : []),
          { icon: UserCheck, label: "ใครสมัครได้", value: whoMayEnter(event) },
          ...(event.entryCloseAt ? [{ icon: CalendarClock, label: "ปิดรับสมัคร", value: `ปิดรับสมัคร ${formatThaiDateTimeLong(event.entryCloseAt)}` }] : []),
        ]),
  ];
  return (
    <dl className="grid gap-1.5 text-base text-ink">
      {lines.map((line) => (
        <div className="flex items-start gap-2.5" key={line.label}>
          <dt className="mt-0.5 shrink-0 text-ink-subtle">
            <line.icon aria-hidden="true" className="size-5" />
            <span className="sr-only">{line.label}</span>
          </dt>
          <dd className="min-w-0 tabular-nums">{line.value}</dd>
        </div>
      ))}
    </dl>
  );
}
