import Link from "next/link";
import { headers } from "next/headers";
import type { PostgrestError } from "@supabase/supabase-js";

import { hh69SaveSettings } from "@/app/admin/enroll/actions";
import { CreatePanel } from "@/components/create-panel";
import { Hh69AdminAnonymizeForm } from "@/components/hh69/admin-anonymize-form";
import { Hh69AdminCohortForm } from "@/components/hh69/admin-cohort-form";
import { Hh69AdminOverview } from "@/components/hh69/admin-overview";
import { Hh69AdminRounds } from "@/components/hh69/admin-rounds";
import { Hh69Required, hh69SectionTitle } from "@/components/hh69/admin-ui";
import { LoadErrorBanner, StatusBanner } from "@/components/status-banner";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, buttonPrimary, card, fieldHint, fieldInput, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { publicOrigin } from "@/lib/auth/recovery";
import {
  type Hh69AdminTab,
  type Hh69BookingFilter,
  hh69AdminHref,
  hh69AdminStatusText,
  hh69AdminStatusTone,
  hh69AdminTabs,
  hh69BangkokClock,
  hh69AdminCohortPhase,
  hh69FilterBookings,
  hh69Kpis,
  hh69Now,
  hh69PublicUrl,
  hh69SchemaMissing,
  isHh69Id,
  parseHh69AdminTab,
} from "@/lib/hh69/admin";
import { hh69SortBookings } from "@/lib/hh69/admin-csv";
import {
  hh69CountBookings,
  hh69LoadBookingRoundIds,
  hh69LoadBookings,
  hh69LoadCohorts,
  hh69LoadRounds,
  hh69LoadSettings,
} from "@/lib/hh69/admin-data";
import { HH69_SAMPLE_COHORT_ID, hh69AdminSample, hh69SampleCohorts, hh69SampleSettings } from "@/lib/hh69/admin-sample";
import { hh69Session } from "@/lib/hh69/db";
import { hh69Schedule } from "@/lib/hh69/series";
import { HH69_ADMIN_PATH, type Hh69Booking, type Hh69Cohort, type Hh69Round, type Hh69Settings } from "@/lib/hh69/types";
import { appIcons } from "@/lib/icons";
import { collectLoadErrors, dbFailureMessages } from "@/lib/supabase/errors";

type Hh69AdminPageProps = {
  searchParams: Promise<Record<string, string | undefined>>;
};

type Issue = { error: PostgrestError | null; label: string };

export default async function Hh69AdminPage({ searchParams }: Hh69AdminPageProps) {
  const params = await searchParams;
  const tab = parseHh69AdminTab(params.tab);
  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: HH69_ADMIN_PATH,
    requiredRole: "admin",
    searchParams: params,
  });
  await requireAdminArea("lessons", access);

  const bypass = access.isBypass;
  const now = hh69Now();
  const requested = isHh69Id(params.c) ? params.c : null;
  const filter: Hh69BookingFilter = {
    q: (params.q ?? "").trim().slice(0, 80),
    roundId: isHh69Id(params.round) ? params.round : null,
    showCancelled: params.cancelled === "1",
  };

  let cohorts: Hh69Cohort[] = [];
  let rounds: Hh69Round[] = [];
  let bookings: Hh69Booking[] = [];
  let bookingCounts: Map<string, number> | null = null;
  let settings: Hh69Settings | null = null;
  let pdpaCounts = { remaining: 0, total: 0 };
  let bookingsFailed = false;
  let cohortsFailed = false;
  const issues: Issue[] = [];

  if (bypass) {
    cohorts = hh69SampleCohorts;
  } else {
    const db = await hh69Session();
    const loaded = await hh69LoadCohorts(db, access.clubId);
    cohorts = loaded.data;
    cohortsFailed = Boolean(loaded.error);
    issues.push({ error: loaded.error, label: "รุ่น" });
  }
  const cohort = cohorts.find((item) => item.id === requested) ?? cohorts[0] ?? null;

  if (bypass) {
    const sample = hh69AdminSample(cohort?.id ?? HH69_SAMPLE_COHORT_ID);
    rounds = sample.rounds;
    bookings = hh69SortBookings(sample.bookings);
    bookingCounts = new Map();
    for (const row of bookings) bookingCounts.set(row.round_id, (bookingCounts.get(row.round_id) ?? 0) + 1);
    settings = hh69SampleSettings;
    pdpaCounts = { remaining: bookings.filter((row) => !row.anonymized_at).length, total: bookings.length };
  } else if (!cohortsFailed) {
    const db = await hh69Session();
    const cohortId = cohort?.id ?? null;
    const [roundResult, bookingResult, countResult, settingsResult, pdpaResult] = await Promise.all([
      cohortId && (tab === "overview" || tab === "rounds") ? hh69LoadRounds(db, cohortId) : null,
      cohortId && tab === "overview" ? hh69LoadBookings(db, cohortId) : null,
      cohortId && tab === "rounds" ? hh69LoadBookingRoundIds(db, cohortId) : null,
      tab === "settings" ? hh69LoadSettings(db) : null,
      cohortId && tab === "pdpa" ? hh69CountBookings(db, cohortId) : null,
    ]);
    if (roundResult) {
      rounds = roundResult.data;
      issues.push({ error: roundResult.error, label: "กลุ่มเรียน" });
    }
    if (bookingResult) {
      bookings = bookingResult.data;
      bookingsFailed = Boolean(bookingResult.error);
      issues.push({ error: bookingResult.error, label: "รายชื่อผู้จอง" });
    }
    if (countResult) {
      bookingCounts = countResult.error ? null : countResult.data;
      issues.push({ error: countResult.error, label: "ประวัติการจอง" });
    }
    if (settingsResult) {
      settings = settingsResult.data;
      issues.push({ error: settingsResult.error, label: "ตั้งค่าหน้า" });
    }
    if (pdpaResult) {
      pdpaCounts = { remaining: pdpaResult.remaining, total: pdpaResult.total };
      issues.push({ error: pdpaResult.error, label: "จำนวนการจอง" });
    }
  }

  // The hh69 schema not exposed / migration not run gets its own banner instead of "load failed".
  const schemaMissing = issues.some((issue) => hh69SchemaMissing(issue.error));
  const loadError = schemaMissing ? null : collectLoadErrors("admin.enroll", issues);
  const statusText = params.status ? hh69AdminStatusText(params.status, dbFailureMessages) : null;

  const requestHeaders = await headers();
  const origin = publicOrigin(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"), requestHeaders.get("x-forwarded-proto"));

  const href = (key: Hh69AdminTab, extra: Partial<Parameters<typeof hh69AdminHref>[0]> = {}) =>
    hh69AdminHref({ bypass, cohort: cohort?.id, tab: key, ...extra });
  const returnTo = href(tab);
  const AddIcon = appIcons.add;
  const SaveIcon = appIcons.save;
  const createHref = href("cohort", { newCohort: true });
  const showNew = tab === "cohort" && (params.new === "1" || !cohorts.length);

  return (
    <main className="px-4 py-6 text-ink sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-7xl">
        <PageHeader
          actions={
            showNew ? null : (
              <Link className={buttonPrimary} href={createHref}>
                <AddIcon className="size-4" aria-hidden="true" />
                สร้างรุ่น
              </Link>
            )
          }
          description="รับสมัครคอร์สเรียนกอล์ฟผ่านลิงก์สาธารณะ ไม่ต้องเข้าสู่ระบบ ใครยืนยันก่อนได้ก่อน · แต่ละรุ่นตั้งชื่อลิงก์เองได้"
          title="รับสมัครเรียน"
        />

        {statusText && params.status ? (
          <StatusBanner className="mt-5" floating tone={hh69AdminStatusTone(params.status)}>
            {statusText}
          </StatusBanner>
        ) : null}

        {schemaMissing ? (
          <StatusBanner className="mt-5" title="ฐานข้อมูลรับสมัครเรียนยังไม่พร้อม" tone="error">
            ต้องรัน migration ของ schema hh69 ให้ครบ (20261203090000 ถึง 20261203120000 — วางไฟล์ supabase/snippets/apply-2026-12-03-hh69.sql ใน
            Supabase → SQL Editor ได้ในครั้งเดียว) และเพิ่ม schema hh69 ใน Settings → API → Exposed schemas ก่อน จึงจะสร้างรุ่นและรับสมัครได้
          </StatusBanner>
        ) : null}

        <LoadErrorBanner error={loadError} />

        {bypass ? (
          <StatusBanner className="mt-5" tone="warning">
            โหมดทดลอง: แสดงข้อมูลตัวอย่าง บันทึกจริงไม่ได้
          </StatusBanner>
        ) : null}

        <nav aria-label="ส่วนของหน้ารับสมัครเรียน" className="-mx-4 mt-6 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <ul className="flex min-w-max gap-1 border-b border-line">
            {hh69AdminTabs.map((item) => {
              const active = item.key === tab;
              return (
                <li key={item.key}>
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={`-mb-px inline-flex h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition ${active ? "border-brand-600 text-brand-600" : "border-transparent text-ink-muted hover:border-line hover:text-brand-600"}`}
                    href={href(item.key)}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {tab !== "settings" && cohorts.length > 1 && !showNew ? (
          <form action={HH69_ADMIN_PATH} className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-end" method="get">
            {tab !== "overview" ? <input name="tab" type="hidden" value={tab} /> : null}
            {bypass ? <input name="bypass" type="hidden" value="admin" /> : null}
            <label className="block min-w-0 sm:w-96">
              <span className={fieldLabel}>รุ่น</span>
              <select className={fieldInput} defaultValue={cohort?.id} name="c">
                {cohorts.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} · {hh69AdminCohortPhase(item, now).label}
                  </option>
                ))}
              </select>
            </label>
            <button className={buttonClass("secondary", "md")} type="submit">
              เปิดรุ่นนี้
            </button>
          </form>
        ) : null}

        {tab !== "settings" && !cohort && !showNew && !cohortsFailed ? (
          <section className={`mt-6 ${card} text-center`}>
            <p className="text-sm text-ink-muted">ยังไม่มีรุ่น สร้างรุ่นแรก ตั้งชื่อลิงก์และจำนวนครั้งที่เรียน แล้วเพิ่มกลุ่มเรียน</p>
            <Link className={`${buttonPrimary} mt-3`} href={createHref}>
              <AddIcon className="size-4" aria-hidden="true" />
              สร้างรุ่น
            </Link>
          </section>
        ) : null}

        {tab === "overview" && cohort ? (
          <Hh69AdminOverview
            bookings={bookings}
            bookingsFailed={bookingsFailed}
            bypass={bypass}
            cancelId={isHh69Id(params.cancel) ? params.cancel : null}
            clearFilterHref={href("overview")}
            cohort={cohort}
            disabled={bypass}
            editHref={href("cohort")}
            exportHref={`${HH69_ADMIN_PATH}/export?cohort=${cohort.id}${bypass ? "&bypass=admin" : ""}`}
            filter={filter}
            hrefFor={({ cancel }) =>
              href("overview", { cancel, cancelled: filter.showCancelled, q: filter.q || undefined, round: filter.roundId })
            }
            kpis={hh69Kpis(rounds, bookings)}
            phase={hh69AdminCohortPhase(cohort, now)}
            publicUrl={hh69PublicUrl(origin, cohort.slug)}
            rounds={rounds}
            shown={hh69FilterBookings(bookings, filter)}
            updatedLabel={`${hh69BangkokClock(new Date(now).toISOString(), { seconds: true })} น.`}
          />
        ) : null}

        {tab === "cohort" ? (
          showNew ? (
            <section className={`mt-6 ${card}`}>
              <h2 className={hh69SectionTitle}>สร้างรุ่นใหม่</h2>
              <p className="mb-4 mt-1 text-sm text-ink-muted">รุ่นใหม่ยังไม่เผยแพร่จนกว่าจะเปิด &quot;เผยแพร่&quot; สร้างแล้วจะไปหน้าเพิ่มกลุ่มเรียนต่อ</p>
              <Hh69AdminCohortForm cohort={null} disabled={bypass} origin={origin} returnTo={href("cohort", { newCohort: true })} />
            </section>
          ) : cohort ? (
            <>
              <section className={`mt-6 ${card}`}>
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <h2 className={hh69SectionTitle}>{cohort.title}</h2>
                  <StatusBadge tone={hh69AdminCohortPhase(cohort, now).tone}>{hh69AdminCohortPhase(cohort, now).label}</StatusBadge>
                </div>
                {/* Keyed by updated_at too, so the form (holiday date boxes included) starts fresh after each save. */}
                <Hh69AdminCohortForm cohort={cohort} disabled={bypass} key={`${cohort.id}:${cohort.updated_at}`} origin={origin} returnTo={returnTo} />
              </section>
              <CreatePanel hint="รุ่นใหม่ มีชื่อลิงก์ ช่วงเปิดรับ และข้อกำหนดของตัวเอง" title="สร้างรุ่นใหม่">
                <Hh69AdminCohortForm cohort={null} disabled={bypass} origin={origin} returnTo={href("cohort", { newCohort: true })} />
              </CreatePanel>
            </>
          ) : null
        ) : null}

        {tab === "rounds" && cohort ? (
          <Hh69AdminRounds
            bookingCounts={bookingCounts}
            cohortId={cohort.id}
            disabled={bypass}
            returnTo={returnTo}
            rounds={rounds}
            schedule={hh69Schedule(cohort)}
          />
        ) : null}

        {tab === "settings" ? (
          <section className={`mt-6 ${card}`}>
            <h2 className={hh69SectionTitle}>หน้าสมัครเรียน</h2>
            <p className="mb-4 mt-1 text-sm text-ink-muted">ใช้กับทุกรุ่น</p>
            <form action={hh69SaveSettings} className="grid gap-4" key={`${settings?.page_title}|${settings?.contact_text}`}>
              <input name="returnTo" type="hidden" value={returnTo} />
              <label className="block">
                <span className={fieldLabel}>
                  ชื่อหน้า
                  <Hh69Required />
                </span>
                <input className={fieldInput} defaultValue={settings?.page_title ?? ""} disabled={bypass || !settings} maxLength={200} name="pageTitle" required />
              </label>
              <label className="block">
                <span className={fieldLabel}>
                  ข้อความติดต่อ
                  <Hh69Required />
                </span>
                <textarea className={fieldTextarea} defaultValue={settings?.contact_text ?? ""} disabled={bypass || !settings} maxLength={1000} name="contactText" required rows={3} />
                <span className={fieldHint}>แสดงท้ายหน้าสมัคร เช่น ชื่อและเบอร์โทรเลขานุการชมรม</span>
              </label>
              <button className={`${buttonPrimary} w-full sm:w-fit`} disabled={bypass || !settings} type="submit">
                <SaveIcon className="size-4" aria-hidden="true" />
                บันทึก
              </button>
            </form>
          </section>
        ) : null}

        {tab === "pdpa" && cohort ? (
          <section className={`mt-6 ${card} grid gap-4`}>
            <div>
              <h2 className={hh69SectionTitle}>ลบข้อมูลส่วนบุคคลของรุ่นนี้</h2>
              <p className="mt-1 text-sm text-ink-muted">
                เมื่อจบรุ่นแล้ว ลบชื่อ นามสกุล ชื่อเล่น รหัสพนักงาน หมายเลขสมาชิก เบอร์โทร และ LINE ID ของผู้จองทุกคนใน &quot;{cohort.title}&quot; เหลือเลขที่การจอง
                เวลาจอง และจำนวนที่นั่งไว้ดูสถิติ กู้คืนไม่ได้ ควร Export CSV เก็บไว้ก่อนถ้ายังต้องใช้
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-3 sm:w-fit sm:grid-cols-[repeat(2,12rem)]">
              <div className="rounded-lg bg-canvas px-4 py-3">
                <dt className="text-sm text-ink-muted">การจองทั้งหมด</dt>
                <dd className="text-h2 font-semibold tabular-nums text-ink">{pdpaCounts.total}</dd>
              </div>
              <div className="rounded-lg bg-canvas px-4 py-3">
                <dt className="text-sm text-ink-muted">ยังมีข้อมูลส่วนบุคคล</dt>
                <dd className="text-h2 font-semibold tabular-nums text-ink">{pdpaCounts.remaining}</dd>
              </div>
            </dl>
            {pdpaCounts.remaining > 0 ? (
              <Hh69AdminAnonymizeForm cohortId={cohort.id} disabled={bypass} remaining={pdpaCounts.remaining} returnTo={returnTo} title={cohort.title} />
            ) : (
              <p className="text-sm font-medium text-success">{pdpaCounts.total ? "ลบข้อมูลส่วนบุคคลของรุ่นนี้ครบแล้ว" : "รุ่นนี้ยังไม่มีการจอง"}</p>
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}
