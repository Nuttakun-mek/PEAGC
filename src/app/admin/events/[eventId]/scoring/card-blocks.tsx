"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { ScoreKeypad } from "@/components/events-score-keypad";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";
import { sumPars } from "@/lib/scoring/courses";

import { confirmEntryAsStaff, saveScoreEntry, verifyScoreEntry } from "./actions";

/** One player's card, worked out on the server. */
export type CardRow = {
  /** The 18 boxes: "5", "X" or "". */
  boxes: string[];
  clubHandicap: string;
  /** The card staff can confirm; none while the group is still typing. */
  entryId: string | null;
  /** "ก๊วน 3 · หญิง · ทีแดง · แต้มต่อ (HC) 12.4 · 2 การ์ด · ก๊วนกรอก" */
  facts: string;
  name: string;
  /** "ก๊วนกรอกแล้ว 12/18 หลุม" */
  note: string | null;
  /** Par and SI of the tee this player plays. */
  pars: number[];
  registrationId: string;
  signed: { marker: boolean; player: boolean };
  startHole: number | null;
  strokeIndex: number[];
  total: number | null;
  /** An older card of this player counts in the ranking now. */
  verifiedBefore: boolean;
};

export type CardBlock = {
  name: "waiting" | "open" | "confirmed";
  rows: CardRow[];
  title: string;
  unfolded: boolean;
};

type RowProps = { block: CardBlock["name"]; eventId: string; row: CardRow };

/** Tiny 18-hole grid cells: `input-compact` opts out of the global 16px input size. */
const cell =
  "input-compact h-8 w-9 rounded border border-line bg-white text-center text-sm tabular-nums text-ink outline-none invalid:border-danger invalid:bg-danger-bg focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15";

/** One list of cards. Every row has 18 boxes, so a folded list is drawn when somebody opens it. */
export function CardList({ block: { name, rows, title, unfolded }, eventId, pars }: { block: CardBlock; eventId: string; pars: number[] }) {
  const [opened, setOpened] = useState(unfolded);
  const noteOpen = (details: HTMLDetailsElement | null) => {
    if (details?.open) setOpened(true);
  };

  return (
    <details
      className="group/block min-w-0 rounded-lg border border-line"
      data-card-block={name}
      onToggle={(event) => noteOpen(event.currentTarget)}
      open={unfolded}
      // Somebody may have opened it before this script had started.
      ref={noteOpen}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
        <h3 className="text-base font-semibold text-ink">
          {title} <span className="font-normal tabular-nums text-ink-muted">{rows.length} คน</span>
        </h3>
        <ChevronDown className="size-4 text-ink-subtle transition group-open/block:rotate-180" aria-hidden="true" />
      </summary>

      {opened || unfolded ? (
        <>
          {/* Phones: one row per player, the keypad does the typing. */}
          <ul className="divide-y divide-line border-t border-line px-4 md:hidden">
            {rows.map((row) => <PhoneRow block={name} eventId={eventId} key={row.registrationId} row={row} />)}
          </ul>

          <div className="hidden overflow-x-auto border-t border-line px-4 pb-2 md:block">
            <table className="min-w-full text-sm">
              <caption className="sr-only">{title}</caption>
              <thead>
                <tr className="text-xs text-ink-subtle">
                  <th className="sticky left-0 z-10 bg-white py-2 pr-3 text-left font-medium" scope="col">ผู้เล่น</th>
                  {pars.map((_, i) => <th className="w-9 text-center font-semibold tabular-nums text-ink-muted" key={i} scope="col">{i + 1}</th>)}
                  <th className="px-2 text-center font-medium" scope="col">สกอร์รวม</th>
                  <th className="px-2 text-left font-medium" scope="col">สถานะ</th>
                  <th className="px-2 text-left font-medium" scope="col">บันทึก</th>
                </tr>
                <tr className="text-xs text-ink-subtle">
                  <th className="sticky left-0 z-10 bg-white pb-2 pr-3 text-left font-medium" scope="row">พาร์</th>
                  {pars.map((par, i) => <td className="pb-2 text-center tabular-nums" key={i}>{par}</td>)}
                  <td className="pb-2 text-center tabular-nums">{sumPars(pars)}</td>
                  <td />
                  <td />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => <TableRow block={name} eventId={eventId} key={row.registrationId} row={row} />)}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </details>
  );
}

const started = (row: CardRow) => row.boxes.some(Boolean);

function CardStatus({ block, row }: Omit<RowProps, "eventId">) {
  if (block === "confirmed") return <StatusBadge kind="score" status="verified">ยืนยันแล้ว</StatusBadge>;
  if (!row.entryId) return <StatusBadge kind="score" status="not_entered">{started(row) ? "ยังไม่ส่งการ์ด" : "ยังไม่มีสกอร์"}</StatusBadge>;
  return (
    <div>
      <StatusBadge kind="score" status="submitted">{row.verifiedBefore ? "การ์ดใหม่รอยืนยัน" : "รอยืนยัน"}</StatusBadge>
      <p className="mt-1 whitespace-nowrap text-xs text-ink-subtle">
        ผู้เล่น {row.signed.player ? "เซ็นแล้ว" : "ยังไม่เซ็น"} · marker {row.signed.marker ? "เซ็นแล้ว" : "ยังไม่เซ็น"}
      </p>
    </div>
  );
}

/** Staff take the card as it is, without waiting for signatures. */
function VerifyButton({ block, className, eventId, row }: RowProps & { className: string }) {
  if (block !== "waiting" || !row.entryId) return null;
  return (
    <form action={verifyScoreEntry}>
      <input name="eventId" type="hidden" value={eventId} />
      <input name="entryId" type="hidden" value={row.entryId} />
      <button className={className} title="ยืนยันโดยเจ้าหน้าที่โดยไม่ต้องรอผู้เล่นและ marker" type="submit">
        {row.verifiedBefore ? "ยืนยันการ์ดล่าสุด" : "ยืนยันการ์ดนี้"}
      </button>
    </form>
  );
}

function PhoneRow({ block, eventId, row }: RowProps) {
  return (
    <li className="grid gap-2 py-3" id={`card-m-${row.registrationId}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-ink">{row.name}</p>
          <p className="text-xs tabular-nums text-ink-subtle">
            {row.facts}
            {row.total !== null ? <> · สกอร์รวม <span className="font-semibold text-ink">{row.total}</span></> : null}
          </p>
          {row.note ? <p className="text-xs font-medium text-info" data-live-note>{row.note}</p> : null}
        </div>
        <CardStatus block={block} row={row} />
      </div>
      <VerifyButton block={block} className={`${buttonClass("primary")} w-full`} eventId={eventId} row={row} />
      <ScoreKeypad
        action={saveScoreEntry}
        eventId={eventId}
        initialValues={row.boxes}
        // Other numbers to start from: the keypad begins again, closed.
        key={row.entryId ?? row.boxes.join()}
        pars={row.pars}
        playerName={row.name}
        registrationId={row.registrationId}
        startHole={row.startHole}
        strokeIndex={row.strokeIndex}
        triggerClassName={`${buttonClass(block === "open" ? "primary" : "secondary")} w-full`}
        triggerLabel={started(row) ? "แก้สกอร์ทีละหลุม" : "กรอกสกอร์ทีละหลุม"}
      />
    </li>
  );
}

function TableRow({ block, eventId, row }: RowProps) {
  const formId = `card-form-${row.registrationId}`;
  const { marker, player } = row.signed;
  return (
    <tr className="scroll-mt-20" id={`card-${row.registrationId}`}>
      <td className="sticky left-0 z-10 bg-white py-2 pr-3">
        <p className="whitespace-nowrap font-semibold text-ink">{row.name}</p>
        <p className="whitespace-nowrap text-xs tabular-nums text-ink-subtle" title={`แต้มต่อชมรม ${row.clubHandicap}`}>{row.facts}</p>
        {row.note ? <p className="whitespace-nowrap text-xs font-medium text-info" data-live-note>{row.note}</p> : null}
      </td>
      {row.boxes.map((value, i) => (
        <td className="px-0.5" key={i}>
          <input
            aria-label={`${row.name} หลุม ${i + 1}`}
            autoComplete="off"
            className={cell}
            defaultValue={value}
            form={formId}
            inputMode="numeric"
            name={`h${i + 1}`}
            // Checked here so a slip of the finger does not cost the 17 other numbers.
            pattern="[1-9]|1[0-9]|20|[xX]|-"
            title="เลข 1-20 หรือ X ถ้าเก็บลูก"
          />
        </td>
      ))}
      <td className="px-2 text-center font-semibold tabular-nums text-ink">{row.total ?? <span className="sr-only">ไม่มีสกอร์รวม</span>}</td>
      <td className="px-2"><CardStatus block={block} row={row} /></td>
      <td className="min-w-64 px-2 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <form action={saveScoreEntry} className="flex items-center gap-2" id={formId}>
            <input name="eventId" type="hidden" value={eventId} />
            <input name="registrationId" type="hidden" value={row.registrationId} />
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 whitespace-nowrap text-xs text-ink-muted sm:min-h-9">
              <input className="size-5 shrink-0 accent-brand-600" name="verifyNow" type="checkbox" /> ยืนยันทันที
            </label>
            <button className={buttonClass("primary", "sm")} type="submit">
              <appIcons.save className="size-4" aria-hidden="true" />
              บันทึก
            </button>
          </form>
          {block === "waiting" && row.entryId && !marker ? (
            <form action={confirmEntryAsStaff}>
              <input name="eventId" type="hidden" value={eventId} />
              <input name="entryId" type="hidden" value={row.entryId} />
              <input name="role" type="hidden" value={player ? "marker" : "player"} />
              <button className={buttonClass("secondary", "sm")} type="submit">{player ? "marker ยืนยัน" : "ผู้เล่นยืนยัน"}</button>
            </form>
          ) : null}
          <VerifyButton block={block} className={buttonClass("ghost", "sm")} eventId={eventId} row={row} />
        </div>
      </td>
    </tr>
  );
}
