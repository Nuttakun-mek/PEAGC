import Link from "next/link";
import { ArrowLeft, ChevronRight, ExternalLink } from "lucide-react";
import type { ComponentProps } from "react";

import { Hh69AdminCopyLink } from "@/components/hh69/admin-copy-link";
import { Hh69AdminDuplicateButton } from "@/components/hh69/admin-duplicate";
import { hh69WindowText } from "@/components/hh69/admin-overview";
import { LoadErrorBanner, StatusBanner } from "@/components/status-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { card, fieldLabel } from "@/components/ui/styles";
import {
  type Hh69AdminCohortPhase,
  type Hh69AdminTab,
  type Hh69CopyKind,
  type Hh69ProjectTotals,
  hh69AdminStatusText,
  hh69AdminStatusTone,
  hh69AdminTabOf,
  hh69AdminTabs,
  hh69AdminViews,
  hh69ScheduleLabel,
} from "@/lib/hh69/admin";
import { hh69Schedule } from "@/lib/hh69/series";
import { type Hh69Cohort, hh69CohortPath } from "@/lib/hh69/types";
import { dbFailureMessages } from "@/lib/supabase/errors";

/**
 * Pieces of the project pages: the header and tabs of one project (/admin/enroll/<id>) and the
 * project cards of the list (/admin/enroll). Everything under a project's tabs belongs to it only.
 */

/** "ทดสอบ" next to a test project's name. */
export function Hh69TestBadge({ cohort }: { cohort: Pick<Hh69Cohort, "is_test"> }) {
  return cohort.is_test ? <StatusBadge tone="info">โครงการทดสอบ</StatusBadge> : null;
}

/** Back link, name, status, what the course is, its public link and "ทำสำเนา": shown above every tab. */
export function Hh69AdminProjectHeader({
  cohort,
  copySuggestions,
  disabled,
  listHref,
  phase,
  publicUrl,
  returnTo,
}: {
  cohort: Hh69Cohort;
  copySuggestions: Record<Hh69CopyKind, { slug: string; title: string }>;
  disabled: boolean;
  listHref: string;
  phase: Hh69AdminCohortPhase;
  publicUrl: string;
  returnTo: string;
}) {
  return (
    <section className="mt-2">
      <Link className="inline-flex h-11 items-center gap-1.5 text-sm font-medium text-ink-muted underline-offset-4 hover:text-brand-600 hover:underline" href={listHref}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        โครงการทั้งหมด
      </Link>
      <div className={`${card} mt-1 grid gap-4`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-2">
              <span className="text-h2 font-semibold text-ink">{cohort.title}</span>
              <StatusBadge tone={phase.tone}>{phase.label}</StatusBadge>
              <Hh69TestBadge cohort={cohort} />
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              {hh69ScheduleLabel(hh69Schedule(cohort))} · สมัครได้คนละ {cohort.max_per_person} กลุ่ม · {hh69WindowText(cohort)}
            </p>
          </div>
          <Hh69AdminDuplicateButton cohortId={cohort.id} cohortTitle={cohort.title} disabled={disabled} returnTo={returnTo} suggestions={copySuggestions} />
        </div>
        <div>
          <p className={fieldLabel}>ลิงก์สมัครของโครงการนี้</p>
          <div className="mt-1.5 flex flex-col gap-2 lg:flex-row lg:items-center">
            <div className="min-w-0 lg:w-[36rem]">
              <Hh69AdminCopyLink title={cohort.title} url={publicUrl} />
            </div>
            <a className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium text-brand-600 underline-offset-4 hover:underline" href={publicUrl} rel="noreferrer" target="_blank">
              เปิดหน้าสมัคร
              <ExternalLink className="size-4" aria-hidden="true" />
            </a>
          </div>
          {!cohort.is_published ? <p className="mt-2 text-sm font-medium text-warning">ยังไม่เผยแพร่ คนทั่วไปเปิดลิงก์นี้แล้วจะไม่พบโครงการนี้</p> : null}
          {cohort.is_test ? (
            <p className="mt-2 text-sm text-ink-muted">
              โครงการทดสอบ: ลองสมัครผ่านลิงก์นี้ได้เหมือนจริง การสมัครไม่ปนกับโครงการอื่น ลิงก์หลัก /enroll ไม่พาคนมาที่นี่ และหน้าสมัครมีป้ายบอกว่าเป็นการทดสอบ
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/**
 * The four tabs of one project, and under a tab with more than one view (ภาพรวม, กลุ่มและผู้เรียน)
 * a second row of links to its views. Old `?tab=` links land on the view they always opened.
 */
export function Hh69AdminProjectTabs({ hrefFor, tab }: { hrefFor: (tab: Hh69AdminTab) => string; tab: Hh69AdminTab }) {
  const current = hh69AdminTabOf(tab);
  const views = current.views.length > 1 ? hh69AdminViews.filter((view) => current.views.includes(view.key)) : [];
  return (
    <>
      <nav aria-label="ส่วนของโครงการ" className="-mx-4 mt-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex min-w-max gap-1 border-b border-line">
          {hh69AdminTabs.map((item) => {
            const active = item.key === current.key;
            return (
              <li key={item.key}>
                <Link
                  aria-current={active ? "page" : undefined}
                  className={`-mb-px inline-flex h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition ${active ? "border-brand-600 text-brand-600" : "border-transparent text-ink-muted hover:border-line hover:text-brand-600"}`}
                  href={hrefFor(item.views[0])}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {views.length ? (
        <nav aria-label={`มุมมองของ${current.label}`} className="mt-3">
          <ul className="flex flex-wrap gap-2">
            {views.map((view) => {
              const active = view.key === tab;
              return (
                <li key={view.key}>
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold transition ${active ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-white text-ink-muted hover:border-brand-600 hover:text-brand-600"}`}
                    href={hrefFor(view.key)}
                  >
                    {view.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
    </>
  );
}

/** One project on the list: the whole card opens it. */
export function Hh69AdminProjectCard({
  cohort,
  href,
  phase,
  totals,
}: {
  cohort: Hh69Cohort;
  href: string;
  phase: Hh69AdminCohortPhase;
  totals: Hh69ProjectTotals | null;
}) {
  const percent = totals?.capacity ? Math.min(100, Math.round((totals.booked / totals.capacity) * 100)) : 0;
  return (
    <li>
      <Link
        className="group grid h-full gap-3 rounded-xl border border-line bg-white p-5 shadow-card transition hover:border-brand-600/50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/15"
        href={href}
      >
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-h3 font-semibold text-ink group-hover:text-brand-600">{cohort.title}</span>
            <span className="mt-0.5 block truncate text-sm text-ink-muted">{hh69CohortPath(cohort.slug)}</span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1">
            <StatusBadge tone={phase.tone}>{phase.label}</StatusBadge>
            <Hh69TestBadge cohort={cohort} />
          </span>
        </span>
        <span className="grid gap-1 text-sm text-ink-muted">
          <span>{hh69ScheduleLabel(hh69Schedule(cohort))}</span>
          <span>{hh69WindowText(cohort)}</span>
        </span>
        {totals ? (
          <span className="grid gap-1.5">
            <span className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="text-ink">
                {totals.rounds ? (
                  <>
                    <span className="font-semibold tabular-nums">{totals.rounds}</span> กลุ่มเรียน · สมัครแล้ว{" "}
                    <span className="font-semibold tabular-nums">{totals.booked}</span>/<span className="tabular-nums">{totals.capacity}</span> ที่นั่ง
                  </>
                ) : (
                  "ยังไม่มีกลุ่มเรียน"
                )}
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-brand-600">
                เปิดโครงการ
                <ChevronRight aria-hidden="true" className="size-4 transition group-hover:translate-x-0.5" />
              </span>
            </span>
            {totals.rounds ? (
              <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-canvas">
                <span className="block h-full rounded-full bg-brand-600" style={{ width: `${percent}%` }} />
              </span>
            ) : null}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

/** Result of the last action, database not ready, load errors and the bypass preview note. */
export function Hh69AdminNotices({
  bypass,
  loadError,
  schemaMissing,
  status,
}: {
  bypass: boolean;
  loadError: ComponentProps<typeof LoadErrorBanner>["error"];
  schemaMissing: boolean;
  status: string | undefined;
}) {
  const statusText = status ? hh69AdminStatusText(status, dbFailureMessages) : null;
  return (
    <>
      {statusText && status ? (
        <StatusBanner className="mt-5" floating tone={hh69AdminStatusTone(status)}>
          {statusText}
        </StatusBanner>
      ) : null}
      {schemaMissing ? (
        <StatusBanner className="mt-5" title="ฐานข้อมูลรับสมัครเรียนยังไม่พร้อม" tone="error">
          ต้องรัน migration ของ schema hh69 ให้ครบ (ถึง 20261205090000 — วางไฟล์ supabase/snippets/apply-2026-12-03-hh69.sql ใน Supabase → SQL Editor
          ได้ในครั้งเดียว) และเพิ่ม schema hh69 ใน Settings → API → Exposed schemas ก่อน จึงจะสร้างโครงการและรับสมัครได้
        </StatusBanner>
      ) : null}
      <LoadErrorBanner error={loadError} />
      {bypass ? (
        <StatusBanner className="mt-5" tone="warning">
          โหมดทดลอง: แสดงข้อมูลตัวอย่าง บันทึกจริงไม่ได้
        </StatusBanner>
      ) : null}
    </>
  );
}
