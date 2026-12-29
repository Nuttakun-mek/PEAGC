import Link from "next/link";
import { ChevronDown, Flag } from "lucide-react";

import { bulkPlayerTees, savePlayerTees } from "@/app/admin/events/[eventId]/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, buttonPrimary, fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import type { EventTee, EventTees } from "@/lib/events/tees";
import { appIcons } from "@/lib/icons";
import { isTeeColor, teeColorSwatch, teeDescription } from "@/lib/scoring/courses";
import { courseHandicap } from "@/lib/scoring/engine";
import { formatHandicap } from "@/lib/scoring/handicap";
import { genderFromTitlePrefix } from "@/lib/scoring/tees";

export type PlayerTeeRow = {
  /** แต้มต่อ shown on the event page (club handicap, else the club's starting value). */
  handicap: number | null;
  id: string;
  name: string;
};

function TeeDot({ color }: { color: string | null }) {
  if (!isTeeColor(color)) return null;
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3 shrink-0 rounded-full border border-ink-subtle/40"
      style={{ backgroundColor: teeColorSwatch[color] }}
    />
  );
}

/** Course handicap on a tee (before the competition's allowance), or null without ratings. */
function courseHcp(index: number | null, tee: EventTee | undefined) {
  if (index === null || !tee || tee.course_rating === null || tee.slope_rating === null) return null;
  return courseHandicap(index, tee.slope_rating, Number(tee.course_rating), tee.par.reduce((sum, value) => sum + value, 0));
}

/**
 * "ทีของผู้เล่น" on the event page: the event's default tee, a shortcut that puts women (title
 * prefix นาง / นางสาว) on another tee, and one tee select per player.
 */
export function EventsPlayerTees({
  canEdit,
  data,
  eventId,
  open,
  players,
}: {
  /** may change the event itself, where the course is chosen; others choose it with the competition's rules */
  canEdit: boolean;
  data: EventTees;
  eventId: string;
  open: boolean;
  players: PlayerTeeRow[];
}) {
  const SaveIcon = appIcons.save;
  const heading = (
    <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
      <Flag className="size-5 text-ink-subtle" aria-hidden="true" />
      ทีของผู้เล่น
    </h2>
  );

  if (!data.available) {
    return (
      <section className="mt-6 scroll-mt-20 rounded-xl border border-line bg-white p-5 shadow-card" id="tees">
        {heading}
        <StatusBanner className="mt-3" tone="warning">
          ตั้งทีรายคน (เช่น ผู้หญิงใช้ทีแดง) ใช้ได้หลังอัปเดตฐานข้อมูล ตอนนี้ทุกคนใช้ทีของกิจกรรม
        </StatusBanner>
      </section>
    );
  }

  const byId = new Map(data.tees.map((tee) => [tee.id, tee]));
  const defaultTee = data.defaultTeeId ? byId.get(data.defaultTeeId) : undefined;
  const others = data.tees.filter((tee) => tee.id !== data.defaultTeeId && !tee.archived_at);

  if (!data.courseId || !defaultTee) {
    return (
      <section className="mt-6 scroll-mt-20 rounded-xl border border-line bg-white p-5 shadow-card" id="tees">
        {heading}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-canvas px-4 py-3">
          <p className="text-sm text-ink-muted">ยังไม่ได้เลือกสนามและทีของกิจกรรม เลือกก่อน แล้วจึงตั้งทีรายคนได้</p>
          <Link className={buttonClass("secondary", "sm")} href={canEdit ? `/admin/events?edit=${eventId}#setup-course` : `/admin/events/${eventId}/scoring#setup`}>
            เลือกสนามและที
          </Link>
        </div>
      </section>
    );
  }

  const rows = players.map((player) => {
    const stored = data.registrations.get(player.id);
    const teeId = stored?.courseTeeId ?? null;
    return { ...player, gender: genderFromTitlePrefix(stored?.titlePrefix), teeId, titlePrefix: stored?.titlePrefix ?? null };
  });
  const onOther = rows.filter((row) => row.teeId && row.teeId !== data.defaultTeeId).length;
  const women = rows.filter((row) => row.gender === "female").length;
  const unknown = rows.filter((row) => row.gender === null).length;
  const suggested = others.find((tee) => tee.color === "red") ?? others[0];

  return (
    <section className="mt-6 scroll-mt-20 rounded-xl border border-line bg-white shadow-card" id="tees">
      <div className="border-b border-line p-5">
        {heading}
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-muted">
          <span>ทีหลัก</span>
          <TeeDot color={defaultTee.color} />
          <span className="font-medium text-ink">{data.courseName ? `${data.courseName} · ` : ""}{teeDescription(defaultTee)}</span>
          <span>
            · ใช้ทีอื่น <span className="tabular-nums">{onOther}</span> คน · แต้มต่อสนามคิดจาก Course rating และ Slope ของทีที่แต่ละคนตี
          </span>
        </p>
      </div>

      {!others.length ? (
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="text-sm text-ink-muted">สนามนี้มีทีเดียว ทุกคนใช้ทีนี้ เพิ่มทีอื่น (เช่น ทีแดง) ในหน้าสนามก่อน</p>
          <Link className={buttonClass("secondary", "sm")} href="/admin/events/courses">
            สนามและที
          </Link>
        </div>
      ) : !rows.length ? (
        <p className="p-5 text-sm text-ink-muted">ยังไม่มีผู้เล่น ตั้งทีได้เมื่อมีคนสมัคร</p>
      ) : (
        <>
          <div className="grid gap-4 border-b border-line p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <form action={bulkPlayerTees} className="grid gap-3 sm:grid-cols-[minmax(0,20rem)_auto] sm:items-end">
              <input name="eventId" type="hidden" value={eventId} />
              <input name="mode" type="hidden" value="female" />
              <label className="block">
                <span className={fieldLabel}>ผู้หญิง (คำนำหน้า นาง / นางสาว) ใช้ที</span>
                <select className={fieldInputClass("md")} defaultValue={suggested?.id} name="teeId">
                  {others.map((tee) => (
                    <option key={tee.id} value={tee.id}>{teeDescription(tee)}</option>
                  ))}
                </select>
              </label>
              <ConfirmSubmitButton
                className={buttonPrimary}
                confirmLabel="ตั้งที"
                disabled={!women}
                message={`ตั้งทีให้ผู้เล่นที่คำนำหน้าเป็นผู้หญิง ${women} คน? คนที่ตั้งทีไว้แล้วจะถูกเปลี่ยนด้วย`}
                title="ผู้หญิงใช้ทีอื่น"
                tone="primary"
              >
                ตั้งให้ <span className="tabular-nums">{women}</span> คน
              </ConfirmSubmitButton>
              <p className={`${fieldHint} sm:col-span-2`}>
                ดูจากคำนำหน้าในทะเบียนสมาคม หรือที่กรอกในใบสมัคร
                {unknown ? <> · ไม่มีคำนำหน้าหรือเป็นยศ/ตำแหน่ง <span className="tabular-nums">{unknown}</span> คน ตั้งเองในรายชื่อด้านล่าง</> : null}
              </p>
            </form>
            {onOther ? (
              <form action={bulkPlayerTees}>
                <input name="eventId" type="hidden" value={eventId} />
                <input name="mode" type="hidden" value="reset" />
                <ConfirmSubmitButton
                  className={buttonClass("secondary", "md")}
                  confirmLabel="ทุกคนใช้ทีหลัก"
                  message={`ให้ ${onOther} คนที่ใช้ทีอื่นกลับมาใช้ทีหลัก (${defaultTee.name})?`}
                >
                  ทุกคนใช้ทีหลัก
                </ConfirmSubmitButton>
              </form>
            ) : null}
          </div>

          <details className="group/tees" open={open}>
            <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-medium text-brand-600">
              ตั้งทีรายคน <span className="tabular-nums text-ink-subtle">({rows.length} คน)</span>
              <ChevronDown className="ml-auto size-4 transition group-open/tees:rotate-180" aria-hidden="true" />
            </summary>
            <form action={savePlayerTees} className="border-t border-line">
              <input name="eventId" type="hidden" value={eventId} />
              <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_6rem_14rem_7rem] gap-4 bg-canvas px-5 py-2 text-xs font-medium text-ink-subtle md:grid">
                <span>ผู้เล่น</span>
                <span>คำนำหน้า</span>
                <span>ที</span>
                <span className="text-right">แต้มต่อสนาม</span>
              </div>
              <ul className="divide-y divide-line">
                {rows.map((row) => {
                  const tee = byId.get(row.teeId ?? "") ?? defaultTee;
                  const hcp = courseHcp(row.handicap, tee);
                  return (
                    <li className="grid gap-2 px-5 py-2.5 md:grid-cols-[minmax(0,1fr)_6rem_14rem_7rem] md:items-center md:gap-4" key={row.id}>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink">{row.name}</p>
                        <p className="text-xs text-ink-subtle md:hidden">
                          {row.titlePrefix ?? "ไม่มีคำนำหน้า"} · แต้มต่อ <span className="tabular-nums">{formatHandicap(row.handicap, "–")}</span>
                          {hcp !== null ? <> · แต้มต่อสนาม <span className="tabular-nums">{hcp}</span></> : null}
                        </p>
                      </div>
                      <span className="hidden text-sm text-ink-muted md:block">{row.titlePrefix ?? "–"}</span>
                      <div>
                        <label className="sr-only" htmlFor={`tee-${row.id}`}>ทีของ {row.name}</label>
                        <select
                          className={fieldInputClass("sm", { margin: false })}
                          defaultValue={row.teeId && row.teeId !== data.defaultTeeId ? row.teeId : ""}
                          id={`tee-${row.id}`}
                          name={`tee-${row.id}`}
                        >
                          <option value="">ทีหลัก ({defaultTee.name})</option>
                          {data.tees
                            .filter((option) => option.id !== data.defaultTeeId && (!option.archived_at || option.id === row.teeId))
                            .map((option) => (
                              <option key={option.id} value={option.id}>{option.name}</option>
                            ))}
                        </select>
                      </div>
                      <span className="hidden text-right text-sm tabular-nums text-ink md:block">
                        {hcp ?? <span className="text-ink-subtle">–</span>}
                        {hcp !== null && row.handicap !== null ? <span className="text-xs text-ink-subtle"> ({formatHandicap(row.handicap)})</span> : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
                <p className="text-sm text-ink-subtle">แต้มต่อสนาม = แต้มต่อ × Slope ÷ 113 + (Course rating − พาร์) ก่อนหักสัดส่วนแต้มต่อของการแข่งขัน</p>
                <SubmitButton className={buttonPrimary}>
                  <SaveIcon className="size-4" aria-hidden="true" />
                  บันทึกที
                </SubmitButton>
              </div>
            </form>
          </details>
        </>
      )}
    </section>
  );
}
