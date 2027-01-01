import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { EventsAdminHeader } from "@/components/events-admin-header";
import { HolesAnalysis } from "@/components/score-analysis-holes";
import { PlayersTable } from "@/components/score-analysis-players";
import { StatusBanner } from "@/components/status-banner";
import { FilterSelect } from "@/components/ui/filter-select";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { loadAdminEvent } from "@/lib/events/admin-event";
import { leaderboardOpen } from "@/lib/events/public";
import { analyseHoles, divisionOf, playerRows, printedRules } from "@/lib/scoring/analysis";
import { loadScoringData, verifiedPlayerInputs } from "@/lib/scoring/data";
import { NO_DIVISION, formatLabels } from "@/lib/scoring/engine";
import { createClient } from "@/lib/supabase/server";

import { PlayerRoundView } from "./player-round";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string; division?: string; player?: string; view?: string; with?: string }>;
};

export const metadata: Metadata = { title: "วิเคราะห์สกอร์" };

/** What the confirmed cards say: how hard every hole played, and how each player did. */
export default async function EventAnalysisPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const path = `/admin/events/${eventId}/analysis`;
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: path, requiredRole: "admin", searchParams: query });
  await requireAdminArea("events", access);

  if (access.isBypass || !access.clubId) {
    return (
      <main className="px-4 py-6 sm:px-6">
        <StatusBanner className="mx-auto max-w-3xl" tone="warning">
          หน้าวิเคราะห์ต้องเข้าสู่ระบบด้วยบัญชีผู้ดูแลจริง{" "}
          <Link className="underline underline-offset-4" href="/admin/events?bypass=admin">กลับไปหน้ากิจกรรม</Link>
        </StatusBanner>
      </main>
    );
  }

  const supabase = await createClient();
  const [event, data] = await Promise.all([loadAdminEvent(access.clubId, eventId), loadScoringData(supabase, access.clubId, eventId)]);
  if (!event) notFound();

  const { rules } = data;
  const confirmed = rules ? verifiedPlayerInputs(data) : [];
  // The divisions somebody plays in; the last one is for people whose division the event no longer has.
  const divisions = [...event.divisions, NO_DIVISION].filter((name) => data.players.some((player) => divisionOf(player, event.divisions) === name));
  const division = divisions.find((name) => name === query.division) ?? "";
  const inView = (player: { division?: string | null }) => !division || divisionOf(player, event.divisions) === division;
  const cards = confirmed.filter(inView);
  const view = query.view === "players" ? "players" : "holes";
  const href = (search: Record<string, string>) =>
    `${path}?${new URLSearchParams(Object.entries({ division, ...search }).filter(([, value]) => value))}`;

  // Ranked over everybody first: a filter must not renumber the official places.
  const rows = rules && view === "players" ? playerRows(rules, event.divisions, confirmed).filter((row) => !division || row.division === division) : [];
  const player = rows.find((row) => row.id === query.player);
  const rivals = player ? rows.filter((row) => row.division === player.division && row.id !== player.id) : [];

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <section className="mx-auto w-full max-w-7xl">
        <EventsAdminHeader
          actions={
            leaderboardOpen({ competitionStatus: event.competition?.status ?? null }) ? (
              <a className={buttonClass("secondary")} href={`/events/${eventId}/stats`} rel="noreferrer" target="_blank">
                <ExternalLink className="size-4" aria-hidden="true" />
                สถิติที่ทุกคนเห็น
              </a>
            ) : null
          }
          active="analysis"
          event={event}
        />

        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <nav aria-label="มุมมอง" className="flex gap-2">
            {[{ key: "holes", label: "รายหลุม" }, { key: "players", label: "ผู้เล่น" }].map((item) => (
              <Link
                aria-current={view === item.key ? "page" : undefined}
                className={`inline-flex h-11 items-center rounded-full px-4 text-sm font-semibold transition sm:h-9 ${
                  view === item.key ? "bg-brand-600 text-white" : "border border-line bg-white text-ink-muted hover:text-brand-600"
                }`}
                href={href({ view: item.key })}
                key={item.key}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm tabular-nums text-ink-muted" data-analysis-count>
              คิดจากการ์ดที่ยืนยันแล้ว {cards.length} จาก {data.players.filter(inView).length} ใบ
            </p>
            {divisions.length > 1 ? (
              <FilterSelect
                allLabel="ทุกประเภท"
                label="ประเภท"
                name="division"
                options={divisions.map((name) => ({ label: name, value: name }))}
                resets={["player", "with"]}
                value={division}
              />
            ) : null}
          </div>
        </div>

        {!rules || !cards.length ? (
          <section className={`${card} mt-4 text-center`}>
            <h2 className="text-h2 font-semibold text-ink">
              {rules ? `ยังไม่มีการ์ดที่ยืนยันแล้ว${division ? `ในประเภท${division}` : ""}` : "ยังไม่ได้ตั้งกติกาการแข่งขัน"}
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              {rules ? "สถิติขึ้นที่นี่เองเมื่อยืนยันการ์ดในหน้าสกอร์" : "ตั้งกติกาในหน้าสกอร์ก่อน แล้วสถิติจะขึ้นเมื่อยืนยันการ์ด"}
            </p>
            <Link className={`${buttonClass()} mt-4`} href={`/admin/events/${eventId}/scoring`}>ไปหน้าสกอร์</Link>
          </section>
        ) : view === "holes" ? (
          <div className="mt-4">
            <HolesAnalysis holes={analyseHoles(rules, cards)} teeName={printedRules(rules, cards).teeName} />
          </div>
        ) : player ? (
          <>
            <Link className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600 sm:min-h-0" href={href({ view })}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              ผู้เล่นทั้งหมด
            </Link>
            <PlayerRoundView
              field={cards.filter((entry) => divisionOf(entry, event.divisions) === player.division)}
              other={rivals.find((row) => row.id === query.with)}
              players={[player, ...rivals]}
              rules={rules}
            />
          </>
        ) : (
          <>
            {query.player ? <StatusBanner className="mt-4" tone="warning">ผู้เล่นคนนี้ยังไม่มีการ์ดที่ยืนยันแล้ว เลือกจากรายชื่อด้านล่าง</StatusBanner> : null}
            <section aria-labelledby="players-title" className="mt-4 overflow-hidden rounded-xl border border-line bg-white shadow-card">
              <div className="p-4 sm:p-5">
                <h2 className="text-h2 font-semibold text-ink" id="players-title">ผู้เล่น</h2>
                <p className="mt-1 text-sm text-ink-muted">กดชื่อเพื่อดูทีละหลุมและเทียบกับอีกคน กดหัวตารางเพื่อเรียงลำดับ</p>
                <p className="text-sm text-ink-muted">
                  อันดับคิดแบบ{formatLabels[rules.format]}
                  {rows.some((row) => row.division) && rules.flightBy === "division" ? " แยกตามประเภท" : ""} · พาร์ 3 / 4 / 5 คือสโตรกเฉลี่ยที่เกินพาร์ต่อหลุม
                </p>
              </div>
              <PlayersTable playerHref={`${href({ view })}&player=`} rows={rows} />
            </section>
          </>
        )}
      </section>
    </main>
  );
}
