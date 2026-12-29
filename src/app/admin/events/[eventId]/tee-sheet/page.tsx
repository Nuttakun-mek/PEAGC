import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { CLUB_NAME } from "@/components/brand";
import { EventsPrintButton } from "@/components/events-print-button";
import { StatusBanner } from "@/components/status-banner";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { eventOperationRoles, getStaffClub } from "@/lib/auth/staff";
import { UNSET, formatPhone, formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { isPairable } from "@/lib/events/pairing";
import { venueText } from "@/lib/events/public";
import { byStart } from "@/lib/events/start-list-view";
import { loadClubHandicaps } from "@/lib/scoring/club-handicap";
import { scoringRoles } from "@/lib/scoring/data";
import { parseRules, playerPlayingHandicap, usesDoublePeoria, usesSystem36 } from "@/lib/scoring/engine";
import { chooseHandicap, formatHandicap } from "@/lib/scoring/handicap";
import { type CourseTeeRow, playerTeeFor, rulesWithDefaultTee } from "@/lib/scoring/tees";
import { logDbError } from "@/lib/supabase/errors";
import type { createClient } from "@/lib/supabase/server";

type PageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ bypass?: string }>;
};

type SheetPlayer = {
  /** Playing handicap on the player's own tee (null: no handicap or card-derived method). */
  courseHandicap: number | null;
  division: string | null;
  handicap: number | null;
  name: string;
  phone: string | null;
  /** Tee the player plays ("ทีขาว"), null when the event has no tee. */
  tee: string | null;
};
type SheetGroup = { flight: string | null; no: number; players: SheetPlayer[]; startHole: number; teeTime: string | null };
type Sheet = { date: string; groups: SheetGroup[]; name: string; place: string; ungrouped: number };

const sampleGroups: [string, string, [string, number | null, string | null, string, number | null][]][] = [
  ["07:00", "A", [["สมชาย ใจดี (ชาย)", 6.4, "0891000001", "ทีขาว", 6], ["วิชัย ทองดี", 8.1, "0891000002", "ทีขาว", 8], ["ประเสริฐ ศรีสุข (เสริฐ)", 9.0, "0891000003", "ทีขาว", 9], ["อนันต์ แก้วมณี", 10.2, null, "ทีขาว", 11]]],
  ["07:08", "B", [["สุรชัย บุญมา", 14.5, "0891000005", "ทีขาว", 15], ["สุนีย์ บุญมา", 15.8, "0891000006", "ทีแดง", 14], ["ธนา วงศ์ใหญ่", 16.0, "0891000007", "ทีขาว", 17]]],
  ["07:16", "C", [["มานพ ใจงาม", 22.4, "0891000008", "ทีขาว", 24], ["สมศรี รุ่งเรือง", 24.0, "0891000009", "ทีแดง", 23], ["ไพโรจน์ สายทอง", null, "0891000010", "ทีขาว", null]]],
];

const sampleSheet: Sheet = {
  date: "2026-12-20",
  groups: sampleGroups.map(([teeTime, flight, players], index) => ({
    flight,
    no: index + 1,
    players: players.map(([name, handicap, phone, tee, courseHandicap]) => ({ courseHandicap, division: null, handicap, name, phone, tee })),
    startHole: 1,
    teeTime,
  })),
  name: "ออกรอบประจำเดือน ธันวาคม",
  place: "สนามกอล์ฟรอยัล",
  ungrouped: 0,
};

type RegistrationRow = {
  declared_handicap: number | string | null;
  division: string | null;
  event_entries: { phone: string | null } | null;
  event_pairing_groups: { flight: string | null; group_no: number; start_hole: number; tee_time: string | null } | null;
  golf_course_tees: CourseTeeRow | null;
  guest_name: string | null;
  member_id: string | null;
  members: { full_name: string; handicap: number | null; nickname: string | null; official_handicap_index: number | null; phone: string | null } | null;
  status: string;
};

const teeColumns = "golf_course_tees(id, course_id, name, course_rating, slope_rating, par, stroke_index)";

/** The groups in playing order; null when the event is not in this club. */
async function loadSheet(supabase: Awaited<ReturnType<typeof createClient>>, clubId: string, eventId: string): Promise<Sheet | null> {
  const [eventResult, registrationResult, competitionResult] = await Promise.all([
    supabase.from("events").select(`name, event_date, venue, course_id, golf_courses(name, province), ${teeColumns}`).eq("club_id", clubId).eq("id", eventId).maybeSingle(),
    supabase
      .from("event_registrations")
      .select(
        `status, guest_name, member_id, division, declared_handicap, event_entries(phone), event_pairing_groups(group_no, tee_time, start_hole, flight), members(full_name, nickname, phone, handicap, official_handicap_index), ${teeColumns}`,
      )
      .eq("club_id", clubId)
      .eq("event_id", eventId)
      .limit(1000),
    supabase.from("competitions").select("rules").eq("club_id", clubId).eq("event_id", eventId).maybeSingle(),
  ]);
  const error = eventResult.error ?? registrationResult.error ?? competitionResult.error;
  if (error) {
    // Nobody may start the day from a sheet with people missing: the error page asks to try again.
    logDbError("tee_sheet", error);
    throw new Error("could not read the tee sheet");
  }
  const event = eventResult.data as unknown as {
    course_id: string | null;
    event_date: string;
    golf_course_tees: CourseTeeRow | null;
    golf_courses: { name: string; province: string | null } | null;
    name: string;
    venue: string | null;
  } | null;
  if (!event) return null;

  const rows = (registrationResult.data as unknown as RegistrationRow[]).filter((row) => isPairable(row.status));
  const handicaps = await loadClubHandicaps(
    supabase,
    clubId,
    rows.flatMap((row) => (row.member_id ? [{ id: row.member_id, manual: row.members?.handicap ?? null }] : [])),
    { before: event.event_date },
  );
  // Course handicaps: the competition's rules, or the event's tee before rules exist.
  const rules = rulesWithDefaultTee(competitionResult.data ? parseRules(competitionResult.data.rules) : null, event.golf_course_tees);
  const cardHandicap = usesSystem36(rules) || usesDoublePeoria(rules) || rules.handicapSource === "none";

  const groups = new Map<number, SheetGroup>();
  for (const { event_pairing_groups: group, members: member, ...row } of rows) {
    if (!group) continue;
    const handicap = chooseHandicap(rules.handicapSource === "official" ? "official" : "club", {
      club: handicaps.get(row.member_id ?? "")?.index ?? null,
      manual: member?.handicap ?? (row.declared_handicap === null ? null : Number(row.declared_handicap)),
      official: member?.official_handicap_index ?? null,
    }).value;
    const tee = playerTeeFor(rules, row.golf_course_tees, event.course_id);
    const name = member?.full_name ?? row.guest_name ?? "ผู้เล่น";
    if (!groups.has(group.group_no)) {
      groups.set(group.group_no, { flight: group.flight, no: group.group_no, players: [], startHole: group.start_hole, teeTime: group.tee_time });
    }
    groups.get(group.group_no)!.players.push({
      courseHandicap: cardHandicap || handicap === null ? null : playerPlayingHandicap(rules, handicap, tee),
      division: row.division,
      handicap,
      name: member?.nickname ? `${name} (${member.nickname})` : name,
      phone: member?.phone ?? row.event_entries?.phone ?? null,
      tee: tee?.name ?? rules.teeName,
    });
  }
  for (const group of groups.values()) group.players.sort((a, b) => (a.handicap ?? 99) - (b.handicap ?? 99) || a.name.localeCompare(b.name, "th"));

  return {
    date: event.event_date,
    groups: [...groups.values()].sort(byStart),
    name: event.name,
    place: venueText({ courseName: event.golf_courses?.name ?? null, province: event.golf_courses?.province ?? null, venue: event.venue }),
    ungrouped: rows.filter((row) => !row.event_pairing_groups).length,
  };
}

/** Print only the sheet: the admin menu and header stay on screen but not on paper. A group is never cut in two. */
const printCss = `
@media print {
  @page { size: A4 portrait; margin: 12mm; }
  body * { visibility: hidden !important; }
  #tee-sheet, #tee-sheet * { visibility: visible !important; }
  #tee-sheet { position: absolute; inset: 0 auto auto 0; width: 100%; padding: 0; }
  #tee-sheet .no-print { display: none !important; }
  #tee-sheet tbody, #tee-sheet tr { break-inside: avoid; }
}`;

const head = "py-1.5 pr-2 font-medium";
const cell = "py-1.5 pr-2";

export default async function TeeSheetPage({ params, searchParams }: PageProps) {
  const [{ eventId }, query] = await Promise.all([params, searchParams]);
  const access = await resolveAccess({ allowBypassRole: "admin", nextPath: `/admin/events/${eventId}/tee-sheet`, requiredRole: "admin", searchParams: query });
  await requireAdminArea("events", access);

  let sheet: Sheet | null = sampleSheet;
  if (!access.isBypass) {
    const staff = await getStaffClub([...new Set([...eventOperationRoles, ...scoringRoles])]);
    if (staff.status !== "ok") {
      return (
        <main className="px-4 py-6 sm:px-6">
          <StatusBanner className="mx-auto max-w-3xl" tone="error">หน้านี้เฉพาะกรรมการ ผู้อำนวยการการแข่งขัน หรือทีมงานกิจกรรม</StatusBanner>
        </main>
      );
    }
    sheet = await loadSheet(staff.supabase, staff.clubId, eventId);
  }
  if (!sheet) notFound();

  const { groups } = sheet;
  const players = groups.flatMap((group) => group.players);
  const pairingHref = access.isBypass ? "/admin/events?bypass=admin" : `/admin/events/${eventId}/pairing`;
  // A column nobody has anything in only makes the names wrap.
  const show = {
    courseHandicap: players.some((player) => player.courseHandicap !== null),
    division: players.some((player) => player.division),
    flight: groups.some((group) => group.flight),
    tee: players.some((player) => player.tee),
  };

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <style>{printCss}</style>
      <section className="mx-auto w-full max-w-5xl" id="tee-sheet">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <Link className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600 sm:min-h-0" href={pairingHref}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            จัดก๊วน
          </Link>
          {groups.length ? <EventsPrintButton label="พิมพ์ใบออกตัว" /> : null}
        </div>
        {access.isBypass ? (
          <StatusBanner className="no-print mt-4" tone="warning">โหมดทดลอง: ข้อมูลตัวอย่าง</StatusBanner>
        ) : null}
        {groups.length && sheet.ungrouped ? (
          <StatusBanner className="no-print mt-4" tone="warning">
            ยังไม่มีก๊วน <span className="tabular-nums">{sheet.ungrouped}</span> คน ไม่อยู่ในใบนี้
          </StatusBanner>
        ) : null}

        <header className="mt-5 border-b-2 border-ink pb-3">
          <p className="text-sm font-medium text-ink-muted">{CLUB_NAME} · ใบออกตัว (Tee sheet)</p>
          <h1 className="text-h2 font-semibold text-ink">{sheet.name}</h1>
          <p className="text-sm tabular-nums text-ink-muted">
            {formatThaiDateLong(sheet.date)} · {sheet.place} · ผู้เล่น {players.length} คน {groups.length} ก๊วน
          </p>
        </header>

        {groups.length ? (
          <div className="mt-3 overflow-x-auto print:overflow-visible">
            <table className="w-full border-collapse text-sm max-sm:min-w-[40rem] print:min-w-0">
              <thead>
                <tr className="border-b border-ink text-left text-xs text-ink-muted">
                  <th className={head} scope="col">เวลา</th>
                  <th className={head} scope="col">หลุมเริ่ม</th>
                  <th className={head} scope="col">ก๊วน</th>
                  {show.flight ? <th className={head} scope="col">ไฟลท์</th> : null}
                  <th className={head} scope="col">ชื่อ</th>
                  {show.division ? <th className={head} scope="col">ประเภท</th> : null}
                  {show.tee ? <th className={head} scope="col">ที</th> : null}
                  <th className={`${head} text-right`} scope="col">แต้มต่อ (HC)</th>
                  {show.courseHandicap ? <th className={`${head} text-right`} scope="col">แต้มต่อสนาม</th> : null}
                  <th className={head} scope="col">โทร</th>
                </tr>
              </thead>
              {groups.map((group, index) => (
                <tbody className={index ? "border-t-2 border-ink/50" : undefined} data-sheet-group={group.no} key={group.no}>
                  {group.players.map((player, row) => (
                    <tr className="border-t border-line align-top" key={row}>
                      {row === 0 ? (
                        <>
                          <td className={`${cell} whitespace-nowrap font-semibold tabular-nums`} rowSpan={group.players.length}>{formatThaiTime(group.teeTime, UNSET)}</td>
                          <td className={`${cell} tabular-nums`} rowSpan={group.players.length}>{group.startHole}</td>
                          <th className={`${cell} text-left font-semibold tabular-nums`} rowSpan={group.players.length} scope="rowgroup">{group.no}</th>
                          {show.flight ? <td className={cell} rowSpan={group.players.length}>{group.flight}</td> : null}
                        </>
                      ) : null}
                      <td className={`${cell} font-medium`}>{player.name}</td>
                      {show.division ? <td className={cell}>{player.division}</td> : null}
                      {show.tee ? <td className={cell}>{player.tee}</td> : null}
                      <td className={`${cell} text-right tabular-nums`}>{formatHandicap(player.handicap, "–")}</td>
                      {show.courseHandicap ? <td className={`${cell} text-right font-semibold tabular-nums`}>{player.courseHandicap ?? "–"}</td> : null}
                      <td className={`${cell} whitespace-nowrap tabular-nums`}>{player.phone ? formatPhone(player.phone) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        ) : (
          <div className={`${card} no-print mt-6 grid justify-items-center gap-3 text-center text-base text-ink-muted`}>
            <p>{sheet.ungrouped ? `ผู้เล่น ${sheet.ungrouped} คนยังไม่มีก๊วน จัดก๊วนก่อน แล้วกลับมาพิมพ์ใบนี้` : "ยังไม่มีผู้เล่นในก๊วน"}</p>
            <Link className={buttonClass("primary")} href={pairingHref}>
              ไปจัดก๊วน
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
