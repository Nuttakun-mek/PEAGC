import { AlertTriangle, ExternalLink, Megaphone } from "lucide-react";
import Link from "next/link";

import { publishPairings } from "@/app/admin/events/[eventId]/pairing/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { EventsCopyLinkButton } from "@/components/events-copy-link-button";
import type { PairingEvent } from "@/components/events-pairing-board";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateTime } from "@/lib/display";
import type { BoardGroup, BoardPlayer, Seats } from "@/lib/events/pairing-board";
import { appIcons } from "@/lib/icons";

const link = "inline-flex min-h-11 items-center font-semibold text-brand-600 underline underline-offset-4 sm:min-h-0";

/** Top of the pairing page: where the draw stands now, and telling the players about it. */
export function EventsPairingPublish({ canEdit, event, groups, players, seats }: { canEdit: boolean; event: PairingEvent; groups: BoardGroup[]; players: BoardPlayer[]; seats: Seats }) {
  const { publishedAt } = event;
  const placed = players.filter((player) => seats[player.id]);
  const left = players.length - placed.length;
  const members = placed.filter((player) => player.isMember).length;
  const unpaid = players.filter((player) => player.unpaid).length;
  const untimed = groups.filter((group) => !group.teeTime && placed.some((player) => seats[player.id] === group.id)).map((group) => group.no);
  const warnings = [
    placed.length && left ? `ยังไม่มีก๊วน ${left} คน` : "",
    untimed.length ? `ยังไม่กำหนดเวลา ก๊วน ${untimed.join(", ")}` : "",
    event.isPublic ? "" : "กิจกรรมนี้เป็นฉบับร่าง ยกเลิก หรือเก็บแล้ว คนนอกจึงเปิดหน้าก๊วนไม่ได้",
  ].filter(Boolean);
  const startList = `/events/${event.id}/start-list`;

  return (
    <section aria-labelledby="publish-title" className={`${card} grid scroll-mt-20 gap-4`} id="publish">
      <div className="grid gap-1 text-sm text-ink-muted">
        <h2 className="text-h2 font-semibold text-ink" id="publish-title">
          {publishedAt ? "ประกาศก๊วนแล้ว" : placed.length ? "ยังไม่ประกาศก๊วน" : "ยังไม่ได้จัดก๊วน"}
        </h2>
        <p className="tabular-nums" data-pairing-count>
          ผู้เล่น {players.length} คน{groups.length ? ` · ${groups.length} ก๊วน · มีก๊วนแล้ว ${placed.length} คน` : ""}
        </p>
        {publishedAt ? (
          <p>ประกาศเมื่อ {formatThaiDateTime(publishedAt)} ทุกอย่างที่แก้ในหน้านี้ ผู้เล่นเห็นทันที</p>
        ) : placed.length ? (
          <p>ยังไม่ได้แจ้งผู้เล่น และหน้าก๊วนยังไม่เปิด{canEdit ? " ประกาศเมื่อจัดเสร็จ แล้วยังแก้ต่อได้" : ""}</p>
        ) : null}
        {event.waitingReview ? (
          <p>
            รอตรวจสิทธิ์ {event.waitingReview} คน ยังจัดก๊วนไม่ได้{" "}
            <Link className={link} href={`/admin/events/${event.id}/entries`}>
              ตรวจใบสมัคร
            </Link>
          </p>
        ) : null}
        {unpaid ? (
          <p>
            ค้างชำระหรือรอตรวจสลิป {unpaid} คน จัดก๊วนได้แล้ว{" "}
            <Link className={link} href={event.entryForm ? `/admin/events/${event.id}/entries` : `/admin/events/${event.id}?view=unpaid#participants`}>
              ดูรายชื่อ
            </Link>
          </p>
        ) : null}
        {warnings.map((text) => (
          <p className="flex items-start gap-1.5 text-warning" key={text}>
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {text}
          </p>
        ))}
      </div>

      {publishedAt ? (
        <div className="flex flex-wrap items-center gap-2">
          {event.isPublic ? (
            <>
              <EventsCopyLinkButton label="คัดลอกลิงก์หน้าก๊วน" path={startList} title={`ก๊วนและเวลาออกตัว ${event.name}`} />
              <Link className={buttonClass("secondary")} href={startList} prefetch={false} target="_blank">
                <ExternalLink aria-hidden="true" className="size-4" />
                เปิดหน้าก๊วน
              </Link>
            </>
          ) : null}
          {canEdit ? (
            <>
              <form action={publishPairings}>
                <input name="eventId" type="hidden" value={event.id} />
                <input name="publish" type="hidden" value="on" />
                <SubmitButton className={buttonClass("secondary")} pendingText="กำลังแจ้ง...">
                  <appIcons.notifications aria-hidden="true" className="size-4" />
                  แจ้งคนที่ก๊วนเปลี่ยน
                </SubmitButton>
              </form>
              <form action={publishPairings}>
                <input name="eventId" type="hidden" value={event.id} />
                <ConfirmSubmitButton
                  className={buttonClass("ghost")}
                  confirmLabel="ซ่อนหน้าก๊วน"
                  message="ไม่มีใครเปิดหน้าก๊วนได้จนกว่าจะประกาศอีกครั้ง คนที่ได้รับแจ้งเตือนไปแล้วยังเห็นข้อความเดิม"
                  title="ซ่อนหน้าก๊วนไว้ก่อน?"
                >
                  ซ่อนไว้ก่อน
                </ConfirmSubmitButton>
              </form>
            </>
          ) : null}
        </div>
      ) : canEdit && placed.length ? (
        <form action={publishPairings}>
          <input name="eventId" type="hidden" value={event.id} />
          <input name="publish" type="hidden" value="on" />
          <ConfirmSubmitButton
            className={`${buttonClass("primary")} w-full sm:w-auto`}
            confirmLabel="ประกาศก๊วน"
            details={warnings.length ? <span className="text-warning">{warnings.join(" · ")}</span> : null}
            message={[
              members ? `สมาชิก ${members} คนได้รับแจ้งเตือนก๊วนและเวลาของตน` : "",
              placed.length > members ? `${placed.length - members} คนไม่มีบัญชีสมาชิก ส่งลิงก์หน้าก๊วนให้หลังประกาศ` : "",
            ].join(" ")}
            title="ประกาศก๊วนให้ผู้เล่นเห็น?"
            tone="primary"
          >
            <Megaphone aria-hidden="true" className="size-4" />
            ประกาศก๊วน
          </ConfirmSubmitButton>
        </form>
      ) : null}
    </section>
  );
}
