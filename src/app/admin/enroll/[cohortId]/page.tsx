import Link from "next/link";
import { headers } from "next/headers";
import type { PostgrestError } from "@supabase/supabase-js";
import { ArrowLeft, Trash2 } from "lucide-react";

import { hh69DeleteCohort } from "@/app/admin/enroll/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Hh69AdminAnonymizeForm } from "@/components/hh69/admin-anonymize-form";
import { Hh69AdminCohortForm } from "@/components/hh69/admin-cohort-form";
import { Hh69AdminBookings, Hh69AdminOverview } from "@/components/hh69/admin-overview";
import { Hh69AdminNotices, Hh69AdminProjectHeader, Hh69AdminProjectTabs } from "@/components/hh69/admin-project";
import { Hh69AdminCredits } from "@/components/hh69/admin-credits";
import { Hh69AdminLearnerRules } from "@/components/hh69/admin-learner-rules";
import { Hh69AdminRounds } from "@/components/hh69/admin-rounds";
import { Hh69AdminSessions } from "@/components/hh69/admin-sessions";
import { Hh69AdminWaits } from "@/components/hh69/admin-waits";
import { hh69SectionTitle } from "@/components/hh69/admin-ui";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { publicOrigin } from "@/lib/auth/recovery";
import { type Hh69ApplicantMember, hh69InviteText } from "@/lib/hh69/project-flow";
import {
  hh69AdminCohortPhase,
  hh69AdminHref,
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
import { hh69SortBookings } from "@/lib/hh69/admin-export";
import { HH69_ROUND_COLUMNS, hh69CountBookings, hh69LoadApplicantMembers, hh69LoadBookings, hh69LoadCohort, hh69LoadRounds, hh69LoadSlugs } from "@/lib/hh69/admin-data";
import { hh69AdminSample, hh69SampleCohorts } from "@/lib/hh69/admin-sample";
import { hh69Session } from "@/lib/hh69/db";
import { defaultLearnerRules, loadCheckinMinutes, loadLearnerRules, type LoadedLearnerRules } from "@/lib/hh69/learner-rules";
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
import { collectLoadErrors } from "@/lib/supabase/errors";

type Hh69ProjectPageProps = {
  params: Promise<{ cohortId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type Issue = { error: PostgrestError | null; label: string };

const text = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

/**
 * /admin/enroll/<cohort id> — one project (โครงการ) and everything that belongs to it: ภาพรวม,
 * กลุ่มเรียน, ผู้สมัคร, ตั้งค่าโครงการ and the PDPA clean-up. Nothing here touches another project.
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
        tab === "settings" || tab === "pdpa" ? hh69CountBookings(db, id) : null,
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
            rounds={rounds}
            roundsHref={href("rounds")}
            settingsHref={href("settings")}
            updatedLabel={updatedLabel}
          />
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
          <>
            <section className={`mt-6 ${card}`}>
              <h2 className={hh69SectionTitle}>ตั้งค่าโครงการ</h2>
              <p className="mb-4 mt-1 text-sm text-ink-muted">ทุกอย่างในหน้านี้ใช้กับโครงการ &quot;{project.title}&quot; เท่านั้น ไม่กระทบโครงการอื่น</p>
              {/* Keyed by updated_at too, so the form (holiday date boxes included) starts fresh after each save. */}
              <Hh69AdminCohortForm cohort={project} disabled={bypass} key={`${project.id}:${project.updated_at}`} origin={origin} returnTo={returnTo} />
            </section>

            {learnerRules ? (
              <Hh69AdminLearnerRules cohortId={project.id} disabled={bypass} loaded={learnerRules} returnTo={href("settings", { hash: "learner-rules" })} status={status} />
            ) : null}

            <section className="mt-6 grid gap-3 rounded-xl border border-danger/30 bg-white p-5 shadow-card">
              <h2 className={hh69SectionTitle}>{project.is_test ? "ลบโครงการทดสอบ" : "ลบโครงการ"}</h2>
              {project.is_test ? (
                <form action={hh69DeleteCohort} className="grid gap-3 sm:flex sm:items-center sm:justify-between">
                  <input name="cohortId" type="hidden" value={project.id} />
                  <input name="returnTo" type="hidden" value={returnTo} />
                  <p className="text-sm text-ink-muted">
                    {countsFailed
                      ? "ทดสอบเสร็จแล้วลบได้ทั้งโครงการ พร้อมกลุ่มเรียนและการสมัครทดสอบทั้งหมด กู้คืนไม่ได้"
                      : counts.total
                        ? `ทดสอบเสร็จแล้วลบได้ทั้งโครงการ พร้อมกลุ่มเรียนและการสมัครทดสอบ ${counts.total} รายการ (รวมที่ยกเลิกแล้ว) กู้คืนไม่ได้`
                        : "ทดสอบเสร็จแล้วลบได้ทั้งโครงการ พร้อมกลุ่มเรียนทั้งหมด (ยังไม่มีการสมัคร) กู้คืนไม่ได้"}
                  </p>
                  <ConfirmSubmitButton
                    className={buttonClass("danger", "md")}
                    confirmLabel="ลบโครงการทดสอบ"
                    details={
                      <p>
                        {project.title}
                        <br />
                        {`ลิงก์ /enroll/${project.slug} จะใช้ไม่ได้ กลุ่มเรียนและการสมัครทุกรายการของโครงการนี้จะถูกลบ`}
                      </p>
                    }
                    disabled={bypass}
                    message="ลบโครงการทดสอบนี้พร้อมการสมัครทดสอบทั้งหมด"
                    title="ลบโครงการทดสอบ"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                    ลบโครงการทดสอบ
                  </ConfirmSubmitButton>
                </form>
              ) : countsFailed ? (
                <p className="text-sm text-ink-muted">ตรวจจำนวนการสมัครไม่สำเร็จ ลองโหลดหน้าใหม่</p>
              ) : counts.total ? (
                <p className="text-sm text-ink-muted">
                  {`ลบไม่ได้ เพราะมีประวัติการสมัคร ${counts.total} รายการ (รวมที่ยกเลิกแล้ว) ถ้าไม่ใช้แล้วให้เลิกเผยแพร่หรือปิดรับสมัคร และลบข้อมูลส่วนบุคคลที่แท็บ "ข้อมูลส่วนบุคคล" เมื่อจบโครงการ`}
                </p>
              ) : (
                <form action={hh69DeleteCohort} className="grid gap-3 sm:flex sm:items-center sm:justify-between">
                  <input name="cohortId" type="hidden" value={project.id} />
                  <input name="returnTo" type="hidden" value={returnTo} />
                  <p className="text-sm text-ink-muted">โครงการนี้ยังไม่มีคนสมัคร ลบได้ทั้งโครงการพร้อมกลุ่มเรียนทั้งหมด กู้คืนไม่ได้</p>
                  <ConfirmSubmitButton
                    className={buttonClass("danger", "md")}
                    confirmLabel="ลบโครงการ"
                    details={
                      <p>
                        {project.title}
                        <br />
                        ลิงก์ {`/enroll/${project.slug}`} จะใช้ไม่ได้ และกลุ่มเรียนทั้งหมดของโครงการนี้จะถูกลบ
                      </p>
                    }
                    disabled={bypass}
                    message="ลบโครงการนี้"
                    title="ลบโครงการ"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                    ลบโครงการ
                  </ConfirmSubmitButton>
                </form>
              )}
            </section>
          </>
        ) : null}

        {tab === "pdpa" ? (
          <section className={`mt-6 ${card} grid gap-4`}>
            <div>
              <h2 className={hh69SectionTitle}>ลบข้อมูลส่วนบุคคลของโครงการนี้</h2>
              <p className="mt-1 text-sm text-ink-muted">
                เมื่อจบโครงการแล้ว ลบชื่อ นามสกุล ชื่อเล่น รหัสพนักงาน หมายเลขสมาชิก เบอร์โทร และ LINE ID ของผู้สมัครทุกคนใน &quot;{project.title}&quot;
                เหลือเลขที่การจอง เวลาจอง และจำนวนที่นั่งไว้ดูสถิติ กู้คืนไม่ได้ ควร Export Excel ที่แท็บผู้สมัครเก็บไว้ก่อนถ้ายังต้องใช้
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-3 sm:w-fit sm:grid-cols-[repeat(2,12rem)]">
              <div className="rounded-lg bg-canvas px-4 py-3">
                <dt className="text-sm text-ink-muted">การสมัครทั้งหมด</dt>
                <dd className="text-h2 font-semibold tabular-nums text-ink">{counts.total}</dd>
              </div>
              <div className="rounded-lg bg-canvas px-4 py-3">
                <dt className="text-sm text-ink-muted">ยังมีข้อมูลส่วนบุคคล</dt>
                <dd className="text-h2 font-semibold tabular-nums text-ink">{counts.remaining}</dd>
              </div>
            </dl>
            {counts.remaining > 0 ? (
              <Hh69AdminAnonymizeForm cohortId={project.id} disabled={bypass} remaining={counts.remaining} returnTo={returnTo} title={project.title} />
            ) : (
              <p className="text-sm font-medium text-success">{counts.total ? "ลบข้อมูลส่วนบุคคลของโครงการนี้ครบแล้ว" : "โครงการนี้ยังไม่มีการสมัคร"}</p>
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}
