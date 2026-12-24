import { PhoneCall, UserX } from "lucide-react";

import { card } from "@/components/ui/styles";
import { formatPhone, phoneHref } from "@/lib/display";
import type { AbsenceRow } from "@/lib/hh69/absence-streak";
import { hh69BangkokDate } from "@/lib/hh69/admin";
import { hh69SessionDate } from "@/lib/hh69/series";
import { realNickname } from "@/lib/hh69/nickname";

/**
 * "ขาดเรียนติดกัน": learners whose latest classes are absences in a row, longest first, with a call
 * button. Shown to staff on the project overview and to an instructor for their own groups.
 */
export function Hh69AbsenceList({
  groupLabel,
  limit = 50,
  rows,
  unavailable = false,
}: {
  /** the group's name for a row, e.g. "จันทร์-พฤหัส 17:00–19:00 น." */
  groupLabel: (roundId: string) => string | null;
  limit?: number;
  rows: readonly AbsenceRow[];
  /** the classes could not be read: say so instead of "nobody" */
  unavailable?: boolean;
}) {
  const shown = rows.slice(0, limit);
  return (
    <section aria-labelledby="absence-title" className={card} id="absence">
      <h2 className="flex items-center gap-2 text-h3 font-semibold text-ink" id="absence-title">
        <UserX aria-hidden="true" className="size-5 text-warning" />
        ขาดเรียนติดกัน{rows.length ? <span className="tabular-nums"> {rows.length.toLocaleString("th-TH")} คน</span> : null}
      </h2>
      <p className="mt-1 text-sm text-ink-muted">ขาด 2 คาบล่าสุดขึ้นไปติดกัน นับเฉพาะคาบที่เช็กชื่อแล้ว ควรโทรถามก่อนผู้เรียนหลุดจากโครงการ</p>
      {unavailable ? (
        <p className="mt-3 text-sm text-ink-muted">โหลดคาบเรียนไม่สำเร็จ จึงยังบอกไม่ได้ว่าใครขาดติดกัน</p>
      ) : shown.length ? (
        <ul className="mt-3 divide-y divide-line">
          {shown.map((row) => {
            const tel = phoneHref(row.phone);
            const nickname = realNickname(row.nickname);
            return (
              <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5" data-absence={row.bookingId} key={row.bookingId}>
                <div className="min-w-0">
                  <p className="font-semibold text-ink">
                    {row.name}
                    {nickname ? <span className="ml-1 font-normal text-ink-subtle">({nickname})</span> : null}
                  </p>
                  <p className="text-sm text-ink-muted">
                    <span className="font-semibold text-warning">ขาด {row.streak} คาบติด</span>
                    {` · ล่าสุด ${hh69SessionDate(hh69BangkokDate(row.lastMissedAt) || row.lastMissedAt.slice(0, 10))} · ขาดรวม ${row.absentTotal}/${row.finished} คาบ`}
                    {groupLabel(row.roundId) ? ` · ${groupLabel(row.roundId)}` : ""}
                  </p>
                </div>
                {tel ? (
                  <a className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold tabular-nums text-brand-600 hover:underline" href={tel}>
                    <PhoneCall aria-hidden="true" className="size-4" />
                    {formatPhone(row.phone)}
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-ink-muted">ไม่มีผู้เรียนที่ขาดติดกัน</p>
      )}
      {rows.length > shown.length ? <p className="mt-2 text-xs text-ink-subtle">แสดง {shown.length} คนแรกจาก {rows.length} คน ดูทั้งหมดในไฟล์รายงานการเข้าเรียน</p> : null}
    </section>
  );
}
