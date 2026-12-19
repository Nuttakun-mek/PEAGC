import { expect, test } from "@playwright/test";
import pg from "pg";

import { cleanup, createAdmin, ensureClub, seedPairs, withDb } from "../support/local-db";
import { localStack } from "../support/local-env";

/**
 * Pair lessons when two staff act at the same moment. Each case opens two database sessions as
 * the same admin: the first call runs and keeps its transaction open, the second is sent while
 * the first still holds its locks, then the first commits. The result must be the same as if the
 * two calls had run one after the other. Local database only (see e2e/support/local-env.ts).
 */

let adminId: string;
let ids: Awaited<ReturnType<typeof seedPairs>>;
let lastSeat: string; // make-up session with capacity 1
let makeupA: string; // make-up sessions with room, on different days
let makeupB: string;

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  withDb(async (db) => (await db.query(sql, params)).rows as T[]);

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    const admin = await createAdmin(db, clubId);
    adminId = (await db.query<{ id: string }>("select id from auth.users where email = $1", [admin.email])).rows[0].id;
    ids = await seedPairs(db, clubId, null);

    const makeup = async (days: number, capacity: number) =>
      (
        await db.query<{ id: string }>(
          `insert into hh69.sessions (cohort_id, kind, starts_at, ends_at, capacity, min_to_run)
           values ($1, 'makeup', date_trunc('hour', now()) + make_interval(days => $2::int), date_trunc('hour', now()) + make_interval(days => $2::int, hours => 1), $3::smallint, 1)
           returning id`,
          [ids.cohortId, days, capacity],
        )
      ).rows[0].id;
    lastSeat = await makeup(10, 1);
    makeupA = await makeup(11, 2);
    makeupB = await makeup(12, 2);

    // A1 holds 3 of the course's 4 sessions (group A, weeks 2-4): exactly one credit left.
    for (const week of [2, 3, 4]) {
      const session = (
        await db.query<{ id: string }>(
          `insert into hh69.sessions (cohort_id, round_id, session_index, starts_at, ends_at)
           select cohort_id, id, $2::smallint, starts_at + make_interval(weeks => $2::int - 1), ends_at + make_interval(weeks => $2::int - 1) from hh69.rounds where id = $1
           returning id`,
          [ids.groupA, week],
        )
      ).rows[0].id;
      await db.query("insert into hh69.seats (session_id, booking_id) values ($1, $2)", [session, ids.a1]);
    }
  });
});

/** A database session acting as the E2E admin, inside an open transaction. */
async function adminSession() {
  const client = new pg.Client({ connectionString: localStack().dbUrl });
  await client.connect();
  await client.query("begin");
  await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "authenticated", sub: adminId })]);
  await client.query("set local role authenticated");
  return client;
}

/**
 * Runs `first` and keeps its transaction open, sends `second` from another session, checks that
 * `second` is either finished or waiting on a lock, then commits both. Returns both results.
 */
async function race(first: [string, unknown[]], second: [string, unknown[]]) {
  const a = await adminSession();
  const b = await adminSession();
  try {
    const firstResult = (await a.query<{ r: unknown }>(`select ${first[0]} as r`, first[1])).rows[0].r;
    const pending = b.query<{ r: unknown }>(`select ${second[0]} as r`, second[1]);
    // Let the second call reach the point where it reads or waits.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await a.query("commit");
    const secondResult = (await pending).rows[0].r;
    await b.query("commit");
    return [firstResult, secondResult];
  } finally {
    await a.end().catch(() => {});
    await b.end().catch(() => {});
  }
}

const liveSeats = async (sessionId: string) =>
  (await query<{ n: number }>("select count(*)::int as n from hh69.seats where session_id = $1 and status <> 'cancelled'", [sessionId]))[0].n;
const remaining = async (bookingId: string) =>
  (await query<{ n: number }>("select remaining::int as n from hh69.booking_credits where booking_id = $1", [bookingId]))[0].n;

test("two staff fill the last open seat at the same moment: one gets it, the other is told it is full", async () => {
  const results = await race(["hh69.book_seat($1, $2)", [lastSeat, ids.a2]], ["hh69.book_seat($1, $2)", [lastSeat, ids.b1]]);
  expect(results).toEqual(["booked", "full"]);
  expect(await liveSeats(lastSeat)).toBe(1);
});

test("a learner's last credit cannot be spent twice by two bookings at once", async () => {
  expect(await remaining(ids.a1)).toBe(1);
  const results = await race(["hh69.book_seat($1, $2)", [makeupA, ids.a1]], ["hh69.book_seat($1, $2)", [makeupB, ids.a1]]);
  expect(results).toEqual(["booked", "no-credit"]);
  expect(await remaining(ids.a1)).toBe(0);
  expect((await liveSeats(makeupA)) + (await liveSeats(makeupB))).toBe(1);
});

test("the same seat cancelled twice at once returns the credit once", async () => {
  const [{ id: seat }] = await query<{ id: string }>("select id from hh69.seats where session_id = $1 and booking_id = $2 and status = 'booked'", [makeupA, ids.a1]);
  const results = await race(["hh69.cancel_seat($1, 'ซ้ำ')", [seat]], ["hh69.cancel_seat($1, 'ซ้ำ')", [seat]]);
  expect(results).toEqual(["cancelled", "not-booked"]);
  const [{ n }] = await query<{ n: number }>(
    "select count(*)::int as n from public.lesson_entitlement_events where applicant_booking_id = $1 and event_type = 'cancel_credit_returned'",
    [ids.a1],
  );
  expect(n).toBe(1);
  expect(await remaining(ids.a1)).toBe(1);
});

test("the same learner checked in twice at once is recorded once", async () => {
  const [{ id: seat }] = await query<{ id: string }>(
    "select st.id from hh69.seats st join hh69.sessions s on s.id = st.session_id where s.round_id = $1 and st.booking_id = $2 and s.session_index = 2",
    [ids.groupA, ids.a1],
  );
  // Check-in opens 30 minutes before the start; move this session into that window.
  await query("update hh69.sessions set starts_at = now() - interval '5 minutes', ends_at = now() + interval '55 minutes' where id = (select session_id from hh69.seats where id = $1)", [seat]);
  const results = await race(["hh69.mark_attendance($1, 'attended')", [seat]], ["hh69.mark_attendance($1, 'attended')", [seat]]);
  expect(results).toEqual(["marked", "unchanged"]);
  const [{ n }] = await query<{ n: number }>(
    "select count(*)::int as n from public.lesson_entitlement_events where applicant_booking_id = $1 and event_type = 'attended'",
    [ids.a1],
  );
  expect(n).toBe(1);
});

test("an application is granted its sessions once, even if granted twice at the same moment", async () => {
  const grant = "public.lesson_entitlement_events (club_id, applicant_booking_id, source, event_type, delta_sessions, reason)";
  const [{ club_id: clubId }] = await query<{ club_id: string }>("select club_id from hh69.cohorts where id = $1", [ids.cohortId]);
  const a = new pg.Client({ connectionString: localStack().dbUrl });
  const b = new pg.Client({ connectionString: localStack().dbUrl });
  await a.connect();
  await b.connect();
  try {
    await a.query("begin");
    await b.query("begin");
    await a.query(`insert into ${grant} values ($1, $2, 'hh69', 'granted', 4, 'e2e')`, [clubId, ids.b1]);
    const second = b.query(`insert into ${grant} values ($1, $2, 'hh69', 'granted', 4, 'e2e')`, [clubId, ids.b1]).then(
      () => "inserted",
      (error: { code?: string }) => error.code,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    await a.query("commit");
    expect(await second).toBe("23505"); // unique_violation
    await b.query("rollback");
  } finally {
    await a.end().catch(() => {});
    await b.end().catch(() => {});
  }
  const [{ n }] = await query<{ n: number }>("select count(*)::int as n from public.lesson_entitlement_events where applicant_booking_id = $1 and event_type = 'granted'", [ids.b1]);
  expect(n).toBe(1);
});
