import Link from "next/link";

import { MemberSection } from "@/components/member-section";
import { buttonClass } from "@/components/ui/styles";
import { formatThaiTime } from "@/lib/display";
import { addMinutes } from "@/lib/events/pairing";
import { loadEntrantGroup } from "@/lib/events/start-list";
import { appIcons } from "@/lib/icons";

/** The entrant's own group as soon as they may see it: number, tee time, starting hole, playing partners. */
export async function EntryGroupSection({ registrationId }: { registrationId: string }) {
  const own = await loadEntrantGroup(registrationId);
  if (!own) return null;
  const { group } = own;
  const arriveBy = own.upcoming && group?.teeTime ? addMinutes(group.teeTime, -30) : null;

  return (
    <MemberSection icon={appIcons.pairing} id="group" title="ก๊วนของคุณ">
      <div className="grid gap-3 text-base text-ink">
        {group ? (
          <>
            <dl className="flex flex-wrap gap-x-10 gap-y-3">
              {[
                ["เวลาออกตัว", formatThaiTime(group.teeTime, "รอแจ้งเวลา")],
                ["ก๊วน", group.no],
                ["เริ่มหลุม", group.startHole],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-sm text-ink-subtle">{label}</dt>
                  <dd className="text-h2 font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <p>
              <span className="text-ink-muted">เล่นกับ</span> {group.players.map((player) => player.name).join(", ") || "ยังไม่มีคนอื่นในก๊วน"}
            </p>
            {arriveBy ? <p>ควรถึงสนามก่อน {formatThaiTime(arriveBy)} เพื่อเช็กอิน ถ้าประกาศของชมรมกำหนดเวลาไว้ ให้ยึดตามประกาศ</p> : null}
          </>
        ) : (
          <p>ประกาศก๊วนแล้ว แต่ยังไม่มีชื่อคุณในก๊วนไหน ติดต่อเจ้าหน้าที่ชมรม</p>
        )}
        {own.list ? (
          <Link className={`${buttonClass("secondary")} w-full sm:w-fit`} href={`/events/${own.eventId}/start-list`}>
            ดูก๊วนทั้งหมด
          </Link>
        ) : null}
      </div>
    </MemberSection>
  );
}
