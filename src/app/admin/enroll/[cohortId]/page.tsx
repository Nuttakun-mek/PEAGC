import { randomUUID } from "node:crypto";

import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { PostgrestError } from "@supabase/supabase-js";
import { ArrowLeft } from "lucide-react";

import { Hh69AdminBookings, Hh69AdminOverview } from "@/components/hh69/admin-overview";
import { Hh69AdminNotices, Hh69AdminProjectHeader, Hh69AdminProjectTabs } from "@/components/hh69/admin-project";
import { Hh69AbsenceList } from "@/components/hh69/absence-list";
import { Hh69AdminCredits } from "@/components/hh69/admin-credits";
import { Hh69AdminNotices as Hh69AdminNoticeBoard } from "@/components/hh69/admin-notices";
import { Hh69AdminRounds } from "@/components/hh69/admin-rounds";
import { Hh69AdminSessions } from "@/components/hh69/admin-sessions";
import { Hh69AdminSettings } from "@/components/hh69/admin-settings";
import { Hh69AdminWaits } from "@/components/hh69/admin-waits";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { publicOrigin } from "@/lib/auth/recovery";
import { type Hh69ApplicantMember, hh69InviteText } from "@/lib/hh69/project-flow";
import {
  hh69AdminCohortPhase,
  hh69AdminHref,
  hh69AdminRoundLabel,
  type Hh69AdminTab,
  hh69BangkokClock,
  hh69BangkokDate,
  type Hh69BookingFilter,
  hh69CopySuggestion,
  hh69FilterBookings,
  hh69Kpis,
  hh69Now,
  hh69PublicUrl,
  hh69SchemaMissing,
  isHh69Id,
  parseHh69AdminTab,
} from "@/lib/hh69/admin";
import { type AbsenceRow, hh69AbsenceStreaks } from "@/lib/hh69/absence-streak";
import { hh69LoadFinishedClasses } from "@/lib/hh69/absence-streak-load";
import { hh69SortBookings } from "@/lib/hh69/admin-export";
import { HH69_ROUND_COLUMNS, hh69CountBookings, hh69LoadApplicantMembers, hh69LoadBookings, hh69LoadCohort, hh69LoadRounds, hh69LoadSlugs } from "@/lib/hh69/admin-data";
import { hh69AdminSample, hh69SampleCohorts } from "@/lib/hh69/admin-sample";
import { hh69Session } from "@/lib/hh69/db";
import { defaultLearnerRules, loadCheckinMinutes, loadLearnerRules, type LoadedLearnerRules } from "@/lib/hh69/learner-rules";
import { type Hh69NoticeClass, type Hh69NoticeTarget, hh69NoticePerson } from "@/lib/hh69/notices";
import { type Hh69NoticeRow, hh69LoadNotice, hh69LoadNoticeClasses, hh69LoadNotices, hh69LoadNoticeTargets } from "@/lib/hh69/notices-load";
import { hh69MondayOf, hh69WeekRange } from "@/lib/hh69/session-plan";
import {
  type Hh69Coach,
  type Hh69CreditRow,
  type Hh69SessionRow,
  hh69CountSessions,
  hh69LoadCoaches,
  hh69LoadCredits,
  hh69LoadMoves,
  hh69LoadUpcoming,
  hh69LoadSessions,
  hh69LoadWaits,
} from "@/lib/hh69/sessions";
import { createClient } from "@/lib/supabase/server";
import { hh69Schedule } from "@/lib/hh69/series";
import { type MoveEntry, type WaitQueue, moveEntry, waitQueues } from "@/lib/hh69/waits";
import { HH69_ADMIN_PATH, type Hh69Booking, type Hh69Cohort, type Hh69Round } from "@/lib/hh69/types";
import { collectLoadErrors, logDbError } from "@/lib/supabase/errors";

type Hh69ProjectPageProps = {
  params: Promise<{ cohortId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type Issue = { error: PostgrestError | null; label: string };

const text = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

/**
 * /admin/enroll/<cohort id> — one project (โครงการ) and everything that belongs to it, in four tabs:
 * ภาพรวม (summary, hours), กลุ่มและผู้เรียน (groups and pairing, applicants, queue and moves),
 * คาบเรียน, and ตั้งค่า (one save for the project and its learner rules, the PDPA clean-up, delete).
 * `?tab=` names the view; old links (pdpa, cohort) open the tab that holds them now. Nothing here
 * touches another project.
 */
export default async function Hh69ProjectPage({ params, searchParams }: Hh69ProjectPageProps) {
  const [{ cohortId }, query] = await Promise.all([params, searchParams]);
  const tab = parseHh69AdminTab(text(query.tab));
  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: `${HH69_ADMIN_PATH}/${encodeURIComponent(cohortId)}`,
    requiredRole: "admin",
    searchParams: { bypass: text(query.bypass) },
  });
  await requireAdminArea("lessons", access);
  // The old ข้อมูลส่วนบุคคล tab is a section of ตั้งค่า now: open it there.
  if (text(query.tab) === "pdpa" && isHh69Id(cohortId)) {
    redirect(hh69AdminHref({ bypass: access.isBypass, cohort: cohortId, hash: "pdpa", status: text(query.status), tab: "settings" }));
  }

  const bypass = access.isBypass;
  const now = hh69Now();
  const filter: Hh69BookingFilter = {
    noMember: query.nomember === "1",
    q: (text(query.q) ?? "").trim().slice(0, 80),
    roundId: isHh69Id(query.round) ? query.round : null,
    showCancelled: query.cancelled === "1",
  };

  let cohort: Hh69Cohort | null = null;
  let rounds: Hh69Round[] = [];
  let bookings: Hh69Booking[] = [];
  let bookingCounts: Map<string, number> | null = null;
  let members: Map<string, Hh69ApplicantMember> | null = null;
  let counts = { remaining: 0, total: 0 };
  let countsFailed = false;
  let bookingsFailed = false;
  /** Link names in use, so "ทำสำเนา" can offer a free one (a taken one is still refused on save). */
  let slugs: string[] = [];
  const issues: Issue[] = [];
  // ตารางเรียน / ชั่วโมงเรียน (migration 20261219110000)
  let waits: { moves: MoveEntry[]; queues: WaitQueue[]; ready: boolean } = { moves: [], queues: [], ready: true };
  const sessionTabs = tab === "sessions" || tab === "credits";
  let sessions: Hh69SessionRow[] = [];
  let credits = new Map<string, Hh69CreditRow>();
  let sessionCount = 0;
  let coaches: Hh69Coach[] = [];
  let upcoming: Map<string, string[]> | null = null;
  let learnerRules: LoadedLearnerRules | null = null;
  let checkinMinutes: number | undefined;
  // ประกาศถึงผู้เรียน (migration 20261223120000), on กลุ่มและผู้เรียน
  let notices: { classes: Hh69NoticeClass[]; list: Hh69NoticeRow[]; ready: boolean; sent: Hh69NoticeRow | null; targets: Hh69NoticeTarget[] } = { classes: [], list: [], ready: true, sent: null, targets: [] };
  const noticeId = isHh69Id(query.notice) ? query.notice : null;
  // ขาดเรียนติดกัน, on ภาพรวม
  let absences: { rows: AbsenceRow[]; unavailable: boolean } = { rows: [], unavailable: false };
  const weekParam = text(query.week);
  let week = hh69MondayOf(hh69BangkokDate(new Date(now).toISOString()) ?? new Date(now).toISOString().slice(0, 10));

  if (bypass) {
    cohort = hh69SampleCohorts.find((item) => item.id === cohortId) ?? null;
    slugs = hh69SampleCohorts.map((item) => item.slug);
    if (cohort) {
      const sample = hh69AdminSample(cohort.id);
      rounds = sample.rounds;
      bookings = hh69SortBookings(sample.bookings);
      bookingCounts = new Map();
      for (const row of bookings) bookingCounts.set(row.round_id, (bookingCounts.get(row.round_id) ?? 0) + 1);
      members = new Map(bookings[0] ? [[bookings[0].id, { booking_id: bookings[0].id, linked: true, member_code: "PEAGC-0100", member_id: "sample", member_status: "active" }]] : []);
      counts = { remaining: bookings.filter((row) => !row.anonymized_at).length, total: bookings.length };
      learnerRules = { rounds: rounds.map((round) => ({ ...round, move_set: null, weekdays: round.weekdays ?? null })), rules: defaultLearnerRules, state: "ok" };
      notices.targets = bookings
        .filter((row) => !row.cancelled_at && !row.anonymized_at)
        .map((row) => ({ bookingId: row.id, memberId: members?.get(row.id)?.linked ? (members.get(row.id)?.member_id ?? null) : null, person: hh69NoticePerson(row.emp_id), roundId: row.round_id }));
    }
  } else if (isHh69Id(cohortId)) {
    const db = await hh69Session();
    const loaded = await hh69LoadCohort(db, cohortId);
    issues.push({ error: loaded.error, label: "โครงการ" });
    // Same projects as the list: the staff member's club, or none.
    cohort = loaded.data && (!access.clubId || !loaded.data.club_id || loaded.data.club_id === access.clubId) ? loaded.data : null;
    if (cohort) {
      const id = cohort.id;
      const [roundResult, bookingResult, memberResult, countResult, slugResult] = await Promise.all([
        tab === "overview" || tab === "rounds" || tab === "bookings" || sessionTabs ? hh69LoadRounds(db, id) : null,
        tab === "overview" || tab === "rounds" || tab === "bookings" || sessionTabs ? hh69LoadBookings(db, id) : null,
        tab === "rounds" || tab === "bookings" || sessionTabs ? hh69LoadApplicantMembers(db, id) : null,
        tab === "settings" ? hh69CountBookings(db, id) : null,
        hh69LoadSlugs(db),
      ]);
      slugs = slugResult.data;
      if (roundResult) {
        rounds = roundResult.data;
        issues.push({ error: roundResult.error, label: "กลุ่มเรียน" });
      }
      if (bookingResult) {
        bookings = bookingResult.data;
        bookingsFailed = Boolean(bookingResult.error);
        issues.push({ error: bookingResult.error, label: "รายชื่อผู้สมัคร" });
      }
      if (bookingResult && !bookingResult.error) {
        bookingCounts = new Map();
        for (const row of bookings) bookingCounts.set(row.round_id, (bookingCounts.get(row.round_id) ?? 0) + 1);
      }
      if (memberResult) {
        members = memberResult.error ? null : memberResult.data;
        // Missing only until migration 20261221090000: the lists then simply show no member status.
        if (!hh69SchemaMissing(memberResult.error)) issues.push({ error: memberResult.error, label: "สถานะสมาชิกของผู้สมัคร" });
      }
      if (countResult) {
        counts = { remaining: countResult.remaining, total: countResult.total };
        countsFailed = Boolean(countResult.error);
        issues.push({ error: countResult.error, label: "จำนวนการสมัคร" });
      }
      if (tab === "overview" && bookingResult && !bookingResult.error) {
        const finished = await hh69LoadFinishedClasses(db, id, new Date(now).toISOString());
        if (finished.error && !hh69SchemaMissing(finished.error)) logDbError("admin.enroll absences", finished.error);
        absences = {
          rows: finished.error ? [] : hh69AbsenceStreaks({ learners: bookings, nowMs: now, sessions: (finished.data ?? []).map((row) => ({ ...row, seats: row.seats ?? [] })) }),
          unavailable: Boolean(finished.error),
        };
      }
      if (tab === "settings") learnerRules = await loadLearnerRules(db, id);
      if (tab === "sessions") checkinMinutes = (await loadCheckinMinutes(db, [id])).get(id);
      if (tab === "waits") {
        const [waitResult, moveResult] = await Promise.all([hh69LoadWaits(db, { cohortId: id }), hh69LoadMoves(db, id)]);
        waits = { moves: moveResult.data.map(moveEntry), queues: waitQueues(waitResult.data, now), ready: !hh69SchemaMissing(waitResult.error) && !hh69SchemaMissing(moveResult.error) };
        if (waits.ready) issues.push({ error: waitResult.error, label: "คิวรอ" }, { error: moveResult.error, label: "ประวัติย้าย" });
      }
      if (sessionTabs) {
        const creditResult = await hh69LoadCredits(db, id);
        credits = creditResult.data;
        issues.push({ error: creditResult.error, label: "ชั่วโมงเรียน" });
      }
      if (tab === "rounds") {
        const [creditResult, upcomingResult] = await Promise.all([hh69LoadCredits(db, id), hh69LoadUpcoming(db, id, new Date(now).toISOString())]);
        credits = creditResult.data;
        upcoming = upcomingResult.data;
        for (const { error } of [creditResult, upcomingResult]) if (!hh69SchemaMissing(error)) issues.push({ error, label: "คาบเรียนของกลุ่ม" });
        const [targetResult, classResult, listResult, sentResult] = await Promise.all([
          hh69LoadNoticeTargets(db, id, bookings),
          hh69LoadNoticeClasses(db, id, rounds, now),
          hh69LoadNotices(db, id, 5),
          noticeId ? hh69LoadNotice(db, id, noticeId) : null,
        ]);
        const noticeErrors = [targetResult.error, classResult.error, listResult.error, sentResult?.error ?? null];
        // Missing only until migration 20261223120000: the section then says so.
        const ready = !noticeErrors.some((error) => hh69SchemaMissing(error));
        notices = { classes: classResult.data, list: listResult.data, ready, sent: sentResult?.data ?? null, targets: targetResult.data };
        if (ready) for (const error of noticeErrors) issues.push({ error, label: "ประกาศถึงผู้เรียน" });
      }
      if (tab === "sessions") {
        // The week asked for, else the week of the next session (the first class may be next week).
        if (weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam)) {
          week = hh69MondayOf(weekParam);
        } else {
          const { data: next } = await db.from("sessions").select("starts_at").eq("cohort_id", id).gte("starts_at", new Date(now).toISOString()).order("starts_at").limit(1);
          const nextDate = next?.[0]?.starts_at ? hh69BangkokDate(next[0].starts_at as string) : null;
          if (nextDate) week = hh69MondayOf(nextDate);
        }
        const range = hh69WeekRange(week);
        const [sessionResult, countOfSessions, coachList, roundsWithCoach] = await Promise.all([
          hh69LoadSessions(db, id, range.from, range.to),
          hh69CountSessions(db, id),
          hh69LoadCoaches(await createClient(), cohort.club_id ?? access.clubId),
          db.from("rounds").select(`${HH69_ROUND_COLUMNS}, coach_id`).eq("cohort_id", id).order("starts_at").limit(1000),
        ]);
        sessions = sessionResult.data;
        sessionCount = countOfSessions.count;
        coaches = coachList;
        if (!roundsWithCoach.error) rounds = (roundsWithCoach.data ?? []) as Hh69Round[];
        issues.push({ error: sessionResult.error, label: "คาบเรียน" });
      }
    }
  }

  // The hh69 schema not exposed / migration not run gets its own banner instead of "load failed".
  const schemaMissing = issues.some((issue) => hh69SchemaMissing(issue.error));
  const loadError = schemaMissing ? null : collectLoadErrors("admin.enroll", issues);
  const status = text(query.status);
  const listHref = hh69AdminHref({ bypass });

  if (!cohort) {
    return (
      <main className="px-4 py-6 text-ink sm:px-6 lg:px-8">
        <div className="mx-auto w-full max-w-7xl">
          <Hh69AdminNotices bypass={bypass} loadError={loadError} schemaMissing={schemaMissing} status={status} />
          {!loadError && !schemaMissing ? (
            <section className={`mt-6 ${card} grid justify-items-center gap-3 py-10 text-center`}>
              <h1 className="text-h3 font-semibold text-ink">ไม่พบโครงการนี้</h1>
              <p className="text-sm text-ink-muted">โครงการอาจถูกลบไปแล้ว หรือลิงก์ไม่ถูกต้อง</p>
              <Link className={buttonClass("secondary", "md")} href={listHref}>
                <ArrowLeft aria-hidden="true" className="size-4" />
                โครงการทั้งหมด
              </Link>
            </section>
          ) : null}
        </div>
      </main>
    );
  }

  const requestHeaders = await headers();
  const origin = publicOrigin(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"), requestHeaders.get("x-forwarded-proto"));
  const project = cohort;
  const href = (key: Hh69AdminTab, extra: Partial<Parameters<typeof hh69AdminHref>[0]> = {}) => hh69AdminHref({ bypass, cohort: project.id, tab: key, ...extra });
  const returnTo = href(tab);
  const phase = hh69AdminCohortPhase(project, now);
  const signUpUrl = `${origin}/login?mode=signup`;
  const updatedLabel = `${hh69BangkokClock(new Date(now).toISOString(), { seconds: true })} น.`;

  return (
    <main className="px-4 py-6 text-ink sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-7xl">
        <Hh69AdminProjectHeader
          cohort={project}
          copySuggestions={{ copy: hh69CopySuggestion(project, slugs, "copy"), test: hh69CopySuggestion(project, slugs, "test") }}
          disabled={bypass}
          listHref={listHref}
          phase={phase}
          publicUrl={hh69PublicUrl(origin, project.slug)}
          returnTo={returnTo}
        />
        <Hh69AdminNotices bypass={bypass} loadError={loadError} schemaMissing={schemaMissing} status={status} />
        <Hh69AdminProjectTabs hrefFor={(key) => href(key)} tab={tab} />

        {tab === "overview" ? (
          <Hh69AdminOverview
            bookings={bookings}
            bookingsHref={href("bookings")}
            cohort={project}
            kpis={hh69Kpis(rounds, bookings)}
            phase={phase}
            reportHrefs={{
              attendance: `${HH69_ADMIN_PATH}/report?cohort=${project.id}&kind=attendance${bypass ? "&bypass=admin" : ""}`,
              classes: `${HH69_ADMIN_PATH}/report?cohort=${project.id}&kind=classes${bypass ? "&bypass=admin" : ""}`,
            }}
            rounds={rounds}
            roundsHref={href("rounds")}
            settingsHref={href("settings", { hash: "window" })}
            updatedLabel={updatedLabel}
          />
        ) : null}
        {tab === "overview" && !bypass ? (
          <div className="mt-6">
            <Hh69AbsenceList
              groupLabel={(roundId) => {
                const round = rounds.find((item) => item.id === roundId);
                return round ? hh69AdminRoundLabel(round) : null;
              }}
              rows={absences.rows}
              unavailable={absences.unavailable}
            />
          </div>
        ) : null}

        {tab === "rounds" ? (
          <div className="mt-6">
            <Hh69AdminNoticeBoard
              bookings={bookings}
              classes={notices.classes}
              cohortId={project.id}
              disabled={bypass}
              listHref={(id) => `${href("rounds")}${href("rounds").includes("?") ? "&" : "?"}notice=${id}#notices`}
              notices={notices.list}
              ready={notices.ready}
              requestKey={randomUUID()}
              rounds={rounds}
              sent={notices.sent}
              targets={notices.targets}
            />
          </div>
        ) : null}

        {tab === "rounds" ? (
          <Hh69AdminRounds
            bookingCounts={bookingCounts}
            bookings={bookings}
            cohortId={project.id}
            credits={credits}
            disabled={bypass}
            members={members}
            nowMs={now}
            projectTitle={project.title}
            returnTo={returnTo}
            rounds={rounds}
            schedule={hh69Schedule(project)}
            signUpUrl={signUpUrl}
            upcoming={upcoming}
          />
        ) : null}

        {tab === "bookings" ? (
          <Hh69AdminBookings
            bookings={bookings}
            bookingsFailed={bookingsFailed}
            bypass={bypass}
            cancelId={isHh69Id(query.cancel) ? query.cancel : null}
            clearFilterHref={href("bookings")}
            cohort={project}
            disabled={bypass}
            exportHref={`${HH69_ADMIN_PATH}/export?cohort=${project.id}${bypass ? "&bypass=admin" : ""}`}
            filter={filter}
            formAction={`${HH69_ADMIN_PATH}/${project.id}`}
            hrefFor={({ cancel }) => href("bookings", { cancel, cancelled: filter.showCancelled, noMember: filter.noMember, q: filter.q || undefined, round: filter.roundId })}
            inviteText={hh69InviteText(project.title, signUpUrl)}
            members={members}
            rounds={rounds}
            shown={hh69FilterBookings(bookings, members ? filter : { ...filter, noMember: false }, members ?? undefined)}
            updatedLabel={updatedLabel}
          />
        ) : null}

        {tab === "sessions" ? (
          <Hh69AdminSessions
            bookings={bookings}
            checkinMinutes={checkinMinutes}
            coaches={coaches}
            cohortId={project.id}
            credits={credits}
            disabled={bypass}
            members={members}
            query={{ made: text(query.made), moved: text(query.moved), released: text(query.released), seated: text(query.seated), status }}
            rounds={rounds}
            sessionCount={sessionCount}
            sessions={sessions}
            week={week}
          />
        ) : null}

        {tab === "waits" ? <Hh69AdminWaits cohortId={project.id} disabled={bypass} moves={waits.moves} queues={waits.queues} ready={waits.ready} status={status} /> : null}

        {tab === "credits" ? <Hh69AdminCredits bookings={bookings} credits={credits} members={members} rounds={rounds} /> : null}

        {tab === "settings" ? (
          <Hh69AdminSettings
            counts={counts}
            countsFailed={countsFailed}
            disabled={bypass}
            learnerRules={learnerRules}
            origin={origin}
            project={project}
            returnTo={returnTo}
            status={status}
          />
        ) : null}
      </div>
    </main>
  );
}
