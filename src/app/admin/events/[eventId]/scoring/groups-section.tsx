import { ChevronDown, Printer } from "lucide-react";
import Link from "next/link";

import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { EventsCopyLinkButton } from "@/components/events-copy-link-button";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { type ScoringPlayer, staffPlayerName } from "@/lib/scoring/data";
import { HOLES } from "@/lib/scoring/engine";
import { type GroupCard, type GroupStage, type ScorerMode, cardStage, filledHoles, groupProgress, groupStageLabels } from "@/lib/scoring/group-card";
import type { LinkCheckTarget, linkReadiness } from "@/lib/scoring/link-readiness";
import type { StatusTone } from "@/lib/status";

import { changeScoreLink, confirmGroupCards, createScoreLinks } from "./actions";
import { ScorerPicker } from "./scorer-picker";

export type ScoreGroup = { id: string; link: { enabled: boolean; token: string } | null; no: number; scorer: string | null; startHole: number; teeTime: string | null };

const stageTones: Record<GroupStage, StatusTone> = { confirmed: "success", nobody: "neutral", not_started: "neutral", playing: "info", signing: "warning" };

/** "9/18 หลุม", "ส่งแล้ว รอเซ็น" ...: how far one player's card is. */
function cardText(item: GroupCard, hasPhone: boolean) {
  const stage = cardStage(item);
  if (stage === "confirmed") return "ยืนยันแล้ว";
  if (stage === "signing") return item.playerConfirmed ? "เซ็นแล้ว รอคนอื่นเซ็น" : hasPhone ? "ส่งแล้ว รอเซ็น" : "ส่งแล้ว รอเจ้าหน้าที่ยืนยัน";
  if (stage === "ready") return "ครบ 18 หลุม ยังไม่ส่ง";
  return stage === "empty" ? "ยังไม่เริ่ม" : `${filledHoles(item)}/${HOLES} หลุม`;
}

/** What is needed on the day: how far every group is, and the QR they keep score from. */
export function GroupsSection({
  cards,
  event,
  groups,
  mode,
  phones,
  playerScoring,
  players,
  readiness,
}: {
  cards: Map<string, GroupCard>;
  event: { date: string; id: string; name: string };
  groups: ScoreGroup[];
  mode: ScorerMode;
  /** Players with a phone number on record: they can sign on the group's page. */
  phones: Set<string>;
  playerScoring: boolean;
  players: ScoringPlayer[];
  readiness: ReturnType<typeof linkReadiness>;
}) {
  const page = `/admin/events/${event.id}`;
  const rows = groups.map((group) => {
    const members = players.filter((player) => player.groupId === group.id).map((player) => ({ card: cards.get(player.registrationId)!, player }));
    return { group, members, progress: groupProgress(members.map((member) => member.card)) };
  });
  const count = (stage: GroupStage) => rows.filter((row) => row.progress.stage === stage).length;
  const state = [
    count("playing") ? `กำลังเล่น ${count("playing")} ก๊วน` : null,
    count("signing") ? `รอยืนยัน ${count("signing")} ก๊วน` : null,
    `ยืนยันครบแล้ว ${count("confirmed")}/${groups.length} ก๊วน`,
  ].filter(Boolean);
  // Groups that hand in paper need no QR and no word about it.
  const usesLinks = playerScoring || groups.some((group) => group.link);
  const withoutLink = groups.filter((group) => !group.link).length;
  const QrIcon = appIcons.qr;
  const ScoresIcon = appIcons.scores;

  const fixes: Record<LinkCheckTarget, { href: string; label: string }> = {
    cards: { href: "#cards", label: "ไปที่กรอกสกอร์" },
    event: { href: page, label: "เปิดกิจกรรม" },
    groups: { href: "#groups", label: "" },
    live: { href: "#live", label: "ไปเปิด" },
    pairing: { href: `${page}/pairing`, label: "ไปจัดก๊วน" },
    setup: { href: "#setup", label: "ไปที่กติกา" },
  };

  return (
    <section className={`${card} mt-6 scroll-mt-20`} id="groups">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
            <ScoresIcon className="size-5 text-ink-subtle" aria-hidden="true" /> สกอร์ของแต่ละก๊วน
          </h2>
          <p className="mt-1 text-sm text-ink-muted tabular-nums">{groups.length ? state.join(" · ") : "ยังไม่ได้จัดก๊วน"}</p>
        </div>
        {usesLinks && groups.length ? (
          <div className="flex flex-wrap gap-2">
            {withoutLink ? (
              <form action={createScoreLinks} className="contents">
                <input name="eventId" type="hidden" value={event.id} />
                <SubmitButton className={buttonClass("primary")} pendingText="กำลังสร้าง...">
                  <QrIcon className="size-4" aria-hidden="true" />
                  สร้าง QR {withoutLink === groups.length ? "ทุกก๊วน" : "ที่ยังไม่มี"} ({withoutLink})
                </SubmitButton>
              </form>
            ) : null}
            {withoutLink < groups.length ? (
              <Link className={buttonClass("secondary")} href={`${page}/scoring/qr`}>
                <Printer className="size-4" aria-hidden="true" />
                พิมพ์ QR ทุกก๊วน
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      {!groups.length ? null : usesLinks ? (
        <div data-link-readiness={readiness.working ? "working" : readiness.phase}>
          {readiness.problems.length ? (
            <StatusBanner className="mt-4" title={readiness.problems.some((problem) => problem.blocking) ? "ก๊วนยังกรอกสกอร์จาก QR ไม่ได้" : "กรอกจาก QR ได้ แต่ตรวจเรื่องนี้ก่อน"} tone="warning">
              <ul className="grid gap-1">
                {readiness.problems.map(({ id, target, text }) => (
                  <li key={id}>
                    {text}
                    {target && fixes[target].label ? (
                      <>
                        {" "}
                        <Link className="font-semibold underline underline-offset-4" href={fixes[target].href}>{fixes[target].label}</Link>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </StatusBanner>
          ) : (
            <p className="mt-3 text-sm text-ink">
              {readiness.working ? "QR ใช้ได้แล้ว ก๊วนสแกนแล้วกรอกสกอร์ได้เลย" : `พร้อมแล้ว QR เปิดให้กรอกเองวันแข่ง ${formatThaiDateLong(event.date)}`}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm text-ink-muted">
          เจ้าหน้าที่เป็นคนกรอกสกอร์ ถ้าจะให้ก๊วนสแกน QR แล้วกรอกเองบนมือถือ <a className="font-medium text-brand-600 hover:underline" href="#live">เปิดที่นี่</a>
        </p>
      )}

      {rows.length ? (
        <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map(({ group, members, progress }) => (
            <li className="flex scroll-mt-20 flex-col gap-3 rounded-lg border border-line p-4" data-score-group={group.no} data-stage={progress.stage} id={`group-${group.no}`} key={group.id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-h3 font-semibold text-ink">ก๊วน {group.no}</h3>
                  <p className="text-sm text-ink-muted tabular-nums">
                    {group.teeTime ? `${formatThaiTime(group.teeTime)} · ` : ""}เริ่มหลุม {group.startHole}
                  </p>
                </div>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {group.link && !group.link.enabled ? <StatusBadge tone="danger">ปิด QR ไว้</StatusBadge> : null}
                  <StatusBadge tone={stageTones[progress.stage]}>{groupStageLabels[progress.stage]}</StatusBadge>
                </div>
              </div>

              {members.length ? (
                <>
                  <ul className="grid gap-1 text-sm">
                    {members.map(({ card: item, player }) => (
                      <li className="flex items-baseline justify-between gap-3" key={player.registrationId}>
                        <span className="min-w-0 truncate text-ink">{staffPlayerName(player)}</span>
                        <span className="shrink-0 tabular-nums text-ink-muted">{cardText(item, phones.has(player.registrationId))}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="border-t border-line pt-2 text-sm text-ink-muted tabular-nums" data-group-progress>
                    กรอก {progress.filled}/{progress.holes} หลุม · ส่ง {progress.handedIn}/{progress.players} · เซ็น {progress.signed}/{progress.players} · ยืนยัน {progress.confirmed}/{progress.players}
                  </p>
                </>
              ) : (
                <p className="text-sm text-ink-muted">
                  ยังไม่มีผู้เล่นในก๊วนนี้ <Link className="font-medium text-brand-600 hover:underline" href={`${page}/pairing`}>จัดก๊วน</Link>
                </p>
              )}

              {progress.confirmable ? (
                <form action={confirmGroupCards}>
                  <input name="eventId" type="hidden" value={event.id} />
                  <input name="groupId" type="hidden" value={group.id} />
                  <ConfirmSubmitButton
                    className={`${buttonClass("primary")} w-full`}
                    confirmLabel={`ยืนยัน ${progress.confirmable} ใบ`}
                    details={
                      <ul className="grid gap-1">
                        {members.filter(({ card: item }) => item.handedIn).map(({ card: item, player }) => (
                          <li className="flex justify-between gap-3" key={player.registrationId}>
                            <span>{staffPlayerName(player)}</span>
                            <span className="font-semibold tabular-nums text-ink">{item.strokes.includes(null) ? "มีเก็บลูก" : item.strokes.reduce<number>((sum, value) => sum + (value ?? 0), 0)}</span>
                          </li>
                        ))}
                      </ul>
                    }
                    message="ใช้เมื่อผู้เล่นไม่มีเบอร์โทรในระบบ หรือเซ็นการ์ดกระดาษแล้ว ตรวจสกอร์รวมให้ตรงกับการ์ดก่อน ยืนยันแล้วก๊วนแก้สกอร์เองไม่ได้"
                    title={`ยืนยันการ์ดก๊วน ${group.no} แทนผู้เล่น`}
                    tone="primary"
                  >
                    ยืนยันทั้งก๊วน ({progress.confirmable} ใบ)
                  </ConfirmSubmitButton>
                </form>
              ) : null}

              {playerScoring && mode === "one" && members.length ? (
                <ScorerPicker
                  eventId={event.id}
                  group={{ id: group.id, no: group.no, scorer: members.some(({ player }) => player.registrationId === group.scorer) ? group.scorer : null }}
                  players={members.map(({ player }) => ({ id: player.registrationId, name: staffPlayerName(player) }))}
                />
              ) : null}

              {group.link ? <LinkControls event={event} group={group} link={group.link} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-canvas px-4 py-3">
          <p className="text-sm text-ink-muted">จัดก๊วนแล้ว ความคืบหน้าและ QR ของแต่ละก๊วนจะขึ้นที่นี่</p>
          <Link className={buttonClass("secondary", "sm")} href={`${page}/pairing`}>จัดก๊วน</Link>
        </div>
      )}
    </section>
  );
}

/** Copy a group's link, show its QR, and the two rare steps: a new one, or off for now. */
function LinkControls({ event, group, link }: { event: { id: string; name: string }; group: ScoreGroup; link: { enabled: boolean; token: string } }) {
  const change = (value: "new" | "off" | "on") => (
    <>
      <input name="eventId" type="hidden" value={event.id} />
      <input name="groupId" type="hidden" value={group.id} />
      <input name="change" type="hidden" value={value} />
    </>
  );
  return (
    <div className="mt-auto flex flex-wrap items-start gap-2">
      {link.enabled ? (
        <EventsCopyLinkButton label="คัดลอกลิงก์" path={`/score/${link.token}`} size="sm" title={`กรอกสกอร์ก๊วน ${group.no} ${event.name}`} />
      ) : (
        <form action={changeScoreLink}>
          {change("on")}
          <SubmitButton className={buttonClass("secondary", "sm")} pendingText="กำลังเปิด...">เปิด QR</SubmitButton>
        </form>
      )}
      <details className="group/qr min-w-0">
        <summary className={`${buttonClass("ghost", "sm")} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
          จัดการ QR<span className="sr-only"> ก๊วน {group.no}</span>
          <ChevronDown className="size-4 transition group-open/qr:rotate-180" aria-hidden="true" />
        </summary>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link className={buttonClass("secondary", "sm")} href={`/admin/events/${event.id}/scoring/qr?group=${group.no}`}>แสดงหรือพิมพ์ QR</Link>
          {link.enabled ? (
            <form action={changeScoreLink}>
              {change("off")}
              <SubmitButton className={buttonClass("secondary", "sm")} pendingText="กำลังปิด...">ปิด QR</SubmitButton>
            </form>
          ) : null}
          <form action={changeScoreLink}>
            {change("new")}
            <ConfirmSubmitButton
              className={buttonClass("danger", "sm")}
              confirmLabel="เปลี่ยน QR"
              message="QR และลิงก์ใบเดิมจะใช้ไม่ได้ทันที ต้องพิมพ์หรือส่งใบใหม่ให้ก๊วน สกอร์ที่กรอกแล้วยังอยู่ครบ"
              title={`เปลี่ยน QR ของก๊วน ${group.no}`}
            >
              เปลี่ยน QR ใหม่
            </ConfirmSubmitButton>
          </form>
        </div>
      </details>
    </div>
  );
}
