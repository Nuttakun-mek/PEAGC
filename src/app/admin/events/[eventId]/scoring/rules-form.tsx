"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { EventCourseScorecard } from "@/components/event-course-scorecard";
import { HoleGrid } from "@/components/events-hole-grid";
import { SubmitButton } from "@/components/submit-button";
import { MoreSettings } from "@/components/ui/more-settings";
import { buttonClass, fieldHint, fieldInput, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import { useFormAnswer } from "@/components/use-form-answer";
import { appIcons } from "@/lib/icons";
import { type TeeSummary, teeDescription, teesInUse } from "@/lib/scoring/courses";
import {
  type CompetitionRules,
  type HandicapSource,
  flightByLabels,
  formatLabels,
  handicapSourceLabels,
  handicapSources,
  selectableFormats,
} from "@/lib/scoring/engine";

import { saveCompetitionRules } from "./actions";

export type RulesTee = TeeSummary & { archived_at: string | null; course_id: string; courseName: string };

const sourceHints: Partial<Record<HandicapSource, string>> = {
  club: "ใช้ค่าที่ชมรมตั้งไว้ จนกว่าผู้เล่นมีรอบที่นับได้ครบ 3 รอบ",
  double_peoria: "คิดจากหลุมซ่อนในการ์ดวันแข่ง และนับแบบสกอร์สุทธิ (Net) เสมอ",
  system36: "คิดจากการ์ดวันแข่ง และนับแบบสกอร์สุทธิ (Net) เสมอ",
};

/** How the competition is counted. The defaults fit the event, so usually one press is enough. */
export function RulesForm({
  divisions,
  divisionTees,
  eventId,
  name,
  rules,
  saved,
  startTee,
  tees,
}: {
  divisions: string[];
  /** Divisions that play from another tee than the event's. */
  divisionTees: Record<string, string>;
  eventId: string;
  name: string;
  rules: CompetitionRules;
  /** false = the first time: also asks who keeps the score. */
  saved: boolean;
  /** The tee chosen when the form opens, "" = par and SI typed by hand. */
  startTee: string;
  tees: RulesTee[];
}) {
  const { banner, formRef, onSubmit, pending } = useFormAnswer(saveCompetitionRules);
  const [source, setSource] = useState(rules.handicapSource);
  const [ranking, setRanking] = useState(rules.flightBy === "division" && divisions.length ? "division" : rules.flights.length ? "handicap" : "none");
  const [teeId, setTeeId] = useState(startTee);
  const tee = tees.find((item) => item.id === teeId);
  const played = tee ? teesInUse(tees.filter((item) => item.course_id === tee.course_id), { defaultTeeId: tee.id, divisions, divisionTees }) : [];
  const usesAllowance = source === "club" || source === "official";
  const SaveIcon = appIcons.save;

  return (
    <form className="mt-4 grid gap-4" onSubmit={onSubmit} ref={formRef}>
      {banner}
      <input name="eventId" type="hidden" value={eventId} />
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block">
          <span className={fieldLabel}>รูปแบบการนับ</span>
          <select className={fieldInput} defaultValue={rules.format === "system36" ? "stroke_net" : rules.format} name="format">
            {selectableFormats.map((value) => <option key={value} value={value}>{formatLabels[value]}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={fieldLabel}>แต้มต่อที่ใช้</span>
          <select className={fieldInput} name="handicapSource" onChange={(event) => setSource(event.target.value as HandicapSource)} value={source}>
            {handicapSources.map((value) => <option key={value} value={value}>{handicapSourceLabels[value]}</option>)}
          </select>
          {sourceHints[source] ? <span className={fieldHint}>{sourceHints[source]}</span> : null}
        </label>
        <label className="block">
          <span className={fieldLabel}>แยกอันดับ</span>
          <select className={fieldInput} name="flightBy" onChange={(event) => setRanking(event.target.value)} value={ranking}>
            {divisions.length ? <option value="division">{flightByLabels.division} ({divisions.join(" / ")})</option> : null}
            <option value="handicap">{flightByLabels.handicap}</option>
            <option value="none">ไม่แยก</option>
          </select>
        </label>
      </div>
      {ranking === "handicap" ? (
        <label className="block">
          <span className={fieldLabel}>ช่วงแต้มต่อของแต่ละไฟลท์</span>
          <textarea
            className={fieldTextarea}
            defaultValue={rules.flights.map((flight) => `${flight.name}: ${flight.minHandicap}-${flight.maxHandicap}`).join("\n")}
            name="flights"
            placeholder={"A: 0-12\nB: 12.1-20\nC: 20.1-36"}
            required
            rows={3}
          />
          <span className={fieldHint}>บรรทัดละ 1 ไฟลท์ ชื่อ: แต้มต่อต่ำสุด-สูงสุด</span>
        </label>
      ) : null}

      {source === "double_peoria" ? (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <label className="block">
            <span className={fieldLabel}>หลุมซ่อน 12 หลุม</span>
            <input className={`${fieldInput} tabular-nums`} defaultValue={rules.peoriaHoles.join(", ")} name="peoriaHoles" />
            <span className={fieldHint}>คั่นด้วยจุลภาค · แต้มต่อ = (สกอร์ 12 หลุม × 1.5 − พาร์สนาม) × 0.8 · หลุมละไม่เกิน 2 เท่าพาร์ · ผู้เล่นไม่เห็นหลุมซ่อน</span>
          </label>
          <label className="block">
            <span className={fieldLabel}>แต้มต่อสูงสุด</span>
            <input className={`${fieldInput} tabular-nums`} defaultValue={rules.peoriaMaxHandicap} inputMode="numeric" max={54} min={1} name="peoriaMax" type="number" />
          </label>
        </div>
      ) : null}

      <div className="grid gap-2">
        <label className="block sm:max-w-xl">
          <span className={fieldLabel}>สนามและที</span>
          <select className={fieldInput} name="courseTeeId" onChange={(event) => setTeeId(event.target.value)} value={teeId}>
            {tees.map((item) => <option key={item.id} value={item.id}>{item.courseName} · {teeDescription(item)}</option>)}
            <option value="">ไม่มีในรายการ กรอกพาร์และ SI เอง</option>
          </select>
        </label>
        {played.map(({ divisions: players, tee: item }) => (
          <details className="group/tee rounded-lg border border-line sm:max-w-xl" data-rules-tee={item.name} key={item.id}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 text-sm [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 text-ink-muted">
                <span className="font-semibold text-ink">{item.name}</span>
                {players.length ? ` สำหรับ${players.join(" ")}` : ""} · พาร์ <span className="tabular-nums">{item.par.reduce((sum, par) => sum + par, 0)}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-brand-600">
                ดูพาร์และ SI
                <ChevronDown className="size-4 transition group-open/tee:rotate-180" aria-hidden="true" />
              </span>
            </summary>
            <div className="border-t border-line p-4">
              <EventCourseScorecard pars={item.par} strokeIndex={item.stroke_index} />
            </div>
          </details>
        ))}
        <p className="text-sm text-ink-muted">
          {tee ? "ไม่ตรงกับสกอร์การ์ดของสนาม แก้ที่หน้า" : "เพิ่มสนามไว้ครั้งเดียว ใช้ได้ทุกรายการ ที่หน้า"}{" "}
          <Link className="font-medium text-brand-600 hover:underline" href="/admin/events/courses">สนามและที</Link>
          {tee && divisions.length ? (
            <>
              {" · "}ให้แต่ละประเภทใช้คนละที ตั้งที่{" "}
              <Link className="font-medium text-brand-600 hover:underline" href={`/admin/events?edit=${eventId}`}>แก้ไขกิจกรรม</Link>
            </>
          ) : null}
        </p>
      </div>
      {tee ? null : (
        <div className="grid gap-4 rounded-lg border border-line p-4">
          <HoleGrid idPrefix="rules" pars={rules.pars} strokeIndex={rules.strokeIndex} />
          <div className="grid max-w-md grid-cols-2 gap-3">
            <label className="block">
              <span className={fieldLabel}>Course rating</span>
              <input className={`${fieldInput} tabular-nums`} defaultValue={rules.courseTeeId ? "" : (rules.courseRating ?? "")} inputMode="decimal" name="courseRating" step="0.1" type="number" />
            </label>
            <label className="block">
              <span className={fieldLabel}>Slope rating</span>
              <input className={`${fieldInput} tabular-nums`} defaultValue={rules.courseTeeId ? "" : (rules.slopeRating ?? "")} inputMode="numeric" name="slopeRating" type="number" />
            </label>
            <span className={`${fieldHint} col-span-2`}>ไม่มี rating = รอบนี้ไม่นับแต้มต่อชมรม</span>
          </div>
        </div>
      )}

      {saved ? null : (
        <label className="flex min-h-11 items-start gap-3 text-base text-ink">
          <input className="mt-1 size-5 shrink-0 accent-brand-600" defaultChecked={divisions.length > 0} name="playerScoring" type="checkbox" />
          <span>
            ให้ก๊วนกรอกสกอร์เอง
            <span className="block text-sm text-ink-muted">สแกน QR ของก๊วนแล้วกรอกบนมือถือทีละหลุม ไม่ต้องเข้าสู่ระบบ เลือกคนลงสกอร์ได้หลังบันทึก</span>
          </span>
        </label>
      )}

      <MoreSettings hint={`ชื่อการแข่งขัน ตัดสินเมื่อเสมอ${usesAllowance ? " สัดส่วนแต้มต่อ" : ""}`}>
        <label className="block sm:max-w-xl">
          <span className={fieldLabel}>ชื่อการแข่งขัน</span>
          <input className={fieldInput} defaultValue={name} name="name" />
        </label>
        {usesAllowance ? (
          <label className="block max-w-40">
            <span className={fieldLabel}>ใช้แต้มต่อ (%)</span>
            <input className={`${fieldInput} tabular-nums`} defaultValue={rules.handicapAllowance} inputMode="numeric" max={100} min={0} name="allowance" type="number" />
          </label>
        ) : null}
        <label className="flex min-h-11 items-center gap-3 text-base text-ink">
          <input className="size-5 shrink-0 accent-brand-600" defaultChecked={rules.countback} name="countback" type="checkbox" />
          เสมอกันให้ตัดสินด้วย Countback (9, 6, 3 หลุมหลัง แล้วหลุม 18)
        </label>
      </MoreSettings>

      <div>
        <SubmitButton className={`${buttonClass("primary")} w-full sm:w-auto`} disabled={pending}>
          <SaveIcon className="size-4" aria-hidden="true" />
          {pending ? "กำลังบันทึก..." : "บันทึกกติกา"}
        </SubmitButton>
        {saved ? <p className="mt-2 text-sm text-ink-muted">แก้ได้ตลอด ทุกครั้งเก็บเป็นฉบับใหม่ และคิดสกอร์ใหม่จากการ์ดเดิม</p> : null}
      </div>
    </form>
  );
}
