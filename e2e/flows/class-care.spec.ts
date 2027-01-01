import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, PAIRS, seedPairs, withDb } from "../support/local-db";
import { reportsAroundToday } from "../support/reports";

/**
 * Looking after project classes: a note the learner may read, leave and a stand-in for one class,
 * the overview and the reports counting the classes, and the learner told when a class is
 * cancelled. Local database only.
 */

type Login = { email: string; id: string; password: string };
let admin: { email: string; password: string };
let clubId: string;
let coachId: string;
let standInId: string;
let ids: Awaited<ReturnType<typeof seedPairs>>;
let learner: Login;
let learnerId: string;
let pro: Login;

test.describe.configure({ mode: "serial" });

const query = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => withDb(async (db) => (await db.query(sql, params)).rows as T[]);

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function shot(page: Page, name: string, fullPage = false) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage, path: `${process.env.E2E_SHOTS}/${name}.png` });
}

/** The nth class of group A (or another group), with its Bangkok day. */
const lesson = async (index: number, group?: string) =>
  (
    await query<{ coach_id: string | null; coach_name: string | null; day: string; id: string }>(
      "select id, coach_id, coach_name, to_char(starts_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as day from hh69.sessions where round_id = $1 and session_index = $2",
      [group ?? ids.groupA, index],
    )
  )[0];
const notices = async (memberId: string) =>
  (await query<{ body: string; subject: string }>("select subject, body from public.member_notifications where member_id = $1 order by created_at", [memberId])).map((row) => `${row.subject}: ${row.body}`);

async function member(login: Login, name: string, nickname: string) {
  await query("insert into public.profiles (id, display_name) values ($1, $2) on conflict (id) do nothing", [login.id, name]);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'member')", [clubId, login.id]);
  return (
    await query<{ id: string }>(
      `insert into public.members (club_id, user_id, full_name, nickname, email, status, member_type_id)
       values ($1, $2, $3, $4, $5, 'active', (select id from public.member_types where club_id = $1 and not is_instructor)) returning id`,
      [clubId, login.id, name, nickname, login.email],
    )
  )[0].id;
}
async function instructor(login: Login, name: string, nickname: string) {
  const id = await member(login, name, nickname);
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, login.id]);
  return (
    await query<{ id: string }>("insert into public.lesson_coaches (club_id, full_name, nickname, user_id, member_id) values ($1, $2, $3, $4, $5) returning id", [clubId, name, nickname, login.id, id])
  )[0].id;
}

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
  });
  pro = await createLogin("care-pro");
  learner = await createLogin("care-learner");
  coachId = await instructor(pro, "โปร ประจำกลุ่ม", "โปรหลัก");
  standInId = await instructor(await createLogin("care-other"), "โปร สอนแทน", "โปรแทน");
  learnerId = await member(learner, "เอหนึ่ง ทดสอบ", "หนึ่ง");
  ids = await withDb((db) => seedPairs(db, clubId, coachId));
  await query(
    "insert into public.lesson_applicant_links (club_id, booking_id, member_id, status, method) values ($1, $2, $3, 'linked', 'manual')",
    [clubId, ids.a1, learnerId],
  );
});

test("the instructor writes a note for each learner; only the one marked for it is read by the learner", async ({ browser, page }) => {
  await signIn(page, admin);
  await page.goto(`/admin/enroll/${ids.cohortId}?tab=sessions`);
  await Promise.all([page.waitForURL(/status=s-sessions-generated/), page.getByRole("button", { name: "สร้างตารางเรียน" }).click()]);

  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, pro);
  const first = await lesson(1);
  await page.goto(`/coach?date=${first.day}&class=${first.id}`);
  const panel = page.getByRole("dialog", { name: /^ผู้เรียนในคาบ/ });
  const row = (name: string) => panel.locator("li").filter({ hasText: name });
  await row("เอหนึ่ง").getByRole("button", { name: /^มา:/ }).click();
  await expect(row("เอหนึ่ง").getByRole("button", { name: /^มา:/ })).toHaveAttribute("aria-pressed", "true");
  for (const [name, text, shown] of [["เอหนึ่ง", "จับกริปถูกแล้ว ครั้งหน้าฝึกพัตต์", true], ["เอสอง", "ต้องเริ่มใหม่ตั้งแต่ท่ายืน", false]] as const) {
    await row(name).getByText("จดบันทึกการสอน").click();
    await expect(row(name).getByLabel("ให้ผู้เรียนเห็นบันทึกนี้")).not.toBeChecked();
    await row(name).locator('textarea[name="note"]').fill(text);
    if (shown) await row(name).getByLabel("ให้ผู้เรียนเห็นบันทึกนี้").check();
    if (shown) await shot(page, "note-form-375");
    await row(name).getByRole("button", { exact: true, name: "บันทึก" }).click();
    await expect(row(name)).toContainText(shown ? "ผู้เรียนเห็นบันทึกนี้" : "ผู้เรียนไม่เห็น");
    await expect(row(name).getByText("แก้บันทึก")).toBeVisible();
  }
  expect(await query("select n.note, n.shown from hh69.class_notes n join hh69.seats s on s.id = n.seat_id where s.session_id = $1 order by n.shown", [first.id])).toEqual([
    { note: "ต้องเริ่มใหม่ตั้งแต่ท่ายืน", shown: false },
    { note: "จับกริปถูกแล้ว ครั้งหน้าฝึกพัตต์", shown: true },
  ]);

  const mine = await browser.newPage({ viewport: { height: 812, width: 375 } });
  await signIn(mine, learner);
  await mine.goto("/member");
  const box = mine.getByText("บันทึกจากผู้สอน").first();
  await expect(box).toBeVisible();
  await expect(mine.getByText("จับกริปถูกแล้ว ครั้งหน้าฝึกพัตต์").first()).toBeVisible();
  await box.scrollIntoViewIfNeeded();
  await shot(mine, "note-learner-375");
  await expect(mine.getByText("ต้องเริ่มใหม่ตั้งแต่ท่ายืน")).toHaveCount(0);
  await mine.close();
});

test("leave for one class: the instructor asks, staff see it first thing and name a stand-in, the learner hears it", async ({ page }) => {
  const second = await lesson(2);
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, pro);
  await page.goto(`/coach?date=${second.day}&class=${second.id}`);
  const panel = page.getByRole("dialog", { name: /^ผู้เรียนในคาบ/ });
  await panel.getByText("สอนคาบนี้ไม่ได้").click();
  await panel.locator('textarea[name="reason"]').fill("ไปแข่งที่เชียงใหม่");
  await panel.getByRole("button", { name: "ส่งคำขอ" }).scrollIntoViewIfNeeded();
  await shot(page, "leave-form-375");
  await panel.getByRole("button", { name: "ส่งคำขอ" }).click();
  await expect(page.getByText("ส่งคำขอแล้ว").first()).toBeVisible();
  await expect(panel).toContainText("เหตุผล: ไปแข่งที่เชียงใหม่");
  await expect(panel.getByRole("button", { name: "ยกเลิกคำขอ" })).toBeVisible();
  // Still theirs until staff decide.
  expect((await lesson(2)).coach_id).toBe(coachId);

  await page.setViewportSize({ height: 900, width: 1280 });
  await signIn(page, admin);
  await page.goto("/admin");
  await expect(page.locator("#project-title")).toBeVisible();
  await shot(page, "overview-1280", true);
  await page.getByRole("link", { name: /คำขอจากผู้สอน 1 รายการ/ }).click();
  await expect(page).toHaveURL(/\/admin\/lessons/);
  const queue = page.locator("#coach-requests");
  await queue.locator("summary").first().click();
  await expect(queue).toContainText("ไปแข่งที่เชียงใหม่");
  await queue.locator('select[name="coachId"]').selectOption(standInId);
  await shot(page, "leave-queue-1280");
  await queue.getByRole("button", { exact: true, name: "อนุมัติ" }).click();
  await expect(page.getByText("อนุมัติแล้ว")).toBeVisible();
  expect(await lesson(2)).toMatchObject({ coach_id: standInId, coach_name: "โปรแทน" });
  // The group keeps its instructor for the other classes.
  expect((await lesson(3)).coach_id).toBe(coachId);
  expect((await notices(learnerId)).join("\n")).toContain("โปรแทน");

  // Generating the schedule again leaves the stand-in where staff put them.
  await page.goto(`/admin/enroll/${ids.cohortId}?tab=sessions`);
  const again = page.getByRole("button", { name: /สร้างตาราง|ปรับตาราง|อัปเดตตาราง/ });
  if (await again.count()) await Promise.all([page.waitForURL(/status=s-/), again.first().click()]);
  expect((await lesson(2)).coach_id).toBe(standInId);
});

test("staff put another instructor on one class from the calendar; a busy one is refused", async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await signIn(page, admin);
  const third = await lesson(3);
  await page.goto(`/admin/lessons?date=${third.day}&class=${third.id}`);
  const panel = page.getByRole("dialog");
  await panel.getByText("เปลี่ยนผู้สอนเฉพาะคาบนี้").click();
  await panel.locator('select[name="coachId"]').selectOption(standInId);
  await shot(page, "change-instructor-1280");
  await panel.getByRole("button", { exact: true, name: "เปลี่ยน" }).click();
  await expect.poll(async () => (await lesson(3)).coach_id).toBe(standInId);
  // The first instructor now has another class at that time.
  await query("update hh69.sessions set coach_id = $2, has_stand_in = true, starts_at = (select starts_at from hh69.sessions where id = $3), ends_at = (select ends_at from hh69.sessions where id = $3) where round_id = $1 and session_index = 2", [ids.groupB, coachId, third.id]);
  await page.goto(`/admin/lessons?date=${third.day}&class=${third.id}`);
  await panel.getByText("เปลี่ยนผู้สอนเฉพาะคาบนี้").click();
  await panel.locator('select[name="coachId"]').selectOption(coachId);
  await panel.getByRole("button", { exact: true, name: "เปลี่ยน" }).click();
  await expect(page.getByText("ผู้สอนคนนี้มีคาบสอนเวลาชนกันอยู่แล้ว").first()).toBeVisible();
  expect((await lesson(3)).coach_id).toBe(standInId);
});

test("the overview finds the class nobody finished ticking off, and the reports count project classes", async ({ page }) => {
  await query("update hh69.sessions set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where round_id = $1 and session_index = 1", [ids.groupA]);
  await page.setViewportSize({ height: 900, width: 1280 });
  await signIn(page, admin);
  await page.goto("/admin");
  await page.getByRole("link", { name: /คาบยังไม่เช็กชื่อ 1 คาบ/ }).click();
  await expect(page).toHaveURL(/tab=today/);
  const row = page.locator("li").filter({ hasText: "เอสอง" }).last();
  await row.getByRole("button", { name: /^ขาด/ }).click();
  await expect.poll(async () => (await query<{ status: string }>("select st.status from hh69.seats st join hh69.sessions s on s.id = st.session_id where s.round_id = $1 and s.session_index = 1 and st.booking_id = $2", [ids.groupA, ids.a2]))[0].status).toBe("absent");
  await page.goto("/admin");
  await expect(page.getByText("คาบยังไม่เช็กชื่อ")).toHaveCount(0);
  // Many classes on one day: one line, opened when wanted.
  await query(
    `with added as (
       insert into hh69.sessions (cohort_id, starts_at, ends_at, kind, is_extra, capacity)
       select $1, now() + interval '3 days' + n * interval '1 minute', now() + interval '3 days 1 hour', 'makeup', true, 2 from generate_series(1, 4) n returning id)
     insert into hh69.seats (session_id, booking_id) select id, $2 from added`,
    [ids.cohortId, ids.b1],
  );
  await page.goto("/admin");
  const folded = page.locator("details", { hasText: "คาบโครงการ 4 คาบ" });
  await expect(folded.locator("a")).toHaveCount(4);
  await expect(folded.locator("a").first()).toBeHidden();
  await folded.locator("summary").click();
  await expect(folded.locator("a").first()).toBeVisible();
  await page.setViewportSize({ height: 812, width: 375 });
  await shot(page, "overview-375", true);

  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto(reportsAroundToday());
  await expect(page.getByRole("cell", { name: PAIRS.cohortTitle }).or(page.getByRole("rowheader", { name: PAIRS.cohortTitle })).first()).toBeVisible();
  await expect(page.getByText("โปร ประจำกลุ่ม (โปรหลัก)").first()).toBeVisible();
  await shot(page, "reports-1280", true);
});

test("a cancelled class: the learner reads why in the app and gets the credit back", async ({ page }) => {
  const fourth = await lesson(4);
  await signIn(page, admin);
  const [{ monday }] = await query<{ monday: string }>("select to_char(date_trunc('week', $1::date), 'YYYY-MM-DD') as monday", [fourth.day]);
  await page.goto(`/admin/enroll/${ids.cohortId}?tab=sessions&week=${monday}`);
  const card = page.locator("li").filter({ has: page.locator(`input[name="sessionId"][value="${fourth.id}"]`) }).last();
  await card.getByRole("button", { exact: true, name: "ยกเลิกคาบ" }).click();
  const dialog = page.locator("dialog[open]");
  await dialog.locator('[name="reason"]').fill("สนามปิดซ่อม");
  await dialog.getByRole("button", { name: "ยืนยันยกเลิกคาบ" }).click();
  await expect.poll(async () => (await notices(learnerId)).join("\n")).toContain("สนามปิดซ่อม");
  expect((await notices(learnerId)).join("\n")).toContain("ได้สิทธิ์เรียนคืน 1 ครั้ง");
});

test("from the calendar's class panel staff cancel a seat, put a learner back in, and cancel the class", async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await signIn(page, admin);
  const fifth = await lesson(2);
  const seatOf = async (booking: string) =>
    (await query<{ status: string }>("select status from hh69.seats where session_id = $1 and booking_id = $2 order by created_at desc limit 1", [fifth.id, booking]))[0]?.status;
  await page.goto(`/admin/lessons?date=${fifth.day}&class=${fifth.id}`);
  const panel = page.getByRole("dialog");
  await panel.getByRole("button", { name: "ยกเลิกที่นั่ง: เอสอง ทดสอบ" }).click();
  await page.getByRole("button", { exact: true, name: "ยกเลิกที่นั่ง" }).last().click();
  await expect(page.getByText("ยกเลิกที่นั่งแล้ว ผู้เรียนได้สิทธิ์คืน 1 คาบ").first()).toBeVisible();
  expect(await seatOf(ids.a2)).toBe("cancelled");
  // Still in the panel: the seat is free, and she has a class left to put back in.
  await panel.locator('select[name="bookingId"]').selectOption(ids.a2);
  await shot(page, "panel-add-learner-1280");
  await panel.getByRole("button", { exact: true, name: "เพิ่ม" }).click();
  await expect(page.getByText("ลงชื่อผู้เรียนในคาบแล้ว").first()).toBeVisible();
  await expect.poll(() => seatOf(ids.a2)).toBe("booked");
  await panel.getByRole("button", { exact: true, name: "ยกเลิกคาบนี้" }).click();
  const dialog = page.locator("dialog[open]").last();
  await dialog.locator('[name="reason"]').fill("ผู้สอนติดธุระ");
  await dialog.getByRole("button", { name: "ยืนยันยกเลิกคาบ" }).click();
  await expect(page.getByText("ยกเลิกคาบแล้ว").first()).toBeVisible();
  await expect.poll(async () => (await query<{ status: string }>("select status from hh69.sessions where id = $1", [fifth.id]))[0].status).toBe("cancelled");
  await expect(page).toHaveURL(/\/admin\/lessons/);
  await expect(panel.getByRole("button", { name: "ยกเลิกคาบนี้" })).toHaveCount(0);
});

test("งดเรียนทั้งวัน closes that day's project classes too and gives the seats back", async ({ page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, admin);
  const sixth = await lesson(3, ids.groupB);
  await page.goto(`/admin/lessons?date=${sixth.day}`);
  const day = page.locator("section").filter({ has: page.locator(`a[href*="${sixth.id}"]`) }).last();
  await day.getByRole("button", { name: /^งดเรียนทั้งวัน/ }).click();
  const dialog = page.locator("dialog[open]").last();
  await expect(dialog).toContainText("คาบโครงการ");
  await dialog.locator('[name="reason"]').fill("พายุเข้า");
  await shot(page, "close-day-375");
  await dialog.getByRole("button", { name: "ยืนยันงดเรียน" }).click();
  await expect(page.getByText(/งดเรียนแล้ว ยกเลิก.*คาบโครงการ/).first()).toBeVisible();
  await expect.poll(async () => (await query<{ status: string }>("select status from hh69.sessions where id = $1", [sixth.id]))[0].status).toBe("cancelled");
  // Everyone in it gets the class back, with the reason on the class.
  expect(await query<{ status: string }>("select distinct status from hh69.seats where session_id = $1", [sixth.id])).toEqual([{ status: "cancelled" }]);
  expect((await query<{ cancel_reason: string }>("select cancel_reason from hh69.sessions where id = $1", [sixth.id]))[0].cancel_reason).toBe("พายุเข้า");
});
