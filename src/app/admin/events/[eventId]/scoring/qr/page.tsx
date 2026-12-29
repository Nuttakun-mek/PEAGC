import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EventsPrintButton } from "@/components/events-print-button";
import { StatusBanner } from "@/components/status-banner";
import { QrCode } from "@/components/ui/qr-code";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { publicOrigin } from "@/lib/auth/recovery";
import { getStaffClub } from "@/lib/auth/staff";
import { formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { isPairable } from "@/lib/events/pairing";
import { bangkokToday } from "@/lib/membership/lifecycle";
import { scoringRoles, staffPlayerName } from "@/lib/scoring/data";
import { type ScorerMode, parseScorerMode } from "@/lib/scoring/group-card";
import { linkReadiness } from "@/lib/scoring/link-readiness";
import { logDbError } from "@/lib/supabase/errors";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string; /** Only this group. */ group?: string }>;
};

// Each code opens a group's score page without signing in.
export const metadata: Metadata = { referrer: "no-referrer", robots: { follow: false, index: false }, title: "QR กรอกสกอร์" };

type Row = {
  archived_at: string | null;
  competitions: { player_scoring: boolean; scorer_mode: string; status: string } | null;
  event_date: string;
  event_pairing_groups: {
    event_registrations: { guest_name: string | null; id: string; members: { full_name: string; nickname: string | null } | null; status: string }[];
    event_score_links: { enabled: boolean; token: string } | null;
    group_no: number;
    scorer_registration_id: string | null;
    start_hole: number;
    tee_time: string | null;
  }[];
  name: string;
  status: string;
};

/** Six tickets on an A4 page, cut along the dashed lines. A ticket is never split between two pages. */
const printCss = `
@media print {
  @page { size: A4 portrait; margin: 8mm; }
  body * { visibility: hidden !important; }
  #score-qr, #score-qr * { visibility: visible !important; }
  #score-qr { position: absolute; inset: 0 auto auto 0; width: 100%; max-width: none; padding: 0; }
  #score-qr .no-print { display: none !important; }
  #score-qr ul.tickets { display: block; margin: 0; }
  #score-qr li.ticket { display: inline-flex; width: 50%; min-height: 92mm; padding: 5mm; vertical-align: top; border-width: 0 1px 1px 0; border-radius: 0; }
}`;

/** What to do before the first hole, where not everybody may type every card. */
function whoTypes(mode: ScorerMode, scorer: string | undefined) {
  if (mode === "own") return "ต่างคนต่างกรอกการ์ดของตัวเอง เลือกชื่อแล้วใส่เลขท้ายเบอร์โทร 4 ตัวก่อนเริ่ม";
  return mode === "one" && scorer ? `ผู้จดสกอร์: ${scorer} ใส่เลขท้ายเบอร์โทร 4 ตัวก่อนเริ่ม` : null;
}

/** One QR per group to print and hand out on the first tee, or to show on a screen. */
export default async function ScoreQrPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const back = `/admin/events/${eventId}/scoring`;
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: `${back}/qr`, requiredRole: "admin", searchParams: query });
  await requireAdminArea("events", access);
  const staff = access.isBypass ? null : await getStaffClub(scoringRoles);
  if (staff?.status !== "ok") {
    return (
      <main className="px-4 py-6 sm:px-6">
        <StatusBanner className="mx-auto max-w-3xl" tone="error">หน้านี้เฉพาะกรรมการ ผู้อำนวยการการแข่งขัน หรือทีมงานกิจกรรม ที่เข้าสู่ระบบแล้ว</StatusBanner>
      </main>
    );
  }

  const [{ data, error }, head] = await Promise.all([
    staff.supabase
      .from("events")
      .select(
        "name, event_date, status, archived_at, competitions(status, player_scoring, scorer_mode), event_pairing_groups(group_no, tee_time, start_hole, scorer_registration_id, event_score_links(token, enabled), event_registrations(id, status, guest_name, members(full_name, nickname)))",
      )
      .eq("club_id", staff.clubId)
      .eq("id", eventId)
      .order("group_no", { referencedTable: "event_pairing_groups" })
      .maybeSingle(),
    headers(),
  ]);
  if (error) logDbError("scoring.qr", error);
  if (!data) notFound();
  const event = data as unknown as Row;
  const origin = publicOrigin(head.get("x-forwarded-host") ?? head.get("host"), head.get("x-forwarded-proto"));

  const mode = parseScorerMode(event.competitions?.scorer_mode);
  const groups = event.event_pairing_groups.filter((group) => !query.group || String(group.group_no) === query.group);
  const tickets = groups.flatMap(({ event_score_links: link, ...group }) => {
    if (!link?.enabled) return [];
    const players = group.event_registrations
      .filter((row) => isPairable(row.status))
      .map((row) => ({ id: row.id, name: staffPlayerName({ name: row.members?.full_name ?? row.guest_name ?? "ผู้เล่น", nickname: row.members?.nickname ?? null }) }))
      .sort((a, b) => a.name.localeCompare(b.name, "th"));
    return [{ ...group, note: whoTypes(mode, players.find((player) => player.id === group.scorer_registration_id)?.name), players, url: `${origin}/score/${link.token}` }];
  });
  const { phase, problems } = linkReadiness({
    archived: Boolean(event.archived_at),
    competitionStatus: event.competitions?.status ?? null,
    eventDate: event.event_date,
    eventStatus: event.status,
    groups: groups.length,
    linksMissing: groups.filter((group) => !group.event_score_links).length,
    linksOff: groups.filter((group) => group.event_score_links?.enabled === false).length,
    playerScoring: Boolean(event.competitions?.player_scoring),
    // The scoring page names the players this concerns.
    playersWithoutGroup: 0,
    playersWithoutPhone: [],
    today: bangkokToday(),
  });

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <style>{printCss}</style>
      <section className="mx-auto w-full max-w-4xl" id="score-qr">
        <div className="no-print">
          <Link className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600 sm:min-h-0" href={`${back}#groups`}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            สกอร์
          </Link>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-display font-semibold text-brand-600">QR กรอกสกอร์{query.group ? `ก๊วน ${query.group}` : "ของแต่ละก๊วน"}</h1>
              <p className="mt-1 text-sm text-ink-muted">
                {event.name}
                {phase === "early" ? ` · เปิดให้กรอกเองวันแข่ง ${formatThaiDateLong(event.event_date)}` : ""}
              </p>
            </div>
            {tickets.length ? <EventsPrintButton label={`พิมพ์ ${tickets.length} ก๊วน`} /> : null}
          </div>
          {problems.length ? (
            <StatusBanner className="mt-4" title="ตรวจก่อนแจก" tone="warning">
              <ul className="grid gap-1">
                {problems.map((problem) => <li key={problem.id}>{problem.text}</li>)}
              </ul>
              <Link className="mt-1 inline-flex min-h-11 items-center font-semibold underline underline-offset-4 sm:min-h-0" href={`${back}#groups`}>แก้ที่หน้าสกอร์</Link>
            </StatusBanner>
          ) : null}
        </div>

        {tickets.length ? (
          <ul className="tickets mt-5 grid gap-4 lg:grid-cols-2">
            {tickets.map((ticket) => (
              <li className="ticket flex flex-col gap-3 rounded-lg border border-dashed border-ink-subtle bg-white p-4" data-score-ticket={ticket.group_no} key={ticket.group_no}>
                <p className="text-sm text-ink-muted print:text-xs">
                  {event.name} · {formatThaiDateLong(event.event_date)}
                </p>
                <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start print:flex-row print:items-start">
                  <QrCode className="shrink-0" label={`QR กรอกสกอร์ก๊วน ${ticket.group_no}`} size={168} value={ticket.url} />
                  <div className="min-w-0 max-sm:w-full">
                    <h2 className="text-h2 font-semibold text-ink">ก๊วน {ticket.group_no}</h2>
                    <p className="text-sm font-medium tabular-nums text-ink">
                      {ticket.tee_time ? `ออกตัว ${formatThaiTime(ticket.tee_time)} · ` : ""}เริ่มหลุม {ticket.start_hole}
                    </p>
                    <ul className="mt-1 text-sm text-ink">
                      {ticket.players.map((player) => <li key={player.id}>{player.name}</li>)}
                    </ul>
                  </div>
                </div>
                <div className="mt-auto grid gap-1 text-sm text-ink print:text-xs">
                  {ticket.note ? <p className="font-semibold">{ticket.note}</p> : null}
                  <p>สแกนแล้วกรอกสกอร์ทีละหลุม ไม่ต้องเข้าสู่ระบบ ครบ 18 หลุมแล้วส่งการ์ด และเซ็นด้วยเลขท้ายเบอร์โทร 4 ตัวของตัวเอง</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className={`${card} no-print mt-5 grid justify-items-center gap-3 text-center text-base text-ink-muted`}>
            <p>ยังไม่มี QR ที่ใช้ได้ให้พิมพ์</p>
            <Link className={buttonClass("primary")} href={`${back}#groups`}>ไปสร้าง QR</Link>
          </div>
        )}
      </section>
    </main>
  );
}
