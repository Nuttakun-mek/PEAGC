import { expect, type Page, request, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, PAIRS, seedPairs, withDb } from "../support/local-db";
import { reportsAroundToday } from "../support/reports";

/**
 * The learner's own tools: a secret calendar link for the phone (and a new one that kills the old
 * one), stars for a class they came to (staff read them without names), and the summary with a
 * certificate once the course is over. Local database only.
 */

type Login = { email: string; id: string; password: string };
let admin: { email: string; password: string };
let clubId: string;
let coachId: string;
let ids: Awaited<ReturnType<typeof seedPairs>>;
let learner: Login;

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

/** The learner's seat in the nth class of group A. */
const seat = async (index: number) =>
  (
    await query<{ id: string; session_id: string }>(
      "select st.id, st.session_id from hh69.seats st join hh69.sessions s on s.id = st.session_id where s.round_id = $1 and s.session_index = $2 and st.booking_id = $3 and st.status <> 'cancelled'",
      [ids.groupA, index, ids.a1],
    )
  )[0];
/** Moves the nth class of group A to `daysAgo` days back (an hour long) and marks the learner's seat. */
async function held(index: number, daysAgo: number, status: "absent" | "attended" | "late") {
  const mine = await seat(index);
  await query("update hh69.sessions set starts_at = now() - make_interval(days => $2), ends_at = now() - make_interval(days => $2) + interval '1 hour' where id = $1", [mine.session_id, daysAgo]);
  await query("update hh69.seats set status = $2, checked_in_at = now() where id = $1", [mine.id, status]);
  return mine;
}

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

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
  });
  const pro = await createLogin("tools-pro");
  learner = await createLogin("tools-learner");
  const proMember = await member(pro, "โปร ให้คะแนน", "โปรดาว");
  await query("insert into public.user_roles (club_id, user_id, role_key) values ($1, $2, 'coach')", [clubId, pro.id]);
  coachId = (
    await query<{ id: string }>("insert into public.lesson_coaches (club_id, full_name, nickname, user_id, member_id) values ($1, 'โปร ให้คะแนน', 'โปรดาว', $2, $3) returning id", [clubId, pro.id, proMember])
  )[0].id;
  const learnerId = await member(learner, "เอหนึ่ง ทดสอบ", "หนึ่ง");
  ids = await withDb((db) => seedPairs(db, clubId, coachId));
  await query("insert into public.lesson_applicant_links (club_id, booking_id, member_id, status, method) values ($1, $2, $3, 'linked', 'manual')", [clubId, ids.a1, learnerId]);
});

test("staff make the schedule; the learner sees how far they are", async ({ browser, page }) => {
  await signIn(page, admin);
  await page.goto(`/admin/enroll/${ids.cohortId}?tab=sessions`);
  await Promise.all([page.waitForURL(/status=s-sessions-generated/), page.getByRole("button", { name: "สร้างตารางเรียน" }).click()]);
  await held(1, 14, "attended");

  const mine = await browser.newPage({ viewport: { height: 812, width: 375 } });
  await signIn(mine, learner);
  await mine.goto("/member/lessons");
  await expect(mine.locator("#project-lessons").getByRole("progressbar", { name: `เรียนแล้ว 1 จาก ${PAIRS.sessionCount} คาบ` })).toBeVisible();
  await expect(mine.getByTestId("course-summary")).toHaveCount(0);
  await mine.close();
});

test("the calendar link: subscribe, the feed follows a cancelled class, a new link kills the old one", async ({ page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  await signIn(page, learner);
  await page.goto("/member/lessons");
  const section = page.locator("#calendar-link");
  await expect(section.getByRole("heading", { name: "เพิ่มคาบเรียนลงปฏิทินในมือถือ" })).toBeVisible();
  await section.getByRole("button", { name: "สร้างลิงก์ปฏิทิน" }).click();
  const field = section.getByRole("textbox", { name: "ลิงก์ปฏิทินของคุณ" });
  await expect(field).toHaveValue(/\/api\/calendar\/feed\/[0-9a-f]{64}\.ics$/);
  const first = await field.inputValue();
  await expect(section.getByRole("link", { name: "เพิ่มลงปฏิทิน iPhone" })).toHaveAttribute("href", first.replace(/^https?:/, "webcal:"));
  await expect(section.getByRole("link", { name: "เพิ่มลง Google ปฏิทิน" })).toHaveAttribute("href", /^https:\/\/calendar\.google\.com\/calendar\/render\?cid=webcal/);
  await section.getByText("วิธีเพิ่มลงปฏิทิน").click();
  await expect(section.getByText("iPhone / iPad")).toBeVisible();
  await section.scrollIntoViewIfNeeded();
  await shot(page, "calendar-link-375");

  // The calendar app: no login, no cookies.
  const app = await request.newContext();
  const feed = await app.get(first);
  expect(feed.status()).toBe(200);
  expect(feed.headers()["content-type"]).toContain("text/calendar");
  expect(feed.headers()["cache-control"]).toMatch(/max-age=\d+/);
  // Long lines are folded at 75 bytes (RFC 5545); a calendar app joins them again.
  const unfold = (text: string) => text.replace(/\r?\n[ \t]/g, "");
  const body = unfold(await feed.text());
  expect(body).toContain("BEGIN:VCALENDAR");
  expect(body).toContain(`SUMMARY:เรียนกอล์ฟ: ${PAIRS.cohortTitle}`);
  expect(body.match(/BEGIN:VEVENT/g)?.length).toBe(PAIRS.sessionCount);
  expect(body).toContain("ผู้สอน โปรทดสอบ"); // the group's instructor, as the learner's page names them
  expect(body).not.toContain("STATUS:CANCELLED");

  // Staff cancel the last class: on the next fetch the phone takes it off.
  const last = await seat(PAIRS.sessionCount);
  await query("update hh69.sessions set status = 'cancelled' where id = $1", [last.session_id]);
  await query("update hh69.seats set status = 'cancelled', cancelled_at = now() where id = $1", [last.id]);
  const after = unfold(await (await app.get(first)).text());
  expect(after).toContain(`UID:project-seat-${last.id}@peagc`);
  expect(after).toContain("STATUS:CANCELLED");

  // A new link: the old one answers 404 at once.
  await section.getByRole("button", { name: "สร้างลิงก์ใหม่" }).click();
  await page.getByRole("dialog", { name: "สร้างลิงก์ใหม่" }).getByRole("button", { name: "สร้างลิงก์ใหม่" }).click();
  await expect(section.getByRole("status")).toContainText("ลิงก์เดิมใช้ไม่ได้แล้ว");
  await expect(field).not.toHaveValue(first);
  const second = await field.inputValue();
  expect((await app.get(first)).status()).toBe(404);
  expect((await app.get(second)).status()).toBe(200);
  expect((await app.get(first.replace(/[0-9a-f]{64}/, "0".repeat(64)))).status()).toBe(404);
  await app.dispose();
});

test("stars for a class: asked once, saved, changeable; staff read them without the learner's name", async ({ page }) => {
  await page.setViewportSize({ height: 812, width: 375 });
  const rated = await held(2, 2, "late");
  await signIn(page, learner);
  await page.goto("/member");
  const prompt = page.getByRole("region", { name: "ให้คะแนนคาบเรียน" });
  await expect(prompt).toBeVisible();
  await prompt.getByRole("radio", { name: "4 ดาว" }).click();
  await prompt.locator('textarea[name="comment"]').fill("อธิบายเข้าใจง่าย อยากฝึกพัตต์เพิ่ม");
  await shot(page, "rating-prompt-375");
  await prompt.getByRole("button", { name: "ส่งคะแนน" }).click();
  await expect(prompt.getByRole("status")).toContainText("ให้ 4 ดาวแล้ว");
  expect(await query("select stars, comment from hh69.class_ratings where seat_id = $1", [rated.id])).toEqual([{ comment: "อธิบายเข้าใจง่าย อยากฝึกพัตต์เพิ่ม", stars: 4 }]);

  // Rated: no prompt; changed from the class list within the 7 days.
  await page.goto("/member/lessons");
  await expect(page.getByRole("region", { name: "ให้คะแนนคาบเรียน" })).toHaveCount(0);
  const section = page.locator("#project-lessons");
  await section.getByText(/^ดูทั้งหมด/).click();
  await section.getByText("คุณให้ 4 ดาว · แก้คะแนน").click();
  const form = section.locator("details[open] form").filter({ has: page.getByRole("radio", { name: "5 ดาว" }) });
  await form.getByRole("radio", { name: "5 ดาว" }).click();
  await form.getByRole("button", { name: "แก้คะแนน" }).click();
  await expect(section.getByRole("status")).toContainText("ให้ 5 ดาวแล้ว");
  await expect.poll(async () => (await query<{ stars: number }>("select stars from hh69.class_ratings where seat_id = $1", [rated.id]))[0].stars).toBe(5);

  // Another class: "ไว้ทีหลัง" hides the prompt in this browser.
  await held(3, 1, "attended");
  await page.goto("/member");
  await page.getByRole("region", { name: "ให้คะแนนคาบเรียน" }).getByRole("button", { name: "ไว้ทีหลัง" }).click();
  await expect(page.getByRole("region", { name: "ให้คะแนนคาบเรียน" })).toHaveCount(0);
  await page.reload();
  await expect(page.locator("#project-lessons")).toBeVisible();
  await expect(page.getByRole("region", { name: "ให้คะแนนคาบเรียน" })).toHaveCount(0);

  // Staff: average and comment per instructor and project, never who wrote it.
  await page.setViewportSize({ height: 900, width: 1280 });
  await signIn(page, admin);
  await page.goto(reportsAroundToday());
  const report = page.getByRole("region", { name: "คะแนนคาบเรียนจากผู้เรียน" });
  await expect(report.getByRole("cell", { name: "โปร ให้คะแนน" }).first()).toBeVisible();
  await expect(report.getByRole("cell", { name: PAIRS.cohortTitle }).first()).toBeVisible();
  await expect(report.getByRole("cell", { name: "5.0" }).first()).toBeVisible();
  await expect(report).toContainText("อธิบายเข้าใจง่าย อยากฝึกพัตต์เพิ่ม");
  await expect(report).not.toContainText("เอหนึ่ง");
  await page.setViewportSize({ height: 812, width: 375 });
  await report.scrollIntoViewIfNeeded();
  await shot(page, "reports-ratings-375");
});

test("once every class is held and ticked: the summary, the instructor's notes and a certificate", async ({ browser }) => {
  await held(1, 21, "attended");
  await held(2, 14, "late");
  await held(3, 7, "absent");
  // The cancelled last class is given back; the learner takes it in a make-up group that already ran.
  const last = await seat(PAIRS.sessionCount);
  if (last) await held(PAIRS.sessionCount, 3, "attended");
  else {
    await query(
      `with added as (
         insert into hh69.sessions (cohort_id, starts_at, ends_at, kind, capacity, coach_id, coach_name)
         values ($1, now() - interval '3 days', now() - interval '3 days' + interval '1 hour', 'makeup', 2, $2, 'โปร ให้คะแนน') returning id)
       insert into hh69.seats (session_id, booking_id, status, source) select id, $3, 'attended', 'makeup' from added`,
      [ids.cohortId, coachId, ids.a1],
    );
  }
  const first = await seat(1);
  await query("insert into hh69.class_notes (seat_id, booking_id, note, shown) values ($1, $2, 'วงสวิงดีขึ้นมาก', true) on conflict (seat_id) do update set note = excluded.note, shown = true", [first.id, ids.a1]);

  const phone = await browser.newPage({ viewport: { height: 812, width: 375 } });
  await signIn(phone, learner);
  await phone.goto("/member/lessons");
  const summary = phone.getByTestId("course-summary");
  await expect(summary).toContainText("เรียนจบคอร์สแล้ว");
  await expect(summary.getByRole("definition").nth(0)).toHaveText("2"); // มาเรียน
  await expect(summary.getByRole("definition").nth(1)).toHaveText("1"); // มาสาย
  await expect(summary.getByRole("definition").nth(2)).toHaveText("1"); // ขาด
  await expect(summary).toContainText("ผู้สอน โปรทดสอบ, โปร ให้คะแนน");
  await summary.getByText(/^บันทึกจากผู้สอน/).click();
  await expect(summary).toContainText("วงสวิงดีขึ้นมาก");
  await expect(phone.locator("#project-lessons").getByRole("progressbar")).toHaveCount(0);
  await summary.scrollIntoViewIfNeeded();
  await shot(phone, "course-summary-375");
  await phone.close();

  // On a computer the certificate downloads as a PNG.
  const desk = await browser.newPage({ viewport: { height: 900, width: 1280 } });
  await signIn(desk, learner);
  await desk.goto("/member/lessons");
  const [download] = await Promise.all([desk.waitForEvent("download"), desk.getByRole("button", { name: "บันทึกใบรับรองการเรียน" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^certificate-\d{4}-\d{2}-\d{2}\.png$/);
  await expect(desk.getByRole("img", { name: /ใบรับรองการเรียน.*เอหนึ่ง ทดสอบ/ })).toBeVisible();
  await desk.close();
});
