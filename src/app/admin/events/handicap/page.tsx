import Link from "next/link";
import { ArrowLeft, Check } from "lucide-react";

import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, buttonPrimary, card, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { getStaffClub } from "@/lib/auth/staff";
import { formatThaiDateShort } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { loadClubHandicaps, loadHandicapPolicy } from "@/lib/scoring/club-handicap";
import { scoringRoles } from "@/lib/scoring/data";
import { defaultRules } from "@/lib/scoring/engine";
import {
  type ClubHandicap,
  type HandicapPolicy,
  LOW_INDEX_DAYS,
  MIN_ROUNDS_FOR_CAPS,
  ROUNDS_WINDOW,
  computeClubHandicap,
  defaultHandicapPolicy,
  formatHandicap,
  formatPcc,
} from "@/lib/scoring/handicap";
import { dbFailureMessages } from "@/lib/supabase/errors";

import { saveHandicapSettings } from "./actions";

type PageProps = { searchParams: Promise<{ bypass?: string; member?: string; status?: string }> };

type MemberOption = { full_name: string; handicap: number | null; id: string; member_code: string | null; nickname: string | null };

const statusMessages: Record<string, string> = {
  ...dbFailureMessages,
  "caps-order": "Hard cap ต้องไม่น้อยกว่า soft cap",
  "invalid-caps": "Soft cap ใส่ 1.0-10.0 และ hard cap 1.0-15.0",
  "settings-failed": "บันทึกกติกาแต้มต่อไม่สำเร็จ",
  "settings-saved": "บันทึกกติกาแต้มต่อชมรมแล้ว แต้มต่อของทุกคนคิดใหม่ตามกติกานี้ทันที",
};

const sampleMembers: MemberOption[] = [
  { full_name: "สมชาย ใจดี", handicap: 18, id: "sample-member-1", member_code: "PEAGC-0001", nickname: "ชาย" },
  { full_name: "สมศรี รุ่งเรือง", handicap: 24, id: "sample-member-2", member_code: "PEAGC-0002", nickname: null },
];

/** 22 weekly rounds with one exceptional score and one hard day (PCC +1), for the preview. */
function sampleHandicap(): ClubHandicap {
  const totals = [92, 95, 90, 98, 88, 94, 91, 96, 89, 93, 97, 90, 87, 95, 92, 99, 90, 78, 94, 91, 93, 96];
  const card = (total: number) => {
    const over = Math.min(36, total - 72);
    return defaultRules.pars.map((par, i) => par + (i < over ? 1 : 0) + (i < over - 18 ? 1 : 0));
  };
  const start = Date.UTC(2026, 3, 5);
  return computeClubHandicap(
    totals.map((total, i) => ({
      courseRating: 71.2,
      date: new Date(start + i * 7 * 86_400_000).toISOString().slice(0, 10),
      id: `sample-${i}`,
      pars: defaultRules.pars,
      pcc: i === 15 ? 1 : 0,
      slopeRating: 125,
      strokeIndex: defaultRules.strokeIndex,
      strokes: card(total),
      teeName: "ทีขาว",
    })),
    { initialIndex: 18 },
  );
}

function capText(cap: ClubHandicap["cap"]) {
  if (cap === "hard") return "hard cap";
  if (cap === "soft") return "soft cap";
  return null;
}

export default async function ClubHandicapPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: "/admin/events/handicap", requiredRole: "admin", searchParams: query });
  await requireAdminArea("events", access);

  let policy: HandicapPolicy & { available: boolean; saved: boolean } = { ...defaultHandicapPolicy, available: true, saved: false };
  let members: MemberOption[] = sampleMembers;
  let forbidden = false;
  let selected: MemberOption | null = null;
  let detail: ClubHandicap | null = null;

  if (!access.isBypass && access.clubId) {
    const staff = await getStaffClub(scoringRoles);
    if (staff.status !== "ok") {
      forbidden = true;
      members = [];
    } else {
      const [loadedPolicy, { data: memberData }] = await Promise.all([
        loadHandicapPolicy(staff.supabase, staff.clubId),
        staff.supabase
          .from("members")
          .select("id, full_name, nickname, member_code, handicap")
          .eq("club_id", staff.clubId)
          .is("archived_at", null)
          .order("full_name")
          .limit(3000),
      ]);
      policy = loadedPolicy;
      members = (memberData ?? []) as MemberOption[];
      selected = members.find((member) => member.id === query.member) ?? null;
      if (selected) {
        const result = await loadClubHandicaps(staff.supabase, staff.clubId, [{ id: selected.id, manual: selected.handicap }], { policy });
        detail = result.get(selected.id) ?? null;
      }
    }
  } else if (access.isBypass) {
    selected = sampleMembers.find((member) => member.id === query.member) ?? sampleMembers[0];
    detail = sampleHandicap();
  }

  const disabled = access.isBypass || forbidden || !policy.available;
  const statusMessage = query.status ? statusMessages[query.status] : null;
  const SaveIcon = appIcons.save;
  const SearchIcon = appIcons.search;
  const backHref = access.isBypass ? "/admin/events?bypass=admin" : "/admin/events";

  const rules: { text: string; title: string }[] = [
    {
      text: "แต่ละหลุมนับได้ไม่เกิน net double bogey (พาร์ + 2 + สโตรกที่ได้ในหลุมนั้น) ผู้ที่ยังไม่มีแต้มต่อนับไม่เกินพาร์ + 5 · หลุมที่เก็บลูกนับเท่าค่าสูงสุด · เล่น 14-17 หลุม หลุมที่ไม่ได้เล่นนับเป็น net par · น้อยกว่า 14 หลุมไม่นับ",
      title: "สกอร์ปรับแล้ว",
    },
    {
      text: "113 ÷ Slope × (สกอร์ปรับแล้ว − Course rating − PCC) ปัดทศนิยม 1 ตำแหน่ง · Course rating และ Slope มาจากทีที่ผู้เล่นคนนั้นตี (ผู้หญิงที่ตีทีแดงใช้ค่าของทีแดง) · รอบที่ทีไม่มี rating ไม่นับ",
      title: "Score differential",
    },
    {
      text: "สภาพสนามวันแข่ง −1 ถึง +3 ทีมงานตั้งในหน้าสกอร์ของแต่ละการแข่งขัน ค่าเริ่มต้น 0 · +1 ขึ้นไปเมื่อวันนั้นเกือบทุกคนตีแย่กว่าปกติ (ลม ฝน สนามเปียก) ทำให้ differential ของทุกคนในวันนั้นลดลง",
      title: "PCC",
    },
    {
      text: `เฉลี่ย 8 ค่าที่ต่ำที่สุดจาก ${ROUNDS_WINDOW} รอบล่าสุด · มีน้อยกว่า ${ROUNDS_WINDOW} รอบใช้ตาราง WHS (ต้องมีอย่างน้อย 3 รอบ) · สูงสุด 54.0 · ก่อนครบ 3 รอบใช้แต้มต่อที่ชมรมตั้งไว้`,
      title: "แต้มต่อชมรม",
    },
    {
      text: `differential ต่ำกว่าแต้มต่อชมรมที่ถืออยู่วันนั้น 7.0-9.9 หัก 1.0 และ 10.0 ขึ้นไปหัก 2.0 จาก differential ${ROUNDS_WINDOW} รอบล่าสุด (รวมรอบนั้น) · เทียบเฉพาะแต้มต่อที่คิดจากสกอร์แล้ว ไม่เทียบกับค่าที่ชมรมตั้งไว้`,
      title: "ลดเมื่อตีดีผิดปกติ (Exceptional score reduction)",
    },
    {
      text: `เมื่อมีครบ ${MIN_ROUNDS_FOR_CAPS} รอบ เทียบกับแต้มต่อชมรมต่ำสุดใน ${LOW_INDEX_DAYS} วันก่อนรอบล่าสุด ถ้าเพิ่มเกิน ${policy.softCap.toFixed(1)} ส่วนที่เกินนับครึ่งเดียว (soft cap) และเพิ่มรวมได้ไม่เกิน ${policy.hardCap.toFixed(1)} (hard cap) · เช่น ต่ำสุด 10.0 คิดได้ 15.0 → ${(10 + policy.softCap + Math.max(0, 5 - policy.softCap) / 2).toFixed(1)}`,
      title: "จำกัดการเพิ่ม (Soft cap / Hard cap)",
    },
    {
      text: "แต้มต่อสนาม = แต้มต่อ × Slope ÷ 113 + (Course rating − พาร์) ของทีที่ตี แล้วคูณสัดส่วนแต้มต่อของการแข่งขัน · สโตรกเพลย์ Net ผู้ที่ตีทีพาร์ต่างจากทีหลักได้หรือเสียสโตรกเท่าส่วนต่างพาร์ · สเตเบิลฟอร์ดนับแต้มกับพาร์ของทีตัวเอง",
      title: "ใช้ในการแข่งขัน",
    },
  ];

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <section className="mx-auto w-full max-w-5xl">
        <Link className="inline-flex items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600" href={backHref}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          กิจกรรมออกรอบ
        </Link>
        <div className="mt-2">
          <PageHeader
            description="ชมรมคิดเองจากสกอร์ที่ยืนยันแล้ว ตามวิธีของ World Handicap System ใช้ในกิจกรรมของชมรม ไม่ใช่ Handicap Index ทางการ"
            title="แต้มต่อชมรม"
          />
        </div>

        {statusMessage ? (
          <StatusBanner className="mt-5" floating tone={toneForStatus(query.status)}>{statusMessage}</StatusBanner>
        ) : null}
        {access.isBypass ? <StatusBanner className="mt-5" tone="warning">โหมดทดลอง: แสดงข้อมูลตัวอย่างและบันทึกไม่ได้</StatusBanner> : null}
        {forbidden ? (
          <StatusBanner className="mt-5" tone="error">หน้านี้เฉพาะกรรมการ ผู้อำนวยการการแข่งขัน หรือทีมงานกิจกรรม</StatusBanner>
        ) : null}
        {!policy.available ? (
          <StatusBanner className="mt-5" title="ฐานข้อมูลยังไม่ได้อัปเดต" tone="warning">
            ตั้งกติกาแต้มต่อได้หลังอัปเดตฐานข้อมูล (migration ค้างอยู่) ตอนนี้ใช้ค่ามาตรฐาน WHS
          </StatusBanner>
        ) : null}

        <section className={`${card} mt-6`} aria-labelledby="how-title">
          <h2 className="text-h2 font-semibold text-ink" id="how-title">วิธีคิด</h2>
          <dl className="mt-3 divide-y divide-line">
            {rules.map((rule) => (
              <div className="grid gap-1 py-3 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-4" key={rule.title}>
                <dt className="text-sm font-semibold text-ink">{rule.title}</dt>
                <dd className="text-sm text-ink-muted">{rule.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={`${card} mt-6 scroll-mt-20`} aria-labelledby="settings-title" id="settings">
          <h2 className="text-h2 font-semibold text-ink" id="settings-title">กติกาที่ชมรมใช้</h2>
          <p className="mt-1 text-sm text-ink-muted">
            ค่าเริ่มต้นตาม WHS {policy.saved ? "" : "(ยังไม่เคยเปลี่ยน)"} · เปลี่ยนแล้วแต้มต่อของทุกคนคิดใหม่จากสกอร์เดิมทันที
          </p>
          <form action={saveHandicapSettings} className="mt-4 grid gap-4">
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-ink">
              <input className="mt-0.5 size-5 shrink-0 accent-brand-600" defaultChecked={policy.exceptionalScoreReduction} disabled={disabled} name="esr" type="checkbox" />
              <span>
                <span className="font-medium">ลดแต้มต่อเมื่อตีดีผิดปกติ</span>
                <span className={fieldHint}>ต่ำกว่าแต้มต่อ 7.0 หัก 1.0 · 10.0 หัก 2.0</span>
              </span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-ink">
              <input className="mt-0.5 size-5 shrink-0 accent-brand-600" defaultChecked={policy.caps} disabled={disabled} name="caps" type="checkbox" />
              <span>
                <span className="font-medium">จำกัดการเพิ่มของแต้มต่อ (soft cap / hard cap)</span>
                <span className={fieldHint}>เริ่มใช้เมื่อผู้เล่นมีครบ {MIN_ROUNDS_FOR_CAPS} รอบ</span>
              </span>
            </label>
            <div className="grid max-w-md grid-cols-2 gap-3">
              <label className="block">
                <span className={fieldLabel}>Soft cap</span>
                <input
                  className={`${fieldInput} tabular-nums`}
                  defaultValue={policy.softCap.toFixed(1)}
                  disabled={disabled}
                  inputMode="decimal"
                  max={10}
                  min={1}
                  name="softCap"
                  step="0.1"
                  type="number"
                />
                <span className={fieldHint}>WHS 3.0</span>
              </label>
              <label className="block">
                <span className={fieldLabel}>Hard cap</span>
                <input
                  className={`${fieldInput} tabular-nums`}
                  defaultValue={policy.hardCap.toFixed(1)}
                  disabled={disabled}
                  inputMode="decimal"
                  max={15}
                  min={1}
                  name="hardCap"
                  step="0.1"
                  type="number"
                />
                <span className={fieldHint}>WHS 5.0</span>
              </label>
            </div>
            <SubmitButton className={`${buttonPrimary} w-full sm:w-fit`} disabled={disabled}>
              <SaveIcon className="size-4" aria-hidden="true" />
              บันทึกกติกา
            </SubmitButton>
          </form>
        </section>

        <section className={`${card} mt-6 scroll-mt-20`} aria-labelledby="member-title" id="member">
          <h2 className="text-h2 font-semibold text-ink" id="member-title">แต้มต่อชมรมรายคน</h2>
          <form action="/admin/events/handicap#member" className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            {access.isBypass ? <input name="bypass" type="hidden" value={query.bypass ?? "admin"} /> : null}
            <label className="block min-w-0 flex-1 sm:max-w-md">
              <span className={fieldLabel}>สมาชิก</span>
              <select className={fieldInput} defaultValue={selected?.id ?? ""} disabled={forbidden} name="member">
                <option value="">เลือกสมาชิก</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.nickname ? `${member.full_name} (${member.nickname})` : member.full_name}
                    {member.member_code ? ` · ${member.member_code}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <button className={buttonClass("secondary", "md")} disabled={forbidden} type="submit">
              <SearchIcon className="size-4" aria-hidden="true" />
              ดูรายละเอียด
            </button>
          </form>

          {selected && detail ? (
            <div className="mt-5">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg bg-canvas px-4 py-3">
                  <dt className="text-xs font-medium text-ink-subtle">แต้มต่อชมรม</dt>
                  <dd className="mt-0.5 text-kpi font-semibold tabular-nums text-ink">
                    {detail.index !== null ? formatHandicap(detail.index) : formatHandicap(selected.handicap, "–")}
                  </dd>
                  {detail.index === null ? <dd className="text-xs text-ink-muted">ค่าที่ชมรมตั้งไว้</dd> : null}
                </div>
                <div className="rounded-lg bg-canvas px-4 py-3">
                  <dt className="text-xs font-medium text-ink-subtle">รอบที่นับได้</dt>
                  <dd className="mt-0.5 text-kpi font-semibold tabular-nums text-ink">{detail.rounds}</dd>
                </div>
                <div className="rounded-lg bg-canvas px-4 py-3">
                  <dt className="text-xs font-medium text-ink-subtle">ต่ำสุดใน {LOW_INDEX_DAYS} วัน</dt>
                  <dd className="mt-0.5 text-kpi font-semibold tabular-nums text-ink">{formatHandicap(detail.lowIndex, "–")}</dd>
                  {detail.lowIndex === null ? <dd className="text-xs text-ink-muted">ยังไม่ครบ {MIN_ROUNDS_FOR_CAPS} รอบ</dd> : null}
                </div>
                <div className="rounded-lg bg-canvas px-4 py-3">
                  <dt className="text-xs font-medium text-ink-subtle">คิดได้ก่อนจำกัด</dt>
                  <dd className="mt-0.5 text-kpi font-semibold tabular-nums text-ink">{formatHandicap(detail.calculated, "–")}</dd>
                  {capText(detail.cap) ? (
                    <dd className="mt-1">
                      <StatusBadge tone="info">ใช้ {capText(detail.cap)}</StatusBadge>
                    </dd>
                  ) : null}
                </div>
              </dl>

              {detail.differentials.length ? (
                <div className="mt-5 overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <caption className="pb-2 text-left text-sm text-ink-muted">
                      {ROUNDS_WINDOW} รอบล่าสุด ใหม่สุดอยู่บน · <Check className="inline size-4 text-success" aria-hidden="true" /> = นับในค่าเฉลี่ย
                    </caption>
                    <thead>
                      <tr className="border-b border-line text-left text-xs text-ink-subtle">
                        <th className="py-2 pr-3 font-medium" scope="col">วันที่</th>
                        <th className="py-2 pr-3 font-medium" scope="col">ที</th>
                        <th className="py-2 pr-3 text-right font-medium" scope="col">สกอร์ปรับแล้ว</th>
                        <th className="py-2 pr-3 text-right font-medium" scope="col">PCC</th>
                        <th className="py-2 pr-3 text-right font-medium" scope="col">Differential</th>
                        <th className="py-2 pr-3 text-right font-medium" scope="col">หักตีดีผิดปกติ</th>
                        <th className="py-2 pr-3 text-right font-medium" scope="col">นับ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {detail.differentials.map((row) => (
                        <tr key={row.id}>
                          <td className="py-2 pr-3 whitespace-nowrap">{formatThaiDateShort(row.date)}</td>
                          <td className="py-2 pr-3 text-ink-muted">{row.teeName ?? "–"}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{row.adjustedGross}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{row.pcc ? formatPcc(row.pcc) : "0"}</td>
                          <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                            {row.differential.toFixed(1)}
                            {row.adjustment ? <span className="text-xs font-normal text-ink-subtle"> (เดิม {row.scoreDifferential.toFixed(1)})</span> : null}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">
                            {row.exceptional ? <StatusBadge tone="info">ตีดีผิดปกติ {row.exceptional.toFixed(1)}</StatusBadge> : row.adjustment ? row.adjustment.toFixed(1) : ""}
                          </td>
                          <td className="py-2 pr-3 text-right">
                            {row.used ? (
                              <>
                                <Check className="ml-auto size-4 text-success" aria-hidden="true" />
                                <span className="sr-only">นับ</span>
                              </>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-4 rounded-lg bg-canvas px-4 py-3 text-sm text-ink-muted">
                  ยังไม่มีรอบที่ยืนยันแล้วบนทีที่มี Course rating และ Slope
                </p>
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm text-ink-muted">เลือกสมาชิกเพื่อดูว่ารอบไหนนับ ถูกหักเท่าไร และติด cap หรือไม่</p>
          )}
        </section>
      </section>
    </main>
  );
}
