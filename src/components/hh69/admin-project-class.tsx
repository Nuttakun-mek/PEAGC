"use client";

import { CalendarPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useState, useTransition } from "react";

import { type Hh69ProjectClassState, hh69CreateProjectClass } from "@/app/admin/enroll/session-actions";
import { StatusBanner } from "@/components/status-banner";
import { DateField, TimeRangeField } from "@/components/ui/date-fields";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, card, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import type { Hh69ClassProject } from "@/lib/hh69/admin-data";
import type { Hh69Coach } from "@/lib/hh69/sessions";

const start: Hh69ProjectClassState = { error: null, problems: [] };
const kinds = [
  { hint: "ตัดสิทธิ์คนละ 1 คาบ เลือกได้เฉพาะคนที่มีสิทธิ์คงเหลือ", key: "makeup", label: "คาบสำรอง (ชดเชย)" },
  { hint: "แถมให้ ไม่ตัดสิทธิ์ เลือกได้ทุกคน", key: "extra", label: "คาบพิเศษ" },
] as const;

/**
 * "สร้างรอบเรียน" of a sign-up project: the class and who comes to it, a whole group or some people.
 * One press opens the class and seats everyone picked, or nothing at all with the reason per person.
 */
export function Hh69ProjectClassForm({
  coaches,
  defaults,
  disabled,
  project,
  projectHrefs,
  projects,
  today,
}: {
  coaches: Hh69Coach[];
  defaults: { date?: string; start?: string };
  disabled: boolean;
  project: Hh69ClassProject;
  projectHrefs: Record<string, string>;
  projects: { id: string; title: string }[];
  today: string;
}) {
  const router = useRouter();
  const [switching, startSwitch] = useTransition();
  const [state, action, saving] = useActionState(hh69CreateProjectClass, start);
  const [kind, setKind] = useState<"extra" | "makeup">("makeup");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [seats, setSeats] = useState("");
  const [coachId, setCoachId] = useState("");
  const [place, setPlace] = useState("");

  const canJoin = (learner: { remaining: number }) => kind === "extra" || learner.remaining > 0;
  const chosen = project.learners.filter((learner) => picked.has(learner.id));
  const groupIds = [...new Set(chosen.map((learner) => learner.roundId))];
  // Everyone from one group: its own instructor and place, unless others are given.
  const group = groupIds.length === 1 ? project.groups.find((item) => item.id === groupIds[0]) : undefined;
  const whyOf = new Map(state.problems.map((problem) => [problem.bookingId, problem.why]));
  const nobodyHasCredit = kind === "makeup" && project.learners.length > 0 && !project.learners.some((learner) => learner.remaining > 0);

  const toggle = (ids: string[], on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });
  const chooseKind = (next: "extra" | "makeup") => {
    setKind(next);
    if (next === "makeup") setPicked((current) => new Set(project.learners.filter((learner) => current.has(learner.id) && learner.remaining > 0).map((learner) => learner.id)));
  };

  return (
    <form
      className={`${card} grid gap-6`}
      onSubmit={(event) => {
        // Not action={…}: React would then reset the form after a refusal, and the ticks on screen
        // would no longer be the learners picked.
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => action(data));
      }}
    >
      <input name="cohortId" type="hidden" value={project.id} />
      <input name="groupCoach" type="hidden" value={group?.coach ?? ""} />
      <input name="groupPlace" type="hidden" value={group?.place ?? ""} />
      {chosen.map((learner) => (
        <input key={learner.id} name="learners" type="hidden" value={learner.id} />
      ))}

      <label className="block max-w-xl">
        <span className={fieldLabel}>โครงการ</span>
        <select className={fieldInput} disabled={switching} onChange={(event) => startSwitch(() => router.push(projectHrefs[event.target.value]))} value={project.id}>
          {projects.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      </label>

      <fieldset>
        <legend className={fieldLabel}>ประเภทคาบ</legend>
        <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
          {kinds.map((item) => (
            <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${kind === item.key ? "border-brand-600 bg-brand-50" : "border-line bg-white"}`} key={item.key}>
              <input checked={kind === item.key} className="mt-0.5 size-5 shrink-0 accent-brand-600" name="kind" onChange={() => chooseKind(item.key)} type="radio" value={item.key} />
              <span>
                <span className="block font-semibold text-ink">{item.label}</span>
                <span className="block text-sm text-ink-muted">{item.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="min-w-0">
        <legend className={fieldLabel}>
          ผู้เรียน <span className="font-normal text-ink-muted">เลือกแล้ว {chosen.length} คน</span>
        </legend>
        {nobodyHasCredit ? (
          <p className="mt-1.5 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
            ยังไม่มีใครมีสิทธิ์คงเหลือ ให้สิทธิ์ชดเชยคนที่ขาด หรือยกเลิกที่นั่งในคาบที่ยังไม่ถึงก่อน ถ้าต้องการแถมคาบให้เลือก &quot;คาบพิเศษ&quot;
          </p>
        ) : null}
        {project.learners.length ? (
          <ul className="mt-1.5 grid gap-3 lg:grid-cols-2">
            {project.groups.map((item) => {
              const learners = project.learners.filter((learner) => learner.roundId === item.id);
              const able = learners.filter(canJoin).map((learner) => learner.id);
              const all = able.length > 0 && able.every((id) => picked.has(id));
              return (
                <li className="min-w-0 rounded-lg border border-line p-3" key={item.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-line pb-2">
                    <input checked={all} className="size-5 shrink-0 accent-brand-600" disabled={!able.length} onChange={(event) => toggle(able, event.target.checked)} type="checkbox" />
                    <span className="min-w-0 text-sm font-semibold text-ink">ทั้งกลุ่ม {item.label}</span>
                  </label>
                  <ul className="mt-1">
                    {learners.map((learner) => (
                      <li key={learner.id}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                          <input
                            checked={picked.has(learner.id)}
                            className="size-5 shrink-0 accent-brand-600"
                            disabled={!canJoin(learner)}
                            onChange={(event) => toggle([learner.id], event.target.checked)}
                            type="checkbox"
                          />
                          <span className="min-w-0">
                            <span className={canJoin(learner) ? "text-ink" : "text-ink-subtle"}>{learner.name}</span>{" "}
                            <span className="text-ink-subtle">{learner.remaining > 0 ? `· สิทธิ์คงเหลือ ${learner.remaining}` : "· ไม่มีสิทธิ์คงเหลือ"}</span>{" "}
                            {learner.member ? <StatusBadge tone={learner.member.tone}>{learner.member.label}</StatusBadge> : null}
                            {whyOf.has(learner.id) && picked.has(learner.id) ? <span className="block font-medium text-danger">{whyOf.get(learner.id)}</span> : null}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-1.5 text-sm text-ink-muted">โครงการนี้ยังไม่มีผู้เรียน</p>
        )}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2 lg:max-w-3xl">
        <DateField defaultValue={defaults.date} label="วันที่" min={today} name="date" required />
        <TimeRangeField defaultStart={defaults.start ?? "17:00"} />
        <label className="block">
          <span className={fieldLabel}>ผู้สอน</span>
          <select className={fieldInput} name="coachId" onChange={(event) => setCoachId(event.target.value)} value={coachId}>
            <option value="">{group?.coach ? `ตามกลุ่ม: ${group.coach}` : "ไม่ระบุ"}</option>
            {coaches.map((coach) => (
              <option key={coach.id} value={coach.id}>
                {coach.nickname || coach.full_name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={fieldLabel}>สถานที่</span>
          <input className={fieldInput} maxLength={120} name="location" onChange={(event) => setPlace(event.target.value)} placeholder={group?.place ? `ตามกลุ่ม: ${group.place}` : undefined} value={place} />
        </label>
        <label className="block sm:max-w-40">
          <span className={fieldLabel}>ที่นั่ง (คน)</span>
          <input
            className={`${fieldInput} tabular-nums`}
            inputMode="numeric"
            max={20}
            min={Math.max(1, chosen.length)}
            name="capacity"
            onChange={(event) => setSeats(event.target.value)}
            required
            type="number"
            value={seats || String(Math.max(1, chosen.length))}
          />
          <span className={fieldHint}>เผื่อที่ว่างไว้เพิ่มคนทีหลังได้</span>
        </label>
      </div>

      {state.error ? <StatusBanner tone="error">{state.error}</StatusBanner> : null}
      <button aria-busy={saving || undefined} className={`${buttonClass("primary", "lg")} w-full sm:w-fit`} disabled={disabled || saving || !chosen.length} type="submit">
        <CalendarPlus aria-hidden="true" className="size-4" />
        {saving ? "กำลังสร้างคาบ..." : chosen.length ? `สร้างคาบและลงชื่อ ${chosen.length} คน` : "เลือกผู้เรียนก่อน"}
      </button>
    </form>
  );
}
