import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronDown, ExternalLink } from "lucide-react";

import { EventsAdminHeader } from "@/components/events-admin-header";
import { EventsCopyLinkButton } from "@/components/events-copy-link-button";
import { ResultsTable } from "@/components/results-table";
import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { getSessionRoleKeys, requireAdminArea } from "@/lib/auth/admin-area";
import { eventOperationRoles } from "@/lib/auth/staff";
import { formatThaiDateTime } from "@/lib/display";
import { loadAdminEvent } from "@/lib/events/admin-event";
import { rankedOn, resultsGroups } from "@/lib/events/results-format";
import type { ResultsState } from "@/lib/events/selection";
import { loadSelection } from "@/lib/events/selection-load";
import { appIcons } from "@/lib/icons";
import type { StatusTone } from "@/lib/status";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

import { resultsMessages, resultsTones } from "./messages";
import { type PrizeRow, PrizesSection } from "./prizes-section";
import { SelectionSection } from "./selection-section";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string; status?: string }>;
};

export const metadata: Metadata = { title: "ผลและรางวัล" };

const stateBadge: Record<ResultsState, { label: string; tone: StatusTone }> = {
  outdated: { label: "ไม่ตรงกับการ์ดล่าสุด", tone: "warning" },
  published: { label: "ประกาศแล้ว", tone: "success" },
  unpublished: { label: "ยังไม่ประกาศ", tone: "neutral" },
};

/** How far the results are and what comes next, in one sentence. */
function nextStep({ hasRules, open, players, results }: { hasRules: boolean; /** Cards not confirmed yet. */ open: number; players: number; results: ResultsState }) {
  if (!hasRules) return "ยังไม่ได้ตั้งกติกาการแข่งขัน ตั้งในหน้าสกอร์ก่อน แล้วผลจะขึ้นที่นี่";
  if (!players) return "ยังไม่มีผู้เล่นในกิจกรรมนี้";
  if (results === "outdated") return "มีการ์ดเปลี่ยนหลังประกาศ ประกาศผลคะแนนอีกครั้งในหน้าสกอร์";
  if (results === "published") return open ? `ประกาศผลคะแนนแล้ว เหลือการ์ดที่ไม่ได้ยืนยัน ${open} ใบ ไม่นับในผล` : "ยืนยันครบและประกาศผลคะแนนแล้ว";
  return open ? `ยังเหลือการ์ดที่ไม่ได้ยืนยัน ${open} ใบ ยืนยันในหน้าสกอร์ แล้วประกาศผลคะแนน` : "ยืนยันการ์ดครบแล้ว ประกาศผลคะแนนในหน้าสกอร์ได้เลย";
}

/** After the round: how far the results are, who is selected, and the prizes. */
export default async function EventResultsPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: `/admin/events/${eventId}/results`, requiredRole: "admin", searchParams: query });
  await requireAdminArea("events", access);

  if (access.isBypass || !access.clubId) {
    return (
      <main className="px-4 py-6 sm:px-6">
        <StatusBanner className="mx-auto max-w-3xl" tone="warning">
          หน้าผลและรางวัลต้องเข้าสู่ระบบด้วยบัญชีผู้ดูแลจริง{" "}
          <Link className="underline underline-offset-4" href="/admin/events?bypass=admin">กลับไปหน้ากิจกรรม</Link>
        </StatusBanner>
      </main>
    );
  }

  const [event, supabase, roles] = await Promise.all([loadAdminEvent(access.clubId, eventId), createClient(), getSessionRoleKeys(access.clubId)]);
  if (!event) notFound();
  const [data, prizes, notices] = await Promise.all([
    loadSelection(supabase, access.clubId, event),
    supabase
      .from("event_prizes")
      .select("id, category, rank, flight, label, guest_name, note, source, event_registration_id, members(full_name, nickname)")
      .eq("event_id", eventId)
      .limit(200),
    event.selectionPublishedAt
      ? supabase
          .from("member_notifications")
          .select("member_id")
          .eq("club_id", access.clubId)
          .eq("notification_type", "event_update")
          .contains("metadata", { event_id: eventId, trigger: "event.selection_published" })
      : { data: [], error: null },
  ]);
  if (prizes.error) logDbError("admin.event_prizes", prizes.error);
  if (notices.error) logDbError("admin.selection_notices", notices.error);

  // A scoring officer sees this page; changing what is on it takes an event role.
  const canEdit = !event.archivedAt && roles.some((role) => eventOperationRoles.includes(role));
  const { board, results, scoring } = data;
  const { players, rules } = scoring;
  const confirmed = players.filter((player) => scoring.verified.has(player.registrationId)).length;
  const groupOf = new Map(players.map((player) => [player.registrationId, player.groupNo]));
  const tables = rules ? resultsGroups(rules, board, (row) => ({ groupNo: groupOf.get(row.id) ?? null, name: row.name })) : [];
  const ResultsIcon = appIcons.results;
  const publicLinks = [
    { hint: "อันดับสด และผลที่ประกาศแล้ว", label: "ตารางคะแนน", open: Boolean(event.competition && ["scoring", "published"].includes(event.competition.status)), path: `/events/${eventId}/leaderboard` },
    { hint: "ผลคัดเลือก ตารางผล และรางวัล", label: "หน้าผล", open: Boolean(event.selectionPublishedAt) || event.competition?.status === "published", path: `/events/${eventId}/results` },
  ];

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <section className="mx-auto w-full max-w-7xl">
        <EventsAdminHeader active="results" event={event} />
        {query.status && resultsMessages[query.status] ? (
          <StatusBanner className="mt-5" floating tone={resultsTones[query.status] ?? toneForStatus(query.status)}>{resultsMessages[query.status]}</StatusBanner>
        ) : null}
        {data.failed ? <StatusBanner className="mt-5" tone="error">โหลดผลคัดเลือกไม่สำเร็จ โหลดหน้าใหม่ก่อนแก้ไข</StatusBanner> : null}

        <section className={`${card} mt-6 scroll-mt-20`} id="standing">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
                <ResultsIcon className="size-5 text-ink-subtle" aria-hidden="true" /> ผลการแข่งขัน
              </h2>
              <p className="mt-1 text-sm text-ink-muted">{nextStep({ hasRules: Boolean(rules), open: players.length - confirmed, players: players.length, results })}</p>
            </div>
            <Link className={`${buttonClass(results === "published" ? "secondary" : "primary")} w-full sm:w-auto`} href={`/admin/events/${eventId}/scoring`}>
              ไปหน้าสกอร์
            </Link>
          </div>
          <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 text-sm">
            <div>
              <dt className="text-ink-subtle">การ์ดที่ยืนยันแล้ว</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-ink">{confirmed}/{players.length} คน</dd>
            </div>
            <div>
              <dt className="text-ink-subtle">ผลคะแนน</dt>
              <dd className="mt-0.5 flex flex-wrap items-center gap-2">
                <StatusBadge tone={stateBadge[results].tone}>{stateBadge[results].label}</StatusBadge>
                {results !== "unpublished" && event.competition?.publishedAt ? <span className="text-ink-muted">{formatThaiDateTime(event.competition.publishedAt)}</span> : null}
              </dd>
            </div>
          </dl>

          <h3 className="mt-5 text-sm font-semibold text-ink">ลิงก์สำหรับส่งเข้ากลุ่ม</h3>
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {publicLinks.map((link) => (
              <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" key={link.path}>
                <div className="min-w-0">
                  <p className="font-medium text-ink">{link.label}</p>
                  <p className="text-sm text-ink-muted">{link.open ? link.hint : "ยังไม่เปิดให้ดู ลิงก์ใช้ได้เมื่อประกาศ"}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a className={buttonClass("ghost", "sm")} href={link.path} rel="noreferrer" target="_blank">
                    <ExternalLink className="size-4" aria-hidden="true" />
                    เปิดดู<span className="sr-only">{link.label}</span>
                  </a>
                  <EventsCopyLinkButton label={`คัดลอกลิงก์${link.label}`} path={link.path} size="sm" title={`${link.label} ${event.name}`} />
                </div>
              </li>
            ))}
          </ul>

          {tables.length ? (
            // The list of the selection shows the same order, so it starts folded then.
            <details className="group/table mt-5 rounded-lg border border-line" open={!event.selectionEnabled}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
                <span>
                  ตารางผลจากการ์ดที่ยืนยันแล้ว <span className="font-normal text-ink-subtle">กดหัวตารางเพื่อเรียงลำดับ</span>
                </span>
                <ChevronDown className="size-4 shrink-0 text-ink-subtle transition group-open/table:rotate-180" aria-hidden="true" />
              </summary>
              <div className="grid gap-5 border-t border-line pb-2">
                {tables.map((table) => (
                  <div key={table.name}>
                    {table.name ? <h3 className="px-4 pb-2 pt-4 text-h3 font-semibold text-ink">{table.name}</h3> : null}
                    <ResultsTable label={`ผลการแข่งขัน ${table.name}`.trim()} rows={table.rows} scoreLabel={rules ? rankedOn[rules.format].heading : undefined} />
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </section>

        <SelectionSection canEdit={canEdit} data={data} event={event} told={new Set((notices.data ?? []).map((row) => row.member_id)).size} />

        <PrizesSection
          canEdit={canEdit}
          eventId={eventId}
          failed={Boolean(prizes.error)}
          flights={[...new Set([...event.divisions, ...(rules?.flights ?? []).map((flight) => flight.name), ...board.flights.map((flight) => flight.name)])]}
          hasCompetition={Boolean(event.competition)}
          players={players
            .map((player) => ({ groupNo: player.groupNo, id: player.registrationId, name: player.nickname ? `${player.name} (${player.nickname})` : player.name }))
            .sort((a, b) => a.name.localeCompare(b.name, "th"))}
          prizes={(prizes.data ?? []) as unknown as PrizeRow[]}
        />
      </section>
    </main>
  );
}
