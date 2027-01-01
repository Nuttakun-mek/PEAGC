import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";

import { cleanup, createLogin, ensureClub, seedPairs, withDb } from "../support/local-db";
import { localStack } from "../support/local-env";

/**
 * Access control: an ordinary member (and a visitor without a login) cannot open staff pages or
 * call the staff-only database functions directly with the public API key, and nothing changes
 * when they try. Local database only (see e2e/support/local-env.ts).
 */

let member: { email: string; id: string; password: string };
let ids: Awaited<ReturnType<typeof seedPairs>>;
let otherMemberId: string;
let ownMemberId: string;
let seatId: string;
let sessionId: string;

const OTHER_NAME = "บุคคลอื่น ข้อมูลลับ";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    member = await createLogin("member");
    await db.query("insert into public.profiles (id, display_name) values ($1, 'สมาชิกทั่วไป')", [member.id]);
    await db.query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, member.id]);
    ownMemberId = (
      await db.query<{ id: string }>(
        "insert into public.members (club_id, user_id, full_name, email, status, coach_request_status, coach_requested_at) values ($1, $2, 'สมาชิก ทั่วไป', $3, 'active', 'requested', now()) returning id",
        [clubId, member.id, member.email],
      )
    ).rows[0].id;
    otherMemberId = (
      await db.query<{ id: string }>("insert into public.members (club_id, full_name, phone, status) values ($1, $2, '0899999999', 'active') returning id", [clubId, OTHER_NAME])
    ).rows[0].id;

    ids = await seedPairs(db, clubId, null);
    sessionId = (
      await db.query<{ id: string }>(
        "insert into hh69.sessions (cohort_id, round_id, session_index, starts_at, ends_at) select cohort_id, id, 1, starts_at, ends_at from hh69.rounds where id = $1 returning id",
        [ids.groupA],
      )
    ).rows[0].id;
    seatId = (await db.query<{ id: string }>("insert into hh69.seats (session_id, booking_id) values ($1, $2) returning id", [sessionId, ids.a1])).rows[0].id;
  });
});

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  withDb(async (db) => (await db.query(sql, params)).rows as T[]);

function publicClient() {
  const stack = localStack();
  return createClient(stack.apiUrl, stack.publishableKey, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function memberClient() {
  const client = publicClient();
  const { error } = await client.auth.signInWithPassword({ email: member.email, password: member.password });
  if (error) throw new Error(`Member sign-in failed: ${error.message}`);
  return client;
}

/** Fills in the sign-in form that is open and sends it. */
async function signIn(page: Page) {
  await page.locator('form input[name="email"]').fill(member.email);
  await page.locator('form input[name="password"]').fill(member.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
}

test("a member is turned away from staff pages and sees no one else's data", async ({ page }) => {
  await page.goto("/login");
  await signIn(page);
  await expect(page).not.toHaveURL(/\/login/);

  for (const path of ["/admin", "/admin/members", `/admin/members/${otherMemberId}`, "/admin/enroll", `/admin/enroll/${ids.cohortId}?tab=sessions`]) {
    await page.goto(path);
    await expect(page, path).not.toHaveURL(/\/admin/);
    await expect(page.getByText(OTHER_NAME)).toHaveCount(0);
  }
});

test("a sign-in link leads to a page of ours, never to another site", async ({ page }) => {
  const ownPage = /^http:\/\/127\.0\.0\.1:\d+\/(?!login)/;
  // Spellings of another site's address that begin like a page of ours.
  const elsewhere = ["/\\other-site.example/x", "/\t/other-site.example/x", "/.//other-site.example/x"];

  // Through the form: once as the link gives it, once changed in the page before it is sent.
  await page.goto(`/login?next=${encodeURIComponent(elsewhere[0])}`);
  const field = page.locator('form input[name="next"]');
  await expect(field).toHaveValue("/auth/complete");
  await field.evaluate((input: HTMLInputElement, value) => { input.value = value; }, elsewhere[2]);
  await signIn(page);
  await expect(page).toHaveURL(ownPage);

  // Already signed in: the link is followed at once.
  for (const next of elsewhere) {
    await page.goto(`/login?next=${encodeURIComponent(next)}`);
    await expect(page, JSON.stringify(next)).toHaveURL(ownPage);
  }
  await page.goto(`/login?next=${encodeURIComponent("/member/lessons")}`);
  await expect(page).toHaveURL(/\/member\/lessons$/);

  // The link of an e-mail. Only the first answer is read: the test server calls itself localhost there.
  const stack = localStack();
  const auth = createClient(stack.apiUrl, stack.secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
  for (const next of elsewhere) {
    const { data, error } = await auth.auth.admin.generateLink({ email: member.email, type: "magiclink" });
    expect(error).toBeNull();
    const answer = await page.request.get(`/auth/confirm?type=magiclink&token_hash=${data.properties?.hashed_token}&next=${encodeURIComponent(next)}`, { maxRedirects: 0 });
    expect(answer.headers().location, JSON.stringify(next)).toMatch(/^http:\/\/(127\.0\.0\.1|localhost):\d+\/$/);
  }
});

const instructorTypeId = async () => (await query<{ id: string }>("select id from public.member_types where is_instructor and club_id = (select club_id from public.members where id = $1)", [ownMemberId]))[0].id;

/** Staff-only calls, each run as `client`. Results are collected rather than thrown. */
async function tryStaffCalls(client: SupabaseClient) {
  const hh69 = client.schema("hh69");
  return {
    bookSeat: await hh69.rpc("book_seat", { target_booking: ids.b1, target_session: sessionId }),
    cancelSeat: await hh69.rpc("cancel_seat", { target_seat: seatId, why: "e2e" }),
    decideCoach: await client.rpc("decide_coach_request", { decision: "approve", target_member: ownMemberId }),
    markAttendance: await hh69.rpc("mark_attendance", { new_status: "absent", target_seat: seatId }),
    memberType: await client.rpc("set_member_type", { new_type: await instructorTypeId(), target_member: ownMemberId }),
    schedule: await hh69.rpc("schedule_cohort", { sessions: [], target_cohort: ids.cohortId }),
  };
}

function expectRefused(results: Awaited<ReturnType<typeof tryStaffCalls>>) {
  for (const [name, result] of Object.entries(results)) {
    // Either the database refuses the call, or the function answers "forbidden".
    const refused = Boolean(result.error) || result.data === "forbidden";
    expect(refused, `${name}: ${JSON.stringify(result.data ?? result.error?.message)}`).toBe(true);
  }
}

async function expectNothingChanged() {
  const [state] = await query<{ coach_roles: number; coach_status: string; seat_status: string; seats: number; sessions: number }>(
    `select (select status from hh69.seats where id = $1) as seat_status,
            (select count(*)::int from hh69.seats st join hh69.sessions s on s.id = st.session_id where s.cohort_id = $2) as seats,
            (select count(*)::int from hh69.sessions where cohort_id = $2) as sessions,
            (select count(*)::int from public.user_roles where user_id = $3 and role_key = 'coach') as coach_roles,
            (select coach_request_status from public.members where id = $4) as coach_status`,
    [seatId, ids.cohortId, member.id, ownMemberId],
  );
  expect(state).toEqual({ coach_roles: 0, coach_status: "requested", seat_status: "booked", seats: 1, sessions: 1 });
}

test("staff-only database functions refuse a member, and nothing changes", async () => {
  const client = await memberClient();
  expectRefused(await tryStaffCalls(client));
  await expectNothingChanged();
});

test("staff-only database functions refuse a visitor without a login", async () => {
  expectRefused(await tryStaffCalls(publicClient()));
  await expectNothingChanged();
});

test("a member reads only their own rows", async () => {
  const client = await memberClient();
  const members = await client.from("members").select("id");
  expect(members.error).toBeNull();
  expect((members.data ?? []).map((row) => row.id)).toEqual([ownMemberId]);

  for (const table of ["seats", "sessions", "bookings"]) {
    const { data } = await client.schema("hh69").from(table).select("id");
    expect(data ?? [], `hh69.${table}`).toEqual([]);
  }
  const audit = await client.from("audit_logs").select("id");
  expect(audit.data ?? []).toEqual([]);
});

test("a member cannot clear a forced password change from their own session", async () => {
  await withDb((db) => db.query(`update auth.users set raw_app_meta_data = raw_app_meta_data || '{"must_change_password": true}' where id = $1`, [member.id]));
  const client = await memberClient();
  // user_metadata is writable by the user; app_metadata (where the flag lives) is not.
  await client.auth.updateUser({ data: { must_change_password: false } });
  const [row] = await query<{ flag: boolean }>("select (raw_app_meta_data ->> 'must_change_password')::boolean as flag from auth.users where id = $1", [member.id]);
  expect(row.flag).toBe(true);
});
