import { StatusBadge } from "@/components/ui/status-badge";
import { card } from "@/components/ui/styles";
import { hh69BangkokClock } from "@/lib/hh69/admin";
import { realNickname } from "@/lib/hh69/nickname";
import { type Hh69ApplicantMember, hh69MemberState } from "@/lib/hh69/project-flow";
import { hh69RoundDaysName } from "@/lib/hh69/series";
import type { Hh69CreditRow } from "@/lib/hh69/sessions";
import type { Hh69Booking, Hh69Round } from "@/lib/hh69/types";

/**
 * ชั่วโมงเรียน: each learner's sessions — attended (late included), absent, still booked, waiting
 * for check-in, and credit left to book (e.g. after a cancelled seat). From hh69.booking_credits.
 */
export function Hh69AdminCredits({ bookings, credits, members, rounds }: { bookings: Hh69Booking[]; credits: Map<string, Hh69CreditRow>; members: Map<string, Hh69ApplicantMember> | null; rounds: Hh69Round[] }) {
  const roundById = new Map(rounds.map((round) => [round.id, round]));
  const rows = bookings
    .filter((booking) => !booking.cancelled_at && !booking.anonymized_at)
    .map((booking) => ({ booking, credit: credits.get(booking.id) }))
    .sort((a, b) => (b.credit?.remaining ?? 0) - (a.credit?.remaining ?? 0) || a.booking.first_name.localeCompare(b.booking.first_name, "th"));

  return (
    <section className={`${card} mt-6 overflow-x-auto`}>
      <h2 className="text-h3 font-semibold text-ink">ชั่วโมงเรียนรายคน</h2>
      <p className="mt-0.5 text-sm text-ink-muted">
        คงเหลือ = สิทธิ์ทั้งหมด ลบด้วยคาบที่จองไว้หรือเรียนไปแล้ว ผู้ที่มีคงเหลือสามารถเข้าที่นั่งว่างหรือคาบสำรองได้
      </p>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-ink-muted">ยังไม่มีผู้เรียน หรือยังไม่ได้สร้างตารางเรียน</p>
      ) : (
        <table className="mt-3 w-full min-w-[42rem] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
              <th className="py-2 pr-3">ผู้เรียน</th>
              <th className="py-2 pr-3">กลุ่ม</th>
              <th className="py-2 pr-3 text-right">สิทธิ์</th>
              <th className="py-2 pr-3 text-right">เรียนแล้ว</th>
              <th className="py-2 pr-3 text-right">ขาด</th>
              <th className="py-2 pr-3 text-right">จองไว้</th>
              <th className="py-2 pr-3 text-right">รอเช็คชื่อ</th>
              <th className="py-2 text-right">คงเหลือ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map(({ booking, credit }) => {
              const round = roundById.get(booking.round_id);
              return (
                <tr key={booking.id}>
                  <td className="py-2 pr-3 font-medium text-ink">
                    {booking.first_name} {booking.last_name}
                    {realNickname(booking.nickname) ? <span className="font-normal text-ink-muted"> ({realNickname(booking.nickname)})</span> : null}
                    {members ? (
                      <span className="mt-0.5 block font-normal">
                        <StatusBadge tone={hh69MemberState(members.get(booking.id)).tone}>{hh69MemberState(members.get(booking.id)).label}</StatusBadge>
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3 text-ink-muted">{round ? `${hh69RoundDaysName(round)} ${hh69BangkokClock(round.starts_at)}` : "-"}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{credit?.required ?? "-"}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {credit?.attended ?? 0}
                    {credit?.late ? <span className="text-xs text-ink-subtle"> (สาย {credit.late})</span> : null}
                    {credit?.extra ? <span className="text-xs text-ink-subtle"> (คาบพิเศษ {credit.extra})</span> : null}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {credit?.absent ?? 0}
                    {credit?.makeup_granted ? <span className="text-xs text-ink-subtle"> (ให้ชดเชย {credit.makeup_granted})</span> : null}
                    {credit?.cancelled_late ? <span className="block whitespace-nowrap text-xs text-warning">ยกเลิกช้า {credit.cancelled_late} ไม่คืนสิทธิ์</span> : null}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{credit?.upcoming ?? 0}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{credit?.awaiting_check_in ?? 0}</td>
                  <td className={`py-2 text-right font-semibold tabular-nums ${(credit?.remaining ?? 0) > 0 ? "text-brand-600" : "text-ink"}`}>
                    {credit?.remaining ?? "-"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
