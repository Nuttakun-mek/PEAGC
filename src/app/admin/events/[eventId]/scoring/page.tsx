import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronDown, ExternalLink } from "lucide-react";

import { EventsAdminHeader } from "@/components/events-admin-header";
import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { getStaffClub } from "@/lib/auth/staff";
import { type AdminEvent, loadAdminEvent } from "@/lib/events/admin-event";
import { bangkokToday } from "@/lib/membership/lifecycle";
import { sumPars } from "@/lib/scoring/courses";
import { loadScoringData, scoringRoles, staffPlayerName, verifiedPlayerInputs } from "@/lib/scoring/data";
import { type CompetitionRules, computeLeaderboard, defaultRules, flightByLabels, formatLabels, handicapSourceLabels } from "@/lib/scoring/engine";
import { parseScorerMode, phoneCanSign } from "@/lib/scoring/group-card";
import { linkReadiness } from "@/lib/scoring/link-readiness";
import { currentCards, loadLiveCards } from "@/lib/scoring/live-load";
import { createAdminClient } from "@/lib/supabase/admin";
import { logDbError } from "@/lib/supabase/errors";

import { CardsSection } from "./cards-section";
import { type ScoreGroup, GroupsSection } from "./groups-section";
import { HandicapSection } from "./handicap-section";
import { LiveSection } from "./live-section";
import { scoringMessages, scoringTones } from "./messages";
import { OcrSection } from "./ocr-section";
import { type RulesTee, RulesForm } from "./rules-form";
import { StandingsSection } from "./standings-section";

// Reading a scorecard photo with Claude can take a while; give server actions room.
export const maxDuration = 120;

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string; status?: string }>;
};

type Client = Extract<Awaited<ReturnType<typeof getStaffClub>>, { status: "ok" }>["supabase"];

async function loadTees(supabase: Client, clubId: string): Promise<RulesTee[]> {
  const { data, error } = await supabase
    .from("golf_course_tees")
    .select("id, course_id, name, color, course_rating, slope_rating, par, stroke_index, archived_at, golf_courses(name, archived_at)")
    .eq("club_id", clubId)
    .limit(300);
  if (error) logDbError("scoring.tees", error);
  type Row = Omit<RulesTee, "courseName"> & { golf_courses: { archived_at: string | null; name: string } | null };
  return ((data ?? []) as unknown as Row[])
    .map(({ golf_courses: course, ...tee }) => ({ ...tee, archived_at: tee.archived_at ?? course?.archived_at ?? null, courseName: course?.name ?? "" }))
    .sort((a, b) => a.courseName.localeCompare(b.courseName, "th") || a.name.localeCompare(b.name, "th"));
}

async function loadGroups(supabase: Client, clubId: string, eventId: string): Promise<ScoreGroup[]> {
  const { data, error } = await supabase
    .from("event_pairing_groups")
    .select("id, group_no, tee_time, start_hole, scorer_registration_id, event_score_links(token, enabled)")
    .eq("club_id", clubId)
    .eq("event_id", eventId)
    .order("group_no");
  if (error) logDbError("scoring.groups", error);
  type Row = { event_score_links: ScoreGroup["link"]; group_no: number; id: string; scorer_registration_id: string | null; start_hole: number; tee_time: string | null };
  return ((data ?? []) as unknown as Row[]).map((row) => ({
    id: row.id,
    link: row.event_score_links,
    no: row.group_no,
    scorer: row.scorer_registration_id,
    startHole: row.start_hole,
    teeTime: row.tee_time,
  }));
}

/** Who can sign on the group's page. Only yes or no leaves this function, never a phone number. */
async function loadPhones(clubId: string, eventId: string) {
  const { data, error } = await createAdminClient()
    .from("event_registrations")
    .select("id, members(phone), event_entries(phone)")
    .eq("club_id", clubId)
    .eq("event_id", eventId)
    .limit(1000);
  if (error) logDbError("scoring.phones", error);
  const rows = (data ?? []) as unknown as { event_entries: { phone: string | null } | null; id: string; members: { phone: string | null } | null }[];
  return new Set(rows.filter((row) => phoneCanSign([row.event_entries?.phone, row.members?.phone])).map((row) => row.id));
}

/** Photos of paper cards, newest first; the pictures are private, so each gets a short-lived address. */
async function loadOcrJobs(supabase: Client, eventId: string) {
  const { data, error } = await supabase
    .from("scorecard_ocr_jobs")
    .select("id, status, created_at, files(object_path), competitions!inner(event_id)")
    .eq("competitions.event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(24);
  if (error) logDbError("scoring.ocr_jobs", error);
  const rows = (data ?? []) as unknown as { created_at: string; files: { object_path: string } | null; id: string; status: string }[];
  const paths = rows.flatMap((row) => row.files?.object_path ?? []);
  const signed = paths.length ? (await createAdminClient().storage.from("scorecards").createSignedUrls(paths, 600)).data : null;
  const urls = new Map((signed ?? []).map((item) => [item.path, item.signedUrl]));
  return rows.map((row) => ({ created_at: row.created_at, id: row.id, status: row.status, thumb: urls.get(row.files?.object_path ?? "") ?? null }));
}

/** An event with divisions is ranked by division on gross scores, without handicap, until staff choose otherwise. */
function firstRules(divisions: string[]): CompetitionRules {
  return divisions.length ? { ...defaultRules, divisions, flightBy: "division", format: "stroke_gross", handicapSource: "none" } : defaultRules;
}

/** "สโตรกเพลย์ สกอร์รวม (Gross) · ไม่ใช้แต้มต่อ · แยกอันดับตามประเภทที่สมัคร · ทีขาว พาร์ 72 · หญิงใช้ทีแดง" */
function rulesText(rules: CompetitionRules, event: AdminEvent, tees: RulesTee[]) {
  const ranked = rules.flightBy === "division" ? rules.divisions.length : rules.flights.length;
  return [
    formatLabels[rules.format],
    handicapSourceLabels[rules.handicapSource],
    ranked ? `แยกอันดับ${flightByLabels[rules.flightBy]}` : "ไม่แยกอันดับ",
    `${[rules.courseName, rules.teeName].filter(Boolean).join(" ")} พาร์ ${sumPars(rules.pars)}`.trim(),
    ...event.divisions.flatMap((division) => {
      const tee = tees.find((item) => item.id === event.divisionTees[division]);
      return tee && tee.id !== rules.courseTeeId ? [`${division}ใช้${tee.name}`] : [];
    }),
  ].join(" · ");
}

/** The saved rules hold a copy of the tee. Says what changed since; null while the copy is still right. */
function outdatedTee(rules: CompetitionRules, tee: RulesTee | undefined) {
  if (!tee || !rules.courseTeeId) return null;
  if (tee.id !== rules.courseTeeId) return `กิจกรรมเปลี่ยนไปใช้ ${tee.courseName} ${tee.name} แล้ว แต่กติกายังเป็น ${rules.teeName}`;
  const facts = (pars: number[], strokeIndex: number[], rating: number | null, slope: number | null) => JSON.stringify([pars, strokeIndex, Number(rating), slope]);
  const same = facts(tee.par, tee.stroke_index, tee.course_rating, tee.slope_rating) === facts(rules.pars, rules.strokeIndex, rules.courseRating, rules.slopeRating);
  return same ? null : `พาร์ SI หรือ rating ของ${tee.name}แก้ไปหลังบันทึกกติกา`;
}

/** Scores of one event: what is needed on the day first, the settings folded underneath. */
export default async function ScoringPage({ params, searchParams }: PageProps) {
  const [{ eventId }, { status = "", ...query }] = await Promise.all([params, searchParams]);
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: `/admin/events/${eventId}/scoring`, requiredRole: "admin", searchParams: query });
  await requireAdminArea("events", access);
  if (access.isBypass || !access.clubId) {
    return (
      <main className="px-4 py-6 sm:px-6">
        <StatusBanner className="mx-auto max-w-3xl" tone="warning">หน้าสกอร์ต้องเข้าสู่ระบบด้วยบัญชีผู้ดูแลจริง</StatusBanner>
      </main>
    );
  }
  const staff = await getStaffClub(scoringRoles);
  if (staff.status !== "ok") {
    return (
      <main className="px-4 py-6 sm:px-6">
        <StatusBanner className="mx-auto max-w-3xl" tone="error">หน้านี้เฉพาะกรรมการ ผู้อำนวยการการแข่งขัน หรือทีมงานกิจกรรม</StatusBanner>
      </main>
    );
  }

  const [event, data, tees, groups, live, phones, jobs] = await Promise.all([
    loadAdminEvent(staff.clubId, eventId),
    loadScoringData(staff.supabase, staff.clubId, eventId),
    loadTees(staff.supabase, staff.clubId),
    loadGroups(staff.supabase, staff.clubId, eventId),
    loadLiveCards(staff.supabase, eventId),
    loadPhones(staff.clubId, eventId),
    loadOcrJobs(staff.supabase, eventId),
  ]);
  if (!event || !data.event) notFound();

  const { competition } = data;
  const rules = data.rules ?? firstRules(event.divisions);
  const playerScoring = Boolean(competition?.player_scoring);
  // The event's tee, unless par and SI were typed by hand for this competition.
  const teeId = competition && !rules.courseTeeId ? null : (event.courseTeeId ?? rules.courseTeeId);
  const tee = tees.find((item) => item.id === teeId);
  const changedTee = competition ? outdatedTee(rules, tee) : null;
  const message = scoringMessages[status];
  const board = `/events/${eventId}/leaderboard`;

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <section className="mx-auto w-full max-w-7xl">
        <EventsAdminHeader
          actions={
            competition && ["published", "scoring"].includes(competition.status) ? (
              <>
                <Link className={buttonClass("secondary")} href={board} prefetch={false} target="_blank">
                  <ExternalLink className="size-4" aria-hidden="true" /> ตารางคะแนนสด
                </Link>
                <Link className={buttonClass("secondary")} href={`${board}?view=screen`} prefetch={false} target="_blank">
                  <ExternalLink className="size-4" aria-hidden="true" /> เปิดบนจอใหญ่
                </Link>
              </>
            ) : null
          }
          active="scoring"
          event={event}
        />
        {message ? <StatusBanner className="mt-5" floating tone={scoringTones[status] ?? toneForStatus(status)}>{message}</StatusBanner> : null}

        {competition ? (
          <>
            <GroupsSection
              cards={currentCards(data, live)}
              event={{ date: event.eventDate, id: eventId, name: event.name }}
              groups={groups}
              mode={parseScorerMode(competition.scorer_mode)}
              phones={phones}
              players={data.players}
              playerScoring={playerScoring}
              readiness={linkReadiness({
                archived: Boolean(event.archivedAt),
                competitionStatus: competition.status,
                eventDate: event.eventDate,
                eventStatus: event.status,
                groups: groups.length,
                linksMissing: groups.filter((group) => !group.link).length,
                linksOff: groups.filter((group) => group.link && !group.link.enabled).length,
                playerScoring,
                playersWithoutGroup: data.players.filter((player) => !player.groupId).length,
                playersWithoutPhone: data.players.filter((player) => player.groupId && !phones.has(player.registrationId)).map(staffPlayerName),
                today: bangkokToday(),
              })}
            />
            <CardsSection
              data={data}
              eventId={eventId}
              live={live}
              playerScoring={playerScoring}
              rules={rules}
              unfold={["empty-card", "entry-failed", "invalid-strokes", "missing-player", "verify-failed"].includes(status)}
            />
            <OcrSection eventId={eventId} jobs={jobs} open={!playerScoring || /^(ocr|photo)-/.test(status)} />
            <StandingsSection
              board={computeLeaderboard(rules, verifiedPlayerInputs(data))}
              competition={competition}
              eventId={eventId}
              open={data.players.filter((player) => !data.verified.has(player.registrationId))}
              rules={rules}
            />
            <LiveSection competition={competition} eventId={eventId} />
            <HandicapSection data={data} eventId={eventId} open={/pcc|official-index/.test(status)} rules={rules} />
          </>
        ) : null}

        <details className={`${card} group/setup mt-6 scroll-mt-20`} id="setup" open={!competition}>
          <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-3 [&::-webkit-details-marker]:hidden">
            <div className="min-w-0">
              <h2 className="text-h2 font-semibold text-ink">กติกาการแข่งขัน</h2>
              <p className="mt-1 text-sm text-ink-muted">
                {competition
                  ? rulesText(rules, event, tees)
                  : event.divisions.length
                    ? "เลือกไว้ให้เข้ากับกิจกรรมนี้แล้ว ตรวจแล้วกดบันทึกได้เลย จากนั้นสร้าง QR ให้แต่ละก๊วน"
                    : "เลือกวิธีนับและที แล้วกดบันทึก จากนั้นจึงกรอกสกอร์ได้"}
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-brand-600">
              {competition ? "แก้ไข" : "ตั้งค่า"}
              <ChevronDown className="size-4 transition group-open/setup:rotate-180" aria-hidden="true" />
            </span>
          </summary>
          <RulesForm
            divisions={event.divisions}
            divisionTees={event.divisionTees}
            eventId={eventId}
            key={competition?.rule_version ?? 0}
            name={competition?.name ?? event.name}
            rules={rules}
            saved={Boolean(competition)}
            startTee={tee?.id ?? ""}
            tees={tees.filter((item) => !item.archived_at || item === tee)}
          />
        </details>
        {changedTee ? (
          <StatusBanner className="mt-3" tone="warning">
            {changedTee} สกอร์ยังคิดตามค่าเดิม เปิด “กติกาการแข่งขัน” แล้วกดบันทึกกติกาอีกครั้งเพื่อใช้ค่าล่าสุด
          </StatusBanner>
        ) : null}
      </section>
    </main>
  );
}
