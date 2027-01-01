import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { type MeritStandingsEvent, MeritStandings, meritYears } from "@/components/merit-standings";
import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass, card, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { getStaffClub } from "@/lib/auth/staff";
import { formatThaiDateShort } from "@/lib/display";
import { bangkokDate } from "@/lib/lessons/booking";
import { scoringRoles } from "@/lib/scoring/data";
import {
  type MeritBasis,
  type MeritEvent,
  computeOrderOfMerit,
  defaultMeritSettings,
  formatMeritPoints,
  meritBasisLabels,
  meritWeightLabels,
  meritWeights,
  thaiYear,
} from "@/lib/scoring/merit";
import { type MeritSettingsState, loadMeritSeason, loadMeritSettings } from "@/lib/scoring/merit-load";
import { dbFailureMessages } from "@/lib/supabase/errors";

import { saveMeritSettings, saveMeritWeights } from "./actions";

type PageProps = { searchParams: Promise<{ bypass?: string; status?: string; year?: string }> };

export const dynamic = "force-dynamic";

const statusMessages: Record<string, string> = {
  ...dbFailureMessages,
  "invalid-best-of": "จำนวนนัดที่นับใส่ 0-60 (0 = นับทุกนัด)",
  "invalid-participation": "คะแนนที่ได้เมื่อลงแข่งใส่ 0-100",
  "invalid-points": "ตารางคะแนนไม่ถูกต้อง: จำนวนเต็ม คั่นด้วยจุลภาค อันดับหลังต้องไม่มากกว่าอันดับก่อนหน้า",
  "invalid-weight": "ค่าการนับคะแนนไม่ถูกต้อง",
  "settings-failed": "บันทึกกติกาคะแนนไม่สำเร็จ",
  "settings-saved": "บันทึกกติกาคะแนนแล้ว อันดับสะสมคิดใหม่ตามกติกานี้ทันที",
  "weights-failed": "บันทึกการนับคะแนนไม่สำเร็จ",
  "weights-saved": "บันทึกการนับคะแนนของแต่ละรายการแล้ว",
  "weights-unchanged": "ไม่มีรายการที่เปลี่ยน",
};

const sampleMembers = [
  ["sample-1", "สมชาย ใจดี", "PEAGC-0001"],
  ["sample-2", "สมศรี รุ่งเรือง", "PEAGC-0002"],
  ["sample-3", "ประยุทธ ตีตรง", "PEAGC-0003"],
  ["sample-4", "วันดี พัตต์แม่น", "PEAGC-0004"],
] as const;

function sampleEvents(year: number): MeritEvent[] {
  const row = (memberId: string | null, rank: number | null) => ({ flight: "", flightRank: null, memberId, rank });
  return [
    { date: `${year}-01-18`, id: "s1", name: "ออกรอบประจำเดือน มกราคม", results: [row("sample-1", 1), row("sample-2", 2), row("sample-3", 3), row(null, 4)], weight: 1 },
    { date: `${year}-02-15`, id: "s2", name: "ออกรอบประจำเดือน กุมภาพันธ์", results: [row(null, 1), row("sample-2", 2), row("sample-4", 3), row("sample-1", 4)], weight: 1 },
    { date: `${year}-03-21`, id: "s3", name: "ชิงแชมป์ชมรม", results: [row("sample-3", 1), row("sample-1", 2), row("sample-2", null)], weight: 2 },
  ];
}

export default async function OrderOfMeritPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: "/admin/events/merit", requiredRole: "admin", searchParams: query });
  await requireAdminArea("events", access);

  const currentYear = Number(bangkokDate().slice(0, 4));
  const year = /^\d{4}$/.test(query.year ?? "") ? Number(query.year) : currentYear;

  let settings: MeritSettingsState = { ...defaultMeritSettings, available: true, saved: false };
  let events: (MeritEvent & { competitionId?: string })[] = [];
  let names = new Map<string, { name: string; sub?: string | null }>();
  let years: number[] = [];
  let available = true;
  let forbidden = false;

  if (!access.isBypass && access.clubId) {
    const staff = await getStaffClub(scoringRoles);
    if (staff.status !== "ok") {
      forbidden = true;
    } else {
      const [loadedSettings, season] = await Promise.all([loadMeritSettings(staff.supabase, staff.clubId), loadMeritSeason(staff.supabase, staff.clubId, year)]);
      settings = loadedSettings;
      events = season.events;
      years = season.years;
      available = season.available && loadedSettings.available;
      names = new Map([...season.members.values()].map((member) => [member.id, { name: member.fullName, sub: member.memberCode }]));
    }
  } else if (access.isBypass) {
    events = sampleEvents(year);
    years = [currentYear];
    names = new Map(sampleMembers.map(([id, name, code]) => [id, { name, sub: code }]));
  }

  const rows = computeOrderOfMerit(settings, events);
  const standingsEvents: MeritStandingsEvent[] = events.map((event) => ({ date: event.date, id: event.id, name: event.name, weight: event.weight }));
  const disabled = access.isBypass || forbidden || !available;
  const statusMessage = query.status ? statusMessages[query.status] : null;
  const bypass = access.isBypass ? "bypass=admin&" : "";
  const backHref = access.isBypass ? "/admin/events?bypass=admin" : "/admin/events";
  const counted = events.filter((event) => event.weight > 0).length;

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <section className="mx-auto w-full max-w-4xl">
        <Link className="inline-flex items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600" href={backHref}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          กิจกรรมออกรอบ
        </Link>
        <div className="mt-2">
          <PageHeader
            description="คะแนนสะสมของสมาชิกจากผลการแข่งที่ประกาศแล้วทั้งปี ได้คะแนนตามอันดับในแต่ละนัด บวกคะแนนที่ได้เมื่อลงแข่ง ไม่นับแขก"
            title="อันดับสะสมประจำปี"
          />
        </div>

        {statusMessage ? (
          <StatusBanner className="mt-5" floating tone={toneForStatus(query.status)}>{statusMessage}</StatusBanner>
        ) : null}
        {access.isBypass ? <StatusBanner className="mt-5" tone="warning">โหมดทดลอง: แสดงข้อมูลตัวอย่างและบันทึกไม่ได้</StatusBanner> : null}
        {forbidden ? (
          <StatusBanner className="mt-5" tone="error">หน้านี้เฉพาะกรรมการ ผู้อำนวยการการแข่งขัน หรือทีมงานกิจกรรม</StatusBanner>
        ) : null}
        {!available && !forbidden ? (
          <StatusBanner className="mt-5" title="ฐานข้อมูลยังไม่ได้อัปเดต" tone="warning">
            ดูอันดับได้ด้วยกติกาเริ่มต้น แต่ยังบันทึกกติกาหรือการนับคะแนนไม่ได้จนกว่าจะอัปเดตฐานข้อมูล
          </StatusBanner>
        ) : null}

        <nav aria-label="เลือกปี" className="mt-6 flex flex-wrap gap-2">
          {meritYears(years, currentYear).map((item) => (
            <Link
              aria-current={item === year ? "page" : undefined}
              className={buttonClass(item === year ? "primary" : "secondary", "sm")}
              href={`/admin/events/merit?${bypass}year=${item}`}
              key={item}
            >
              ปี {thaiYear(item)}
            </Link>
          ))}
        </nav>

        <section className={`${card} mt-4`} aria-labelledby="standings-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-h2 font-semibold text-ink" id="standings-title">อันดับสะสม ปี {thaiYear(year)}</h2>
            <p className="text-sm text-ink-muted">
              นับ {counted} นัด{settings.bestOf > 0 ? ` · ใช้ ${settings.bestOf} นัดที่ดีที่สุด` : ""} ·{" "}
              {settings.membersVisible ? "สมาชิกเห็นอันดับนี้" : "สมาชิกยังไม่เห็น"}
            </p>
          </div>
          {rows.length ? (
            <div className="mt-4">
              <MeritStandings bestOf={settings.bestOf} events={standingsEvents} names={names} rows={rows} />
              <p className="mt-2 text-xs text-ink-subtle">แตะชื่อเพื่อดูคะแนนแต่ละนัด · นัดที่ขีดฆ่าไม่ได้นับ (อยู่นอกจำนวนนัดที่ดีที่สุด)</p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-ink-muted" data-merit-empty>
              {events.length ? "รายการที่ประกาศผลแล้วในปีนี้ตั้งไว้ว่าไม่นับคะแนนทั้งหมด" : "ยังไม่มีการแข่งที่ประกาศผลในปีนี้ อันดับจะขึ้นหลังประกาศผลนัดแรก"}
            </p>
          )}
        </section>

        <section className={`${card} mt-6 scroll-mt-20`} aria-labelledby="events-title" id="events">
          <h2 className="text-h2 font-semibold text-ink" id="events-title">รายการที่นับคะแนน</h2>
          <p className="mt-1 text-sm text-ink-muted">
            ทุกรายการที่ประกาศผลแล้วนับปกติ ตั้ง x2 ให้รายการใหญ่ (เช่น ชิงแชมป์ชมรม) หรือ &quot;ไม่นับ&quot; ให้รายการสนุกหรือการกุศล ตัวคูณใช้กับคะแนนตามอันดับเท่านั้น
          </p>
          {events.length ? (
            <form action={saveMeritWeights} className="mt-4">
              <input name="year" type="hidden" value={year} />
              <ul className="divide-y divide-line rounded-lg border border-line">
                {events.map((event) => (
                  <li className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5" data-merit-event={event.id} key={event.id}>
                    <span className="min-w-0">
                      <span className="block font-medium text-ink">{event.name}</span>
                      <span className="block text-sm text-ink-muted">
                        {formatThaiDateShort(event.date)} · ผู้เล่น {event.results.length} คน · สมาชิก {event.results.filter((result) => result.memberId).length} คน
                      </span>
                    </span>
                    <label className="flex items-center gap-2 text-sm text-ink-muted">
                      <span className="sr-only">การนับคะแนน {event.name}</span>
                      <select
                        className={`${fieldInput} mt-0 w-28`}
                        defaultValue={String(event.weight)}
                        disabled={disabled}
                        name={`weight:${event.competitionId ?? event.id}`}
                      >
                        {meritWeights.map((weight) => (
                          <option key={weight} value={weight}>{meritWeightLabels[String(weight)]}</option>
                        ))}
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
              <SubmitButton className={`${buttonClass("primary", "md")} mt-4`} disabled={disabled} pendingText="กำลังบันทึก...">
                บันทึกการนับคะแนน
              </SubmitButton>
            </form>
          ) : (
            <p className="mt-3 text-sm text-ink-muted">ยังไม่มีรายการที่ประกาศผลในปีนี้</p>
          )}
        </section>

        <section className={`${card} mt-6 scroll-mt-20`} aria-labelledby="settings-title" id="settings">
          <h2 className="text-h2 font-semibold text-ink" id="settings-title">กติกาคะแนน</h2>
          <p className="mt-1 text-sm text-ink-muted">
            ใช้กับทุกปี {settings.saved ? "" : "(ยังเป็นค่าเริ่มต้น)"} · เปลี่ยนแล้วอันดับคิดใหม่จากผลเดิมทันที · เสมอกันในนัดใด แบ่งคะแนนของอันดับที่ครอบคลุม · คะแนนรวมเท่ากัน คนที่จบอันดับดีที่สุดได้ก่อน
          </p>
          <form action={saveMeritSettings} className="mt-4 grid gap-4">
            <input name="year" type="hidden" value={year} />
            <label className="block">
              <span className={fieldLabel}>คะแนนตามอันดับ (อันดับ 1, 2, 3, ...)</span>
              <input className={fieldInput} defaultValue={settings.points.join(", ")} disabled={disabled} inputMode="numeric" name="points" required />
              <span className={fieldHint}>อันดับที่เกินตารางได้ 0 คะแนนจากอันดับ</span>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className={fieldLabel}>คะแนนเมื่อลงแข่ง (ทุกคนที่ส่งการ์ด)</span>
                <input className={fieldInput} defaultValue={settings.participationPoints} disabled={disabled} inputMode="numeric" max={100} min={0} name="participation" type="number" />
              </label>
              <label className="block">
                <span className={fieldLabel}>นับเฉพาะนัดที่ดีที่สุด (นัด)</span>
                <input className={fieldInput} defaultValue={settings.bestOf} disabled={disabled} inputMode="numeric" max={60} min={0} name="bestOf" type="number" />
                <span className={fieldHint}>0 = นับทุกนัด</span>
              </label>
            </div>
            <fieldset>
              <legend className={fieldLabel}>จัดอันดับในแต่ละนัด</legend>
              <div className="mt-1 grid">
                {(Object.keys(meritBasisLabels) as MeritBasis[]).map((basis) => (
                  <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm text-ink" key={basis}>
                    <input className="size-5 shrink-0 accent-brand-600" defaultChecked={settings.basis === basis} disabled={disabled} name="basis" type="radio" value={basis} />
                    {meritBasisLabels[basis]}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-ink">
              <input className="mt-0.5 size-5 shrink-0 accent-brand-600" defaultChecked={settings.membersVisible} disabled={disabled} name="membersVisible" type="checkbox" />
              <span>
                ให้สมาชิกเห็นอันดับสะสม
                <span className="block text-xs text-ink-subtle">สมาชิกเห็นชื่อแบบย่อ (ชื่อ + ตัวแรกของนามสกุล) ในหน้าสมาชิก</span>
              </span>
            </label>
            <div>
              <SubmitButton className={buttonClass("primary", "md")} disabled={disabled} pendingText="กำลังบันทึก...">
                บันทึกกติกา
              </SubmitButton>
            </div>
            <p className="text-xs text-ink-subtle">
              ตัวอย่าง: อันดับ 1 ได้ {formatMeritPoints((settings.points[0] ?? 0) + settings.participationPoints)} คะแนน (รวมคะแนนลงแข่ง {settings.participationPoints}) · รายการ x2 อันดับ 1 ได้{" "}
              {formatMeritPoints((settings.points[0] ?? 0) * 2 + settings.participationPoints)} คะแนน
            </p>
          </form>
        </section>
      </section>
    </main>
  );
}
