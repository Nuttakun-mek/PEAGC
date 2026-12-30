"use client";

import { ChevronDown, Shuffle } from "lucide-react";
import { useState } from "react";

import { drawPairings } from "@/app/admin/events/[eventId]/pairing/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import type { PairingEvent } from "@/components/events-pairing-board";
import { Hh69TimePicker } from "@/components/hh69/pickers";
import { SubmitButton } from "@/components/submit-button";
import { MoreSettings } from "@/components/ui/more-settings";
import { buttonClass, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import type { FlightMode, FlightRange } from "@/lib/events/flights";
import type { BoardGroup, BoardPlayer } from "@/lib/events/pairing-board";
import { type DrawSettings, drawProblems, groupSizesText, planDraw } from "@/lib/events/pairing-draw";

const mixes: { hint: string; label: string; value: DrawSettings["mix"] }[] = [
  { hint: "แต่ละก๊วนมีแต้มต่อเฉลี่ยใกล้กัน", label: "คละฝีมือ", value: "balanced" },
  { hint: "คนแต้มต่อใกล้กันอยู่ก๊วนเดียวกัน", label: "ฝีมือใกล้กัน", value: "handicap" },
  { hint: "คนสมัครก่อนอยู่ก๊วนแรก", label: "ตามลำดับสมัคร", value: "registration" },
  { hint: "มีแต่เวลาและหลุม ลากผู้เล่นลงเอง", label: "สร้างก๊วนว่าง", value: "empty" },
];

/**
 * "จัดให้อัตโนมัติ": how to mix and when to start, then one press. It says what the answers make
 * before anything is written; the server makes the same plan from the same function.
 */
export function EventsPairingDraw({ event, groups, players, ranges }: { event: PairingEvent; groups: BoardGroup[]; players: BoardPlayer[]; ranges: FlightRange[] }) {
  const { divisions } = event;
  const [settings, setSettings] = useState<DrawSettings>({
    firstTeeTime: event.teeOffTime?.slice(0, 5) ?? "07:00",
    flights: "single",
    groupCount: Math.ceil(players.length / 4) || 1,
    groupSize: 4,
    intervalMinutes: 8,
    mix: players.length ? "balanced" : "empty",
    separateDivisions: divisions.length > 1,
    start: "one_tee",
  });
  const [paidOnly, setPaidOnly] = useState(false);
  const set = (change: Partial<DrawSettings>) => setSettings({ ...settings, ...change });

  const { mix, start } = settings;
  const unpaid = players.filter((player) => player.unpaid).length;
  const plan = planDraw(paidOnly ? players.filter((player) => !player.unpaid) : players, settings, { divisions, ranges });
  const made = "error" in plan ? [] : plan.groups;
  const replaces = groups.length ? `ก๊วนเดิม ${groups.length} ก๊วนจะถูกแทนที่ รวมการย้ายและหมายเหตุ${event.publishedAt ? " ผู้เล่นเห็นผังใหม่ทันทีเพราะประกาศไปแล้ว" : ""}` : "";
  const label = mix === "empty" ? `สร้างก๊วนว่าง ${made.length} ก๊วน` : `จัด ${made.flatMap((group) => group.playerIds).length} คน ลง ${made.length} ก๊วน`;

  return (
    <details className="group/draw scroll-mt-20 rounded-xl border border-line bg-white shadow-card" id="draw" open={!groups.length}>
      <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
            <Shuffle aria-hidden="true" className="size-5 text-ink-subtle" />
            จัดให้อัตโนมัติ
          </h2>
          <p className="text-sm text-ink-muted">{groups.length ? "จัดใหม่ทั้งหมด แทนก๊วนที่มีอยู่" : "เลือกวิธีจัดและเวลา แล้วลากปรับเองได้ทีหลัง"}</p>
        </div>
        <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-ink-subtle transition group-open/draw:rotate-180" />
      </summary>

      <form action={drawPairings} className="grid gap-5 border-t border-line p-4 sm:p-5">
        <input name="eventId" type="hidden" value={event.id} />
        <fieldset>
          <legend className={fieldLabel}>จัดแบบไหน</legend>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {mixes.map((item) => (
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2.5 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50" key={item.value}>
                <input checked={mix === item.value} className="mt-0.5 size-5 shrink-0 accent-brand-600" name="mix" onChange={() => set({ mix: item.value })} type="radio" value={item.value} />
                <span>
                  <span className="block text-sm font-semibold text-ink">{item.label}</span>
                  <span className="block text-sm text-ink-muted">{item.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {divisions.length > 1 && mix !== "empty" ? (
            <label className="mt-2 flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm text-ink">
              <input checked={settings.separateDivisions} className="size-5 shrink-0 accent-brand-600" name="separateDivisions" onChange={(change) => set({ separateDivisions: change.target.checked })} type="checkbox" />
              แยก {divisions.join(" / ")} คนละก๊วน
            </label>
          ) : null}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label>
            <span className={fieldLabel}>ออกตัวแบบไหน</span>
            <select className={fieldInput} name="start" onChange={(change) => set({ start: change.target.value as DrawSettings["start"] })} value={start}>
              <option value="one_tee">เรียงเวลาจากหลุม 1</option>
              <option value="two_tees">หลุม 1 และ 10 พร้อมกัน</option>
              <option value="shotgun">Shotgun เริ่มพร้อมกันคนละหลุม</option>
            </select>
          </label>
          <div>
            <span className={fieldLabel}>{start === "shotgun" ? "เวลาเริ่ม" : "เวลาของก๊วนแรก"}</span>
            <div className="mt-1.5">
              <Hh69TimePicker anyMinute aria-label="เวลาของก๊วนแรก" name="firstTeeTime" onChange={(firstTeeTime) => set({ firstTeeTime })} required value={settings.firstTeeTime} />
            </div>
          </div>
          {start === "shotgun" ? null : (
            <label>
              <span className={fieldLabel}>ห่างกันกี่นาที</span>
              <NumberInput max={60} name="intervalMinutes" onChange={(intervalMinutes) => set({ intervalMinutes })} value={settings.intervalMinutes} />
            </label>
          )}
          {mix === "empty" ? (
            <label>
              <span className={fieldLabel}>กี่ก๊วน</span>
              <NumberInput max={60} name="groupCount" onChange={(groupCount) => set({ groupCount })} value={settings.groupCount} />
            </label>
          ) : null}
        </div>

        <MoreSettings hint={mix === "empty" ? "จำนวนคนต่อก๊วน" : unpaid ? "คนต่อก๊วน ไฟลท์ เฉพาะคนที่ชำระแล้ว" : "คนต่อก๊วน ไฟลท์"}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label>
              <span className={fieldLabel}>คนต่อก๊วน ไม่เกิน</span>
              <select className={fieldInput} name="groupSize" onChange={(change) => set({ groupSize: Number(change.target.value) })} value={settings.groupSize}>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((size) => (
                  <option key={size}>{size}</option>
                ))}
              </select>
              <span className={fieldHint}>ปกติ 4 คน เกินนี้ถามสนามก่อน</span>
            </label>
            {mix === "empty" ? null : (
              <label>
                <span className={fieldLabel}>แบ่งไฟลท์ตามแต้มต่อ</span>
                <select className={fieldInput} name="flights" onChange={(change) => set({ flights: change.target.value as FlightMode })} value={settings.flights}>
                  <option value="single">ไม่แบ่ง</option>
                  <option value="thirds">A B C จำนวนคนเท่ากัน</option>
                  {ranges.length ? <option value="ranges">ตามช่วงแต้มต่อในกติกา</option> : null}
                </select>
                <span className={fieldHint}>คนต่างไฟลท์ไม่อยู่ก๊วนเดียวกัน</span>
              </label>
            )}
          </div>
          {unpaid && mix !== "empty" ? (
            <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm text-ink">
              <input checked={paidOnly} className="size-5 shrink-0 accent-brand-600" name="paidOnly" onChange={(change) => setPaidOnly(change.target.checked)} type="checkbox" />
              จัดเฉพาะคนที่ยอดเงินเรียบร้อยแล้ว เว้นอีก {unpaid} คนไว้ก่อน
            </label>
          ) : null}
        </MoreSettings>

        <div aria-live="polite" className="rounded-lg bg-canvas px-4 py-3 text-sm" data-draw-preview>
          {"error" in plan ? (
            <p className="font-medium text-warning">{drawProblems[plan.error]}</p>
          ) : (
            <>
              <p className="font-semibold tabular-nums text-ink">
                ได้ {made.length} ก๊วน{mix === "empty" ? "" : ` (${groupSizesText(made.map((group) => group.playerIds.length))})`} · {timesText(made.map((group) => group.tee_time))}
              </p>
              {replaces ? <p className="text-ink-muted">{replaces}</p> : null}
            </>
          )}
        </div>

        {groups.length ? (
          <ConfirmSubmitButton
            className={`${buttonClass("primary")} w-full sm:w-fit`}
            confirmLabel="จัดใหม่ทั้งหมด"
            disabled={!made.length}
            message={replaces}
            title={`${label}?`}
            tone="primary"
          >
            <Shuffle aria-hidden="true" className="size-4" />
            {label}
          </ConfirmSubmitButton>
        ) : (
          <SubmitButton className={`${buttonClass("primary")} w-full sm:w-fit`} disabled={!made.length} pendingText="กำลังจัด...">
            <Shuffle aria-hidden="true" className="size-4" />
            {label}
          </SubmitButton>
        )}
      </form>
    </details>
  );
}

function NumberInput({ max, name, onChange, value }: { max: number; name: string; onChange: (value: number) => void; value: number }) {
  return <input className={`${fieldInput} tabular-nums`} inputMode="numeric" max={max} min={1} name={name} onChange={(event) => onChange(Number(event.target.value))} required type="number" value={value || ""} />;
}

/** First and last time, or the one time when everybody starts together. */
function timesText(times: string[]) {
  const [first, last] = [times[0], times.at(-1)];
  return first === last ? `เริ่ม ${first} น.` : `ก๊วนแรก ${first} น. ก๊วนสุดท้าย ${last} น.`;
}
