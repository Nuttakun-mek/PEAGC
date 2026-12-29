import { createClient } from "@supabase/supabase-js";
import pg from "pg";

import { localStack } from "./local-env";

/** Everything the flow creates is tagged so it can be removed without touching other local data. */
export const E2E = {
  clubName: "ชมรมทดสอบ E2E",
  clubShortName: "E2E",
  cohortSlug: "e2e-half-half",
  cohortTitle: "E2E โครงการกอล์ฟคนละครึ่ง",
  emailDomain: "peagc.test",
  sessionCount: 10,
};

export async function withDb<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: localStack().dbUrl });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/**
 * Removes what earlier runs created. lesson_entitlement_events is append-only, so its guard
 * trigger is switched off for this delete only — allowed here because localStack() refused any
 * database that is not on this machine.
 */
export async function cleanup(client: pg.Client) {
  let slips: string[] = [];
  await client.query("begin");
  try {
    const club = (await client.query<{ id: string }>("select id from public.clubs where short_name = $1", [E2E.clubShortName])).rows[0]?.id;
    const users = (await client.query<{ id: string }>("select id from auth.users where email like $1", [`e2e-%@${E2E.emailDomain}`])).rows.map((row) => row.id);
    if (club) {
      await client.query("alter table public.lesson_entitlement_events disable trigger lesson_entitlement_events_append_only");
      await client.query("delete from public.lesson_entitlement_events where club_id = $1", [club]);
      await client.query("alter table public.lesson_entitlement_events enable trigger lesson_entitlement_events_append_only");
      await client.query("delete from public.audit_logs where club_id = $1", [club]);
      // Courses, packages and rounds added from /admin/lessons (lessons-admin.spec.ts).
      await client.query("delete from public.lesson_slots where club_id = $1", [club]);
      // Days closed with "งดเรียนทั้งวัน" (class-care.spec.ts), signed by the test admin; after the rounds that point at them.
      await client.query("delete from public.lesson_closures where club_id = $1", [club]);
      // "เปิดจองทันที" writes the club's booking window, signed by the test admin.
      await client.query("delete from public.lesson_booking_settings where club_id = $1", [club]);
      await client.query("delete from public.lesson_packages where club_id = $1", [club]);
      await client.query("delete from public.lesson_programs where club_id = $1", [club]);
      await client.query("delete from public.lesson_coaches where club_id = $1", [club]);
      await client.query("delete from public.lesson_coach_types where club_id = $1 and code <> 'TP/GI'", [club]);
      // The members' switches, signed by the test admin who pressed them.
      await client.query("delete from public.club_modules where club_id = $1", [club]);
      await client.query("delete from public.lesson_venues where club_id = $1", [club]);
      await client.query("delete from public.password_reset_requests where club_id = $1", [club]);
      // Events with their registrations, competitions and cards (live-scoring.spec.ts); before members.
      await client.query("delete from public.events where club_id = $1", [club]);
      await client.query("delete from public.golf_courses where club_id = $1", [club]);
      // Bank statements with their lines (event-payments.spec.ts), signed by the test admin.
      await client.query("delete from public.bank_statement_imports where club_id = $1", [club]);
      // The account entrants pay to and the slips they attached (event-entry.spec.ts, competition-journey.spec.ts).
      await client.query("delete from public.club_payment_settings where club_id = $1", [club]);
      slips = (await client.query<{ object_path: string }>("delete from public.files where club_id = $1 and bucket = 'payment-proofs' returning object_path", [club])).rows.map((row) => row.object_path);
      // Order of Merit rules (order-of-merit.spec.ts), signed by the test admin.
      await client.query("delete from public.club_merit_settings where club_id = $1", [club]);
      await client.query("delete from public.members where club_id = $1", [club]);
      await client.query("delete from public.member_code_reservations where club_id = $1", [club]);
      // Association directory rows (member-review.spec.ts); members point at them, so after members.
      await client.query("delete from public.employee_directory where club_id = $1", [club]);
    }
    // Sessions and seats go with their cohort (on delete cascade).
    await client.query("delete from hh69.bookings where cohort_id in (select id from hh69.cohorts where slug like 'e2e-%')");
    await client.query("delete from hh69.rounds where cohort_id in (select id from hh69.cohorts where slug like 'e2e-%')");
    await client.query("delete from hh69.cohorts where slug like 'e2e-%'");
    if (users.length) {
      await client.query("delete from public.audit_logs where actor_user_id = any($1::uuid[])", [users]);
      // Roles a test admin granted (e.g. coach) point at that admin through created_by.
      await client.query("delete from public.user_roles where user_id = any($1::uuid[]) or created_by = any($1::uuid[])", [users]);
      await client.query("delete from auth.users where id = any($1::uuid[])", [users]);
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
  if (slips.length) {
    const { apiUrl, secretKey } = localStack();
    await createClient(apiUrl, secretKey, { auth: { persistSession: false } }).storage.from("payment-proofs").remove(slips);
  }
}

/** The E2E club (the only active club; the sign-up form joins the first active club). */
export async function ensureClub(client: pg.Client) {
  let clubId = (await client.query<{ id: string }>("select id from public.clubs where short_name = $1", [E2E.clubShortName])).rows[0]?.id;
  if (!clubId) {
    clubId = (await client.query<{ id: string }>("insert into public.clubs (name, short_name) values ($1, $2) returning id", [E2E.clubName, E2E.clubShortName])).rows[0].id;
  }
  await client.query(
    "insert into public.member_types (club_id, name, is_instructor) values ($1, 'สมาชิกทั่วไป', false), ($1, 'ผู้สอน', true) on conflict (club_id, name) do nothing",
    [clubId],
  );
  return clubId;
}

export type Applicant = { email: string; employeeCode: string; firstName: string; lastName: string; nickname: string; password: string; phone: string };

/** The test club, an admin, and one hh69 lesson application made before the applicant was a member. */
export async function seed(client: pg.Client, applicant: Applicant) {
  const others = await client.query<{ n: number }>(
    "select count(*)::int as n from public.clubs where status = 'active' and archived_at is null and short_name <> $1",
    [E2E.clubShortName],
  );
  if (others.rows[0].n > 0) {
    throw new Error("The local database has other active clubs. The sign-up form joins the first active club, so this flow needs a dedicated local database.");
  }

  const clubId = await ensureClub(client);

  const cohortId = (
    await client.query<{ id: string }>(
      "insert into hh69.cohorts (club_id, title, slug, session_count, is_published) values ($1, $2, $3, $4, true) returning id",
      [clubId, E2E.cohortTitle, E2E.cohortSlug, E2E.sessionCount],
    )
  ).rows[0].id;
  const roundId = (
    await client.query<{ id: string }>(
      "insert into hh69.rounds (cohort_id, starts_at, ends_at, coach, capacity) values ($1, now() + interval '7 days', now() + interval '7 days 1 hour', 'โค้ชทดสอบ', 2) returning id",
      [cohortId],
    )
  ).rows[0].id;
  // Written the way the hh69 form stores it: spaced phone, employee ID with a stray space.
  await client.query(
    "insert into hh69.bookings (ref, cohort_id, round_id, emp_id, first_name, last_name, nickname, phone, member_no, terms_version, consented_at) values ($1, $2, $3, $4, $5, $6, $7, $8, '55555', 1, now())",
    [`E2E-${Date.now()}`, cohortId, roundId, ` ${applicant.employeeCode}`, applicant.firstName, applicant.lastName, applicant.nickname, applicant.phone.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3")],
  );

  return { clubId };
}

/** Admin login for the flow, created through the local Auth API. */
export async function createAdmin(client: pg.Client, clubId: string) {
  const stack = localStack();
  const auth = createClient(stack.apiUrl, stack.secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const email = `e2e-admin-${Date.now()}@${E2E.emailDomain}`;
  const password = `E2e-${Math.random().toString(36).slice(2)}-Admin!`;
  const { data, error } = await auth.auth.admin.createUser({ email, email_confirm: true, password });
  if (error || !data.user) throw new Error(`Could not create the E2E admin: ${error?.message}`);
  await client.query("insert into public.profiles (id, display_name) values ($1, 'ผู้ดูแลทดสอบ E2E') on conflict (id) do nothing", [data.user.id]);
  await client.query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'club_admin')", [clubId, data.user.id]);
  return { email, password };
}

/** A login with a password, created through the local Auth API. */
export async function createLogin(prefix: string) {
  const stack = localStack();
  const auth = createClient(stack.apiUrl, stack.secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const email = `e2e-${prefix}-${Date.now()}@${E2E.emailDomain}`;
  const password = `E2e-${Math.random().toString(36).slice(2)}-${prefix}!`;
  const { data, error } = await auth.auth.admin.createUser({ email, email_confirm: true, password });
  if (error || !data.user) throw new Error(`Could not create the E2E login ${prefix}: ${error?.message}`);
  return { email, id: data.user.id, password };
}

export const PAIRS = { cohortSlug: "e2e-pairs", cohortTitle: "E2E คาบเรียนคู่", sessionCount: 4 };

/**
 * A pair-lesson course: group A (two learners, its instructor = coachId) whose first session
 * started 10 minutes ago, so check-in is open; group B (one learner) starting in two days.
 * Each group meets weekly on the weekday of its first session.
 */
export async function seedPairs(client: pg.Client, clubId: string, coachId: string | null) {
  const cohortId = (
    await client.query<{ id: string }>(
      "insert into hh69.cohorts (club_id, title, slug, session_count, is_published) values ($1, $2, $3, $4, true) returning id",
      [clubId, PAIRS.cohortTitle, PAIRS.cohortSlug, PAIRS.sessionCount],
    )
  ).rows[0].id;
  const round = async (startOffset: string, coach: string | null) =>
    (
      await client.query<{ id: string }>(
        `insert into hh69.rounds (cohort_id, starts_at, ends_at, coach, coach_id, capacity, weekdays)
         values ($1, date_trunc('minute', now() + $2::interval), date_trunc('minute', now() + $2::interval + interval '1 hour'), 'โปรทดสอบ', $3, 2,
                 array[extract(dow from (now() + $2::interval) at time zone 'Asia/Bangkok')::smallint])
         returning id`,
        [cohortId, startOffset, coach],
      )
    ).rows[0].id;
  const groupA = await round("-10 minutes", coachId);
  const groupB = await round("2 days", null);
  const learner = async (roundId: string, ref: string, first: string) =>
    (
      await client.query<{ id: string }>(
        `insert into hh69.bookings (ref, cohort_id, round_id, emp_id, first_name, last_name, phone, terms_version, consented_at)
         values ($1, $2, $3, $1, $4, 'ทดสอบ', '0800000000', 1, now()) returning id`,
        [ref, cohortId, roundId, first],
      )
    ).rows[0].id;
  return {
    a1: await learner(groupA, `PA1-${Date.now()}`, "เอหนึ่ง"),
    a2: await learner(groupA, `PA2-${Date.now()}`, "เอสอง"),
    b1: await learner(groupB, `PB1-${Date.now()}`, "บีหนึ่ง"),
    cohortId,
    groupA,
    groupB,
  };
}
