import { type Browser, expect, type Locator, type Page } from "@playwright/test";
import type pg from "pg";

import { test } from "../support/browser";
import { COURSE, enableEventModules, type EntrySeed, seedCompetition, seedCourse, seedEntry, seedEvent, seedGroup, seedMember, seedPayment, today } from "../support/events";
import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";

/**
 * What staff press less often, but has to work the day it is needed: an entry joined to its member by
 * hand, the person approved before the money, somebody who does not turn up (and then does), a seat
 * for who waits at the course, another division or tee for one player, a card typed and corrected at
 * the table, an event for one department only, and an event that is finished, called off, put away and
 * brought back. Local database only.
 */

const person = (code: string, first: string, last: string, no: number, more: Partial<EntrySeed> = {}): EntrySeed => ({ associationCode: `7200${no}`, code: `E2E-S-${code}`, first, last, phone: `089000200${no}`, ...more });

/** Invented people. */
const people = {
  ora: person("ORA", "อรทัย", "ชื่อเดิม", 1, { prefix: "นางสาว" }), // the member record has her new last name
  som: person("SOX", "สมหมาย", "พิมพ์ผิด", 2), // typed X for M: nobody has this code
  double: person("DBL", "อรทัย", "ชื่อใหม่", 3), // a second entry of the first member, under another code
  krit: person("KRIT", "กฤต", "มาสาย", 4),
  nan: person("NAN", "นันท์", "มาตรงเวลา", 5),
  queue: person("QUE", "คิม", "รอคิว", 6),
};
type Key = keyof typeof people;

let admin: { email: string; password: string };
let clubId = "";
let tees: { courseId: string; red: string; white: string };
let deskId = "";
let dayId = "";
const members = { ora: "", som: "" };
const entries = {} as Record<Key, { ref: string; registrationId: string; token: string }>;

test.describe.configure({ mode: "serial" });
test.use({ viewport: { height: 900, width: 1280 } });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    await enableEventModules(db, clubId);
    tees = await seedCourse(db, clubId);
    members.ora = await seedMember(db, clubId, { code: "E2E-S-ORA", first: "อรทัย", last: "ชื่อใหม่" });
    members.som = await seedMember(db, clubId, { code: "E2E-S-SOM", first: "สมหมาย", last: "ชื่อถูก" });

    deskId = await seedEvent(db, clubId, { fee: 500, name: "คัดตัว E2E งานเจ้าหน้าที่", requireAssociation: true, slug: "e2e-staff-desk" });
    for (const key of ["ora", "som", "double"] as const) entries[key] = await seedEntry(db, deskId, people[key]);
    await seedPayment(db, clubId, entries.ora.registrationId, { amount: 500, slip: true });

    // The day itself: two places, both paid, and one person in the queue.
    dayId = await seedEvent(db, clubId, { capacity: 2, courseTeeId: tees.white, dateSql: today, fee: 500, name: "วันแข่ง E2E งานเจ้าหน้าที่", slug: "e2e-staff-day" });
    await db.query("update public.events set course_id = $2, division_tees = jsonb_build_object('หญิง', $3::text) where id = $1", [dayId, tees.courseId, tees.red]);
    for (const key of ["krit", "nan", "queue"] as const) entries[key] = await seedEntry(db, dayId, people[key]);
    for (const key of ["krit", "nan"] as const) await seedPayment(db, clubId, entries[key].registrationId, { amount: 500, slip: true, status: "approved" });
    await db.query("update public.event_registrations set status = 'paid' where id = any($1::uuid[])", [[entries.krit.registrationId, entries.nan.registrationId]]);
    await seedGroup(db, clubId, dayId, { no: 1, registrations: [entries.krit.registrationId, entries.nan.registrationId] });
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

const one = <T extends pg.QueryResultRow>(sql: string, values: unknown[] = []) => withDb(async (db) => (await db.query<T>(sql, values)).rows[0]);
const registration = (key: Key, columns: string) => one(`select ${columns} from public.event_registrations where id = $1`, [entries[key].registrationId]);

/** Waits until the page answers: what is typed or pressed before that is lost. */
const open = (page: Page, address: string) => page.goto(address, { waitUntil: "networkidle" });

async function signIn(page: Page, address: string, who = admin) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await open(page, address);
}

const press = (scope: Locator | Page, name: string) => scope.getByRole("button", { exact: true, name }).click();
/** What the page answers to the press before. */
const says = (page: Page, text: string) => expect(page.locator('[role="status"], [role="alert"]').filter({ hasText: text }).first()).toBeVisible();

/** Reads what the app's own dialog says and answers it. */
async function confirm(page: Page, label: string, message = "") {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(message);
  await press(dialog, label);
}

/** Opens an entry of the review desk; the desk may have opened it already. */
async function openEntry(page: Page, key: Key) {
  const row = page.locator(`[data-entry="${entries[key].registrationId}"]`);
  const toggle = row.locator("[aria-expanded]").first();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  return row;
}

/** Opens somebody at the check-in desk. */
async function openPerson(page: Page, key: Key) {
  const row = page.locator(`[data-person="${entries[key].registrationId}"]`);
  const toggle = row.locator("[aria-expanded]").first();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  return row;
}

/** "สถานะของกิจกรรม" at the end of the page; it stays open after a press in it. */
async function unfoldStatus(page: Page) {
  const details = page.locator("details").filter({ hasText: "สถานะของกิจกรรม" });
  if (!(await details.evaluate((element: HTMLDetailsElement) => element.open))) await details.locator("summary").click();
}

/** Whoever has the link and no account, on a phone. */
async function visit(browser: Browser, address: string, check: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { height: 812, width: 375 } });
  const page = await context.newPage();
  await open(page, address);
  await check(page);
  await context.close();
}

test("the person first and the money later, each with its own press", async ({ page }) => {
  await signIn(page, `/admin/events/${deskId}/entries`);
  const ora = await openEntry(page, "ora");
  await press(ora, "อนุมัติเฉพาะสิทธิ์");
  // The association's list is empty here, so nothing differs and nothing is asked.
  await says(page, "อนุมัติสิทธิ์แล้ว");
  expect(await registration("ora", "status")).toEqual({ status: "payment_review" });
  await page.getByRole("group", { name: "มุมมองรายชื่อ" }).getByRole("button", { name: /^เหลือตรวจสลิป/ }).click();
  await press(await openEntry(page, "ora"), "อนุมัติยอดเงิน");
  await says(page, "อนุมัติยอดเงินแล้ว");
  expect(await registration("ora", "status")).toEqual({ status: "paid" });
});

test("an entry is joined to its member: the one with the same code is offered, another is searched", async ({ page }) => {
  await signIn(page, `/admin/events/${deskId}/entries?entry=${entries.ora.registrationId}`);
  const ora = await openEntry(page, "ora");
  await expect(ora).toContainText("รหัสพนักงานเดียวกัน");
  await press(ora, "เชื่อมกับคนนี้");
  await confirm(page, "เชื่อมกับคนนี้", "ประวัติของ อรทัย ชื่อใหม่ เชื่อมแล้วแยกออกเองไม่ได้");
  await says(page, "เชื่อมกับสมาชิกแล้ว");
  expect(await registration("ora", "member_id")).toEqual({ member_id: members.ora });
  // Her payment moved with it, so it is in her history too.
  expect(await one("select member_id from public.payment_records where event_registration_id = $1", [entries.ora.registrationId])).toEqual({ member_id: members.ora });

  await open(page, `/admin/events/${deskId}/entries?entry=${entries.som.registrationId}`);
  const search = async (row: Locator, typed: string) => {
    await press(row, "เชื่อมกับสมาชิก");
    await row.getByLabel("ค้นหาสมาชิกคนอื่น").fill(typed);
    await press(row, "ค้นหา");
  };
  const som = await openEntry(page, "som");
  await search(som, "ไม่มีชื่อนี้");
  await expect(som).toContainText("ไม่พบสมาชิก");
  await som.getByLabel("ค้นหาสมาชิกคนอื่น").fill("E2E-S-SOM");
  await press(som, "ค้นหา");
  await expect(som).toContainText("สมหมาย ชื่อถูก");
  await press(som, "เชื่อมกับคนนี้");
  await confirm(page, "เชื่อมกับคนนี้", "ประวัติของ สมหมาย ชื่อถูก");
  await says(page, "เชื่อมกับสมาชิกแล้ว");
  expect(await registration("som", "member_id")).toEqual({ member_id: members.som });

  // One place per person: a member who already has theirs cannot take a second entry.
  await open(page, `/admin/events/${deskId}/entries?entry=${entries.double.registrationId}`);
  const second = await openEntry(page, "double");
  await search(second, "E2E-S-ORA");
  await press(second, "เชื่อมกับคนนี้");
  await confirm(page, "เชื่อมกับคนนี้");
  await says(page, "เชื่อมไม่ได้");
  expect(await registration("double", "member_id")).toEqual({ member_id: null });
});

test("somebody does not turn up: the place goes to who waits at the course, and comes back when they do", async ({ browser, page }) => {
  await signIn(page, `/admin/events/${dayId}`);
  const desk = page.locator("#participants");
  const row = (key: Key) => page.locator(`[data-person="${entries[key].registrationId}"]`);
  await press(await openPerson(page, "krit"), "ไม่มา");
  await confirm(page, "บันทึกว่าไม่มา", "คิวสำรองไม่เลื่อนเอง");
  await says(page, "กฤต มาสาย: บันทึกว่าไม่มาแล้ว");
  expect(await registration("krit", "status, pairing_group_id")).toEqual({ pairing_group_id: null, status: "no_show" });
  await visit(browser, `/apply/entry/${entries.krit.token}`, (phone) => expect(phone.getByRole("heading", { name: "ไม่ได้เข้าแข่งขัน" })).toBeVisible());

  // On the day nobody is moved up by itself: whoever is first in the queue may be at home.
  expect(await registration("queue", "status")).toEqual({ status: "waitlist" });
  await desk.getByLabel("ค้นหาผู้สมัคร").fill("คิม");
  await press(row("queue"), "ให้ที่นั่ง");
  await confirm(page, "ให้ที่นั่ง", "คิม รอคิว ได้ที่นั่งทันที");
  await says(page, "คิม รอคิว: ได้ที่นั่งแล้ว");
  expect(await registration("queue", "status, promoted_at is not null as promoted")).toEqual({ promoted: true, status: "pending_payment" });
  await visit(browser, `/apply/entry/${entries.queue.token}`, (phone) => expect(phone.locator("[data-entry-now]")).toHaveAttribute("data-entry-now", "pay"));

  // Held up in traffic. The money was accepted before, so nothing is owed.
  await desk.getByLabel("ค้นหาผู้สมัคร").fill("กฤต");
  await press(row("krit"), "คืนสถานะ");
  await says(page, "กฤต มาสาย: คืนสถานะแล้ว");
  expect(await registration("krit", "status")).toEqual({ status: "paid" });
});

test("another division at the desk takes the tee of that division along", async ({ page }) => {
  await signIn(page, `/admin/events/${dayId}`);
  const nan = await openPerson(page, "nan");
  await nan.getByLabel("ประเภท").selectOption("หญิง");
  await says(page, "นันท์ มาตรงเวลา: ย้ายไปประเภท “หญิง” แล้ว");
  expect(await registration("nan", "division, course_tee_id")).toEqual({ course_tee_id: tees.red, division: "หญิง" });
  await expect(page.locator("#tees")).toContainText("ใช้ทีอื่น 1 คน");
  await nan.getByLabel("ประเภท").selectOption("ชาย");
  await says(page, "นันท์ มาตรงเวลา: ย้ายไปประเภท “ชาย” แล้ว");
  expect(await registration("nan", "division, course_tee_id")).toEqual({ course_tee_id: null, division: "ชาย" });
});

test("tees: the ladies by their title, one player by hand, and everybody back", async ({ page }) => {
  await withDb((db) => db.query("update public.event_entries set title_prefix = 'นาง' where registration_id = $1", [entries.nan.registrationId]));
  await signIn(page, `/admin/events/${dayId}`);
  const section = page.locator("#tees");
  await section.getByRole("button", { name: /^ตั้งให้ 1 คน/ }).click();
  await confirm(page, "ตั้งที", "คำนำหน้าเป็นผู้หญิง 1 คน");
  await says(page, "ตั้งทีให้ผู้หญิงตามคำนำหน้าแล้ว");
  expect(await registration("nan", "course_tee_id")).toEqual({ course_tee_id: tees.red });

  await section.getByLabel("ทีของ กฤต มาสาย").selectOption({ label: "ทีแดง" });
  await press(section, "บันทึกที");
  await says(page, "บันทึกทีของผู้เล่นแล้ว");
  expect(await registration("krit", "course_tee_id")).toEqual({ course_tee_id: tees.red });

  await press(section, "ทุกคนใช้ทีหลัก");
  await confirm(page, "ทุกคนใช้ทีหลัก", "ให้ 2 คนที่ใช้ทีอื่นกลับมาใช้ทีหลัก (ทีขาว)");
  await says(page, "ทุกคนกลับมาใช้ทีหลักแล้ว");
  expect(await one("select count(*)::int as n from public.event_registrations where event_id = $1 and course_tee_id is not null", [dayId])).toEqual({ n: 0 });
});

test("a card typed at the table counts at once, and a correction replaces it", async ({ page }) => {
  const competitionId = await withDb((db) => seedCompetition(db, clubId, dayId, { courseTeeId: tees.white, teeName: "ทีขาว" }));
  const confirmed = () =>
    one(
      `select (select sum(s)::int from unnest(e.strokes) s) as total
       from public.verified_scores v join public.score_entries e on e.id = v.score_entry_id where v.competition_id = $1 and v.event_registration_id = $2`,
      [competitionId, entries.nan.registrationId],
    );
  await signIn(page, `/admin/events/${dayId}/scoring`);
  const row = page.locator(`#card-${entries.nan.registrationId}`);
  // The groups keep their own score here, so the cards nobody waits for are folded.
  const unfold = (block: "confirmed" | "open") => page.locator(`[data-card-block="${block}"] summary`).click();
  const type = async (strokes: number[]) => {
    for (const [i, value] of strokes.entries()) await row.getByRole("textbox", { exact: true, name: `นันท์ มาตรงเวลา หลุม ${i + 1}` }).fill(String(value));
    await row.getByRole("checkbox", { name: "ยืนยันทันที" }).check();
    await press(row, "บันทึก");
  };
  await unfold("open");
  await type(COURSE.par.map((par) => par + 1)); // 90
  await says(page, "ยืนยันสกอร์แล้ว");
  await unfold("confirmed");
  await expect(row).toContainText("90");
  expect(await confirmed()).toEqual({ total: 90 });

  await type(COURSE.par.map((par, i) => (i === 0 ? par : par + 1))); // the first hole was a par
  // The card stays in its list, so the page is drawn anew after the save: the list is folded again.
  await expect(row).toHaveCount(0);
  await says(page, "ยืนยันสกอร์แล้ว");
  await unfold("confirmed");
  await expect(row).toContainText("89");
  await expect(row).toContainText("2 การ์ด");
  expect(await confirmed()).toEqual({ total: 89 });
});

test("an event for one department: the others are not offered it, who belongs there signs up with one press", async ({ browser, page }) => {
  const name = "ออกรอบเฉพาะกอง E2E";
  const [inside, outside] = [await createLogin("inside"), await createLogin("outside")];
  const eventId = await withDb(async (db) => {
    await seedMember(db, clubId, { code: "E2E-S-IN", email: inside.email, first: "ในกอง", last: "ทดสอบ", userId: inside.id });
    await seedMember(db, clubId, { code: "E2E-S-OUT", email: outside.email, first: "นอกกอง", last: "ทดสอบ", userId: outside.id });
    await db.query("update public.members set department = case employee_code when 'E2E-S-IN' then 'กองทดสอบ E2E' else 'กองอื่น E2E' end where club_id = $1 and employee_code in ('E2E-S-IN', 'E2E-S-OUT')", [clubId]);
    await db.query("insert into public.employee_directory (club_id, employee_code, full_name, first_name, last_name, department) values ($1, 'E2E-S-IN', 'ในกอง ทดสอบ', 'ในกอง', 'ทดสอบ', 'กองทดสอบ E2E')", [clubId]);
    return seedEvent(db, clubId, { divisions: [], entryMode: "member", name, slug: null });
  });
  await signIn(page, `/admin/events?edit=${eventId}`);
  await page.locator("summary").filter({ hasText: "ผู้มีสิทธิ์สมัคร" }).click();
  const department = page.getByRole("combobox", { exact: true, name: "กอง" });
  await department.click();
  // The names come from the association's directory, so nobody has to guess the spelling.
  await expect(page.locator("#names-department option")).toHaveAttribute("value", "กองทดสอบ E2E");
  await department.fill("กองทดสอบ E2E");
  await press(page, "บันทึก");
  await says(page, "บันทึกการตั้งค่าแล้ว");

  const asMember = async (who: { email: string; password: string }, check: (page: Page) => Promise<void>) => {
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { height: 812, width: 375 } });
    const phone = await context.newPage();
    await signIn(phone, "/member", who);
    await check(phone);
    await context.close();
  };
  await asMember(outside, (phone) => expect(phone.getByText(name)).toHaveCount(0));
  await asMember(inside, async (phone) => {
    await expect(phone.getByText(name).first()).toBeVisible();
    await phone.getByRole("button", { name: /^สมัคร/ }).first().click();
    await confirm(phone, "สมัคร", name);
    await expect.poll(async () => (await one("select count(*)::int as n from public.event_registrations where event_id = $1 and status = 'registered'", [eventId])).n).toBe(1);
  });
});

test("called off: everybody reads it, the money goes back, and the event can be put away and brought back", async ({ browser, page }) => {
  await signIn(page, `/admin/events/${deskId}`);
  await unfoldStatus(page);
  await press(page, "ยกเลิกกิจกรรม");
  await confirm(page, "ยกเลิกกิจกรรม", "ต้องคืนเงินให้ 1 คนที่ส่งสลิปแล้ว");
  await says(page, "เปลี่ยนสถานะกิจกรรมแล้ว");
  await expect(page.locator("[data-next-step]")).toContainText("ยกเลิกแล้ว ต้องคืนเงิน 1 คน");
  await page.locator("[data-next-step]").getByRole("link", { name: "ไปหน้าการเงิน" }).click();
  await expect(page.locator(`#registration-${entries.ora.registrationId}`)).toContainText("กิจกรรมถูกยกเลิก");

  await visit(browser, `/apply/entry/${entries.ora.token}`, async (phone) => {
    await expect(phone.getByRole("heading", { name: "กิจกรรมนี้ยกเลิกแล้ว" })).toBeVisible();
    await expect(phone.locator("body")).toContainText("คืนเงิน");
  });
  await visit(browser, "/apply/e2e-staff-desk", (phone) => expect(phone.getByRole("button", { name: "ถัดไป" })).toHaveCount(0));

  await open(page, `/admin/events/${deskId}`);
  await unfoldStatus(page);
  await press(page, "เก็บถาวร");
  await confirm(page, "เก็บถาวร", "ข้อมูลยังอยู่ครบ นำกลับมาได้");
  await expect(page).toHaveURL(/\/admin\/events(\?|$)/);
  await says(page, "เก็บถาวรแล้ว");
  await expect(page.getByRole("link", { exact: true, name: "คัดตัว E2E งานเจ้าหน้าที่" })).toHaveCount(0);

  await open(page, `/admin/events/${deskId}`);
  await unfoldStatus(page);
  await press(page, "นำกลับมาเป็นฉบับร่าง");
  await says(page, "นำกิจกรรมกลับมาแล้ว");
  expect(await one("select status, archived_at from public.events where id = $1", [deskId])).toEqual({ archived_at: null, status: "draft" });
});

test("finished, and not finished after all", async ({ page }) => {
  await withDb((db) => db.query("update public.events set status = 'closed' where id = $1", [dayId]));
  await signIn(page, `/admin/events/${dayId}`);
  await unfoldStatus(page);
  await press(page, "ทำเครื่องหมายว่าเสร็จสิ้น");
  await says(page, "เปลี่ยนสถานะกิจกรรมแล้ว");
  expect(await one("select status from public.events where id = $1", [dayId])).toEqual({ status: "completed" });
  await unfoldStatus(page);
  await press(page, "ยังไม่เสร็จ กลับไปเป็นปิดรับสมัคร");
  await expect.poll(async () => (await one("select status from public.events where id = $1", [dayId])).status).toBe("closed");
});
