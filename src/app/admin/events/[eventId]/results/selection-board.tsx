"use client";

import { useEffect, useState } from "react";

import { Hh69SaveBar } from "@/components/hh69/admin-save-bar";
import { StatusBanner } from "@/components/status-banner";
import { buttonClass, fieldInputClass } from "@/components/ui/styles";
import { useFormAnswer } from "@/components/use-form-answer";
import { type SelectionResult, selectionLabels, selectionResults } from "@/lib/entries/labels";
import {
  type SelectionCandidate,
  type SelectionChoice,
  type SelectionDivision,
  cardStateLabels,
  countChoices,
  differsFromSuggestion,
  startingChoices,
  suggestedChoices,
  tieText,
} from "@/lib/events/selection";

import { saveSelection } from "./actions";

const NOT_SAVED = "ยังไม่ได้บันทึกรายชื่อคัดเลือกที่แก้ไว้ ถ้าทำต่อ การแก้ไขจะหายไป ทำต่อไหม";

const rowTint: Record<SelectionResult, string> = { not_selected: "", reserve: "bg-info-bg", selected: "bg-success-bg" };

/**
 * Who is chosen, one line per person in the order of the ranking. It opens with what the system
 * suggests until something has been saved. Key it by what was saved, so it starts clean after a save.
 */
export function SelectionBoard({
  divisions,
  eventId,
  readOnly,
  requireClubMember,
  saved,
  scoreLabel,
}: {
  divisions: SelectionDivision[];
  eventId: string;
  readOnly: boolean;
  requireClubMember: boolean;
  saved: Record<string, { note: string | null; result: SelectionResult }>;
  scoreLabel: string;
}) {
  const { banner, formRef, onSubmit, pending } = useFormAnswer(saveSelection);
  const [opened] = useState(() => startingChoices(divisions, saved));
  const [choices, setChoices] = useState(opened);
  const [touched, setTouched] = useState(false);
  const firstTime = !Object.keys(saved).length;

  // Sending another form of the page (places, prizes) loads the page again: the saved list would be
  // back without a word, with the button that announces it. The save bar asks only before leaving.
  useEffect(() => {
    if (!touched) return;
    const askFirst = (event: SubmitEvent) => {
      if (event.target === formRef.current || window.confirm(NOT_SAVED)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("submit", askFirst, true);
    return () => document.removeEventListener("submit", askFirst, true);
  }, [formRef, touched]);

  const suggested = Object.entries(suggestedChoices(divisions)).filter(([, suggestion]) => suggestion !== null);
  const changedFromRanking = suggested.some(([id, suggestion]) => choices[id] !== suggestion);
  const openedLines = Object.fromEntries(Object.entries(opened).map(([id, result]) => [id, { note: saved[id]?.note ?? null, result }]));

  const line = (person: SelectionCandidate, rank: number | null, suggestion: SelectionChoice) => {
    const choice = choices[person.id] ?? null;
    const facts = [
      person.groupNo ? `ก๊วน ${person.groupNo}` : null,
      person.card === "ranked" ? null : cardStateLabels[person.card],
      requireClubMember && !person.isMember ? "ยังไม่เป็นสมาชิกชมรม" : null,
    ].filter(Boolean);
    const note = saved[person.id]?.note ?? "";
    return (
      <li
        className={`grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 sm:px-4 lg:grid-cols-[2rem_minmax(0,1fr)_3rem_13rem_16rem] ${choice ? rowTint[choice] : ""}`}
        data-selection-row={person.name}
        key={person.id}
      >
        <span className="text-center text-base font-semibold tabular-nums text-ink">
          <span className="sr-only">{rank ? "อันดับ " : "ไม่มีอันดับ"}</span>
          {rank ?? <span aria-hidden="true">–</span>}
        </span>
        <div className="min-w-0">
          <p className="break-words font-medium text-ink">{person.name}</p>
          {facts.length ? <p className="text-sm text-ink-muted">{facts.join(" · ")}</p> : null}
          {differsFromSuggestion(suggestion, choice) ? <p className="text-sm font-medium text-warning">ต่างจากอันดับ ระบบเสนอ{selectionLabels[suggestion!]}</p> : null}
        </div>
        <span className="text-right text-base font-semibold tabular-nums text-ink">{person.score ?? ""}</span>
        <select
          aria-label={`ผลคัดเลือกของ ${person.name}`}
          className={`${fieldInputClass("md", { margin: false })} max-lg:col-span-2 max-lg:col-start-2`}
          disabled={readOnly}
          name={`result-${person.id}`}
          onChange={(event) => setChoices({ ...choices, [person.id]: (event.target.value || null) as SelectionChoice })}
          value={choice ?? ""}
        >
          <option value="">ยังไม่ตัดสิน</option>
          {selectionResults.map((result) => (
            <option key={result} value={result}>{selectionLabels[result]}</option>
          ))}
        </select>
        <details className="max-lg:col-span-2 max-lg:col-start-2" open={Boolean(note)}>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-brand-600 lg:min-h-9">หมายเหตุ</summary>
          <input
            aria-label={`หมายเหตุถึง ${person.name}`}
            className={fieldInputClass("md", { margin: false })}
            defaultValue={note}
            disabled={readOnly || !choice}
            maxLength={200}
            name={`note-${person.id}`}
            placeholder="เจ้าตัวจะเห็นข้อความนี้"
          />
        </details>
      </li>
    );
  };

  return (
    <form
      className="grid gap-6"
      // The part that announces the list waits while this is set (see selection-section.tsx).
      data-unsaved={touched || firstTime ? "" : undefined}
      onChange={() => setTouched(true)}
      onSubmit={onSubmit}
      ref={formRef}
    >
      {banner}
      <input name="eventId" type="hidden" value={eventId} />
      <input name="opened" type="hidden" value={JSON.stringify(openedLines)} />
      <p className="text-sm text-ink-muted">เรียงตามอันดับ ตัวเลขท้ายชื่อคือ{scoreLabel}</p>
      {divisions.map((division) => {
        const counts = countChoices(division, choices);
        return (
          <section aria-label={division.name || "ผู้เล่นทุกคน"} key={division.key}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="text-h3 font-semibold text-ink">{division.name || "ผู้เล่นทุกคน"}</h3>
              <p aria-live="polite" className="text-sm tabular-nums text-ink-muted">
                ตัวจริง <span className="font-semibold text-ink">{counts.selected}/{division.slots.main}</span> · ตัวสำรอง{" "}
                <span className="font-semibold text-ink">{counts.reserve}/{division.slots.reserve}</span>
                {counts.undecided ? ` · ยังไม่ตัดสิน ${counts.undecided}` : ""}
              </p>
            </div>
            {division.ties.map((tie) => (
              <StatusBanner className="mt-3" key={tie.rank} title={tieText(tie)} tone="warning">
                เทียบสกอร์ย้อนหลัง (Countback) แล้วยังเท่ากัน ระบบจึงไม่เลือกให้ กรรมการตัดสินในรายชื่อด้านล่าง
              </StatusBanner>
            ))}
            {division.ranked.length ? (
              <ol className="mt-3 divide-y divide-line overflow-hidden rounded-lg border border-line">
                {division.ranked.map((person) => line(person, person.rank, person.suggestion))}
              </ol>
            ) : (
              <p className="mt-3 rounded-lg bg-canvas px-4 py-3 text-sm text-ink-muted">ยังไม่มีการ์ดที่ยืนยันแล้ว ระบบจะเสนอรายชื่อเมื่อยืนยันการ์ดในหน้าสกอร์</p>
            )}
            {division.unranked.length ? (
              <>
                <h4 className="mt-4 text-sm font-semibold text-ink">ยังไม่มีอันดับ ระบบไม่เลือกให้</h4>
                <ul className="mt-1.5 divide-y divide-line overflow-hidden rounded-lg border border-line">
                  {division.unranked.map((person) => line(person, null, null))}
                </ul>
              </>
            ) : null}
          </section>
        );
      })}
      {readOnly ? null : (
        <>
          {changedFromRanking ? (
            <button
              className={`${buttonClass("secondary", "sm")} w-full sm:w-fit`}
              onClick={() => {
                setChoices({ ...choices, ...Object.fromEntries(suggested) });
                setTouched(true);
              }}
              type="button"
            >
              ตั้งทุกคนตามอันดับล่าสุด
            </button>
          ) : null}
          <Hh69SaveBar disabled={false} hint={firstTime ? "รายชื่อนี้ระบบเสนอตามอันดับ บันทึกเพื่อยืนยัน" : "แก้แล้วกดบันทึก"} label="บันทึกผลคัดเลือก" pending={pending} />
        </>
      )}
    </form>
  );
}
