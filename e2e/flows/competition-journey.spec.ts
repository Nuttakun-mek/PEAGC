import { type Browser, type BrowserContext, expect, type Page } from "@playwright/test";
import sharp from "sharp";

import { test } from "../support/browser";
import { COURSE, enableEventModules, type EntrySeed, seedCourse, seedEntry, seedMember, seedPayment, today } from "../support/events";
import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";
import { pickDate, pickTime } from "../support/pickers";

/**
 * One selection day from the first press to the last, through the pages people use: staff create the
 * competition and open its link; entrants without an account read the announcement, pay and attach
 * the slip; staff approve person and money in one press, draw the groups and publish them; one of
 * the entrants joins the club and finds everything on the member page; on the day the groups type
 * every hole on a phone and sign; the standings, the team and everybody's own round come out of the
 * cards. The other event-*.spec.ts look at each page closely; this one looks at the way between
 * them. Local database only.
 */

const NAME = "คัดตัวนักกีฬา E2E";
const SLUG = "e2e-journey";
const holes = Array.from({ length: 18 }, (_, index) => index + 1);

/** Invented people, all entered without an account. `over` = strokes above par on that hole. */
const people = {
  somsak: { associationCode: "81001", code: "E2E-J-SOMSAK", division: "ชาย", first: "สมศักดิ์", last: "ลมโชย", over: { 2: 1, 5: 1, 9: 1, 12: 1 }, phone: "0890002001" }, // 76, joins the club later
  thawat: { associationCode: "81002", code: "E2E-J-THAWAT", division: "ชาย", first: "ธวัช", last: "ทางไกล", over: { 1: 1, 3: 1, 4: -1, 7: 1, 10: 1, 15: 2, 18: 1 }, phone: "0890002002" }, // 78
  aree: { associationCode: "81003", code: "E2E-J-AREE", division: "หญิง", first: "อารี", last: "ลานหญ้า", over: { 1: 1, 4: 1, 6: 1, 9: 1, 13: 1, 17: 1 }, phone: "0890002003" }, // 78
  napa: { associationCode: "81004", code: "E2E-J-NAPA", division: "หญิง", first: "นภา", last: "ชายป่า", over: { 2: 2, 5: 1, 8: 1, 11: 1, 14: 1, 16: 1, 18: 2 }, phone: "0890002004" }, // 81
} satisfies Record<string, EntrySeed & { over: Record<number, number>; phone: string }>;

type Key = keyof typeof people;
const keys = Object.keys(people) as Key[];
const men: Key[] = ["somsak", "thawat"];
const women: Key[] = ["aree", "napa"];
const fullName = (key: Key) => `${people[key].first} ${people[key].last}`;
/** What the public sees: "สมศักดิ์ ล." */
const shortName = (key: Key) => `${people[key].first} ${people[key].last.replace(/^[เแโใไ]/, "")[0]}.`;
const overOn = (key: Key, hole: number) => (people[key].over as Record<number, number>)[hole] ?? 0;
const scoreOf = (key: Key) => COURSE.par.reduce((sum, par, index) => sum + par + overOn(key, index + 1), 0);

let admin: { email: string; password: string };
let member: { email: string; id: string; password: string };
let clubId = "";
let tees: { red: string; white: string };
let eventId = "";
const entries = {} as Record<Key, { registrationId: string; token: string }>;

test.describe.configure({ mode: "serial" });
test.use({ viewport: { height: 900, width: 1280 } });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    member = await createLogin("journey-member");
    await enableEventModules(db, clubId);
    tees = await seedCourse(db, clubId);
    await db.query("insert into public.club_payment_settings (club_id, account_name, bank_name, bank_account_no) values ($1, 'ชมรมทดสอบ E2E', 'ธนาคารกรุงไทย', '1112223334')", [clubId]);
    for (const key of keys) {
      const { associationCode, code, first, last } = people[key];
      await db.query("insert into public.employee_directory (club_id, employee_code, full_name, first_name, last_name, association_member_code) values ($1, $2, $3, $4, $5, $6)", [clubId, code, fullName(key), first, last, associationCode]);
    }
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

const rows = <T extends Record<string, unknown>>(sql: string, values: unknown[] = []) => withDb(async (db) => (await db.query<T>(sql, values)).rows);

/** Waits until the page answers: what is typed or pressed before that is lost. */
const open = (page: Page, address: string) => page.goto(address, { waitUntil: "networkidle" });
const press = (page: Page, name: string | RegExp) => page.getByRole("button", { exact: true, name }).click();
const says = (page: Page, text: string) => expect(page.locator('[role="status"], [role="alert"]').filter({ hasText: text }).first()).toBeVisible();
const field = (page: Page, name: string) => page.locator(`#entry-field-${name}-input`);

async function signIn(page: Page, who: { email: string; password: string }, address: string) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await press(page, "เข้าสู่ระบบ");
  await expect(page).toHaveURL(/\/(admin|member)/);
  await open(page, address);
}

/** Somebody with a phone and no account. */
async function onPhone(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { height: 812, width: 375 } });
  return { context, page: await context.newPage() };
}

/** A picture of the step for whoever looks through the whole way (E2E_SHOTS). */
async function shot(page: Page, name: string, fullPage = true) {
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage, path: `${process.env.E2E_SHOTS}/journey-${name}.png` });
}

test("staff create the competition and open its link", async ({ page }) => {
  const [{ date }] = await rows<{ date: string }>(`select to_char(${today} + 5, 'YYYY-MM-DD') as date`);
  await signIn(page, admin, "/admin/events?edit=new");
  const input = (name: string) => page.locator(`form [name="${name}"]`);
  await input("name").fill(NAME);
  await input("eventType").selectOption("tournament");
  await pickDate(page, "วันที่", date);
  await page.getByRole("radio", { name: /ทุกคนที่มีลิงก์/ }).check();
  await input("entrySlug").fill(SLUG);
  await input("entryTerms").fill("# ก่อนวันแข่ง\n1. ถึงสนามก่อนเวลาออกตัว 45 นาที\n2. ใช้กติกา R&A และกติกาสนาม\n3. ค่าสมัครไม่คืนเมื่อถอนตัวหลังปิดรับสมัคร");
  await input("memberPrice").fill("500");
  await input("capacity").fill("24");
  await input("courseTeeId").selectOption(tees.white);
  await shot(page, "01-set-up");
  await press(page, "สร้างกิจกรรม");
  await expect(page).toHaveURL(/\/admin\/events\/[0-9a-f-]{36}/);
  eventId = new URL(page.url()).pathname.split("/")[3];

  await page.locator("[data-next-step]").getByRole("button", { exact: true, name: "เปิดรับสมัคร" }).click();
  await says(page, "เปิดรับสมัครแล้ว ส่งลิงก์ให้ผู้สมัครได้เลย");
  await expect(page.locator("[data-signup-address]")).toHaveText(new RegExp(`/apply/${SLUG}$`));
  await shot(page, "02-open");
});

test("two people sign up on their phones: details, announcement, slip, one press to send", async ({ browser }) => {
  for (const [index, key] of (["somsak", "aree"] as const).entries()) {
    const { context, page } = await onPhone(browser);
    const person = people[key];
    await open(page, `/apply/${SLUG}`);
    await field(page, "employee_code").fill(person.code);
    await field(page, "first_name").fill(person.first);
    await field(page, "last_name").fill(person.last);
    await field(page, "phone").fill(person.phone);
    await field(page, "association_code").fill(person.associationCode);
    await page.getByRole("radio", { name: person.division }).check();
    if (!index) await shot(page, "03-person");
    await press(page, "ถัดไป");

    await page.getByText("จบประกาศ", { exact: true }).scrollIntoViewIfNeeded();
    await page.getByRole("checkbox", { name: /รับทราบ/ }).check();
    if (!index) await shot(page, "04-announcement");
    await press(page, "ถัดไป");

    // Every entry has its own transfer, so every slip is another picture.
    const buffer = await sharp({ create: { background: index ? "#8a5a2b" : "#2b5a8a", channels: 3, height: 320, width: 240 } }).png().toBuffer();
    await page.locator('input[type="file"][name="slip"]').setInputFiles({ buffer, mimeType: "image/png", name: "slip.png" });
    await expect(page.getByAltText("ตัวอย่างไฟล์ที่เลือก")).toBeVisible();
    await pickTime(page, "เวลาที่โอน", "00:00");
    if (!index) await shot(page, "05-pay");
    await press(page, "ถัดไป");
    if (!index) await shot(page, "06-confirm");
    await press(page, "ส่งใบสมัคร");
    await expect(page).toHaveURL(/\/apply\/entry\/[0-9a-f-]{36}/);
    await expect(page.locator('[data-entry-now="review"]')).toBeVisible();
    await expect(page.locator("[data-entry-ref]")).toHaveText(/^[2-9A-Z]{6}$/);
    if (!index) await shot(page, "07-sent");
    await context.close();
  }

  // The other two came the same way.
  await withDb(async (db) => {
    for (const key of ["thawat", "napa"] as const) {
      const { registrationId } = await seedEntry(db, eventId, people[key]);
      await seedPayment(db, clubId, registrationId, { amount: 500, payer: fullName(key), slip: true });
    }
    const found = await db.query<{ code: string; id: string; token: string }>("select employee_code as code, registration_id as id, access_token as token from public.event_entries where event_id = $1", [eventId]);
    for (const { code, id, token } of found.rows) entries[keys.find((key) => people[key].code === code)!] = { registrationId: id, token };
  });
  expect(Object.keys(entries)).toHaveLength(4);
});

test("staff approve person and money in one press each, and the entrant sees it", async ({ browser, page }) => {
  await signIn(page, admin, `/admin/events/${eventId}/entries`);
  await expect(page.locator("[data-entry]")).toHaveCount(4);
  for (const key of keys) {
    const row = page.locator(`[data-entry="${entries[key].registrationId}"]`);
    const toggle = row.locator("[aria-expanded]").first();
    // After each one the next opens by itself, so a press here can also close it again.
    await expect(async () => {
      if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true", { timeout: 1000 });
    }).toPass();
    await expect(row).toContainText("เป็นสมาชิกสมาคม");
    if (key === "somsak") {
      await expect(row.getByRole("img").first()).toBeVisible(); // the slip they sent
      await shot(page, "08-check");
    }
    await row.getByRole("button", { exact: true, name: "อนุมัติสิทธิ์และยอดเงิน" }).click();
    await expect.poll(async () => (await rows("select status from public.event_registrations where id = $1", [entries[key].registrationId]))[0].status).toBe("paid");
  }
  await expect(page.locator("#entries")).toContainText("ตรวจครบแล้ว ไม่มีใบสมัครรอตรวจ");

  const entrant = await onPhone(browser);
  await open(entrant.page, `/apply/entry/${entries.aree.token}`);
  await expect(entrant.page.locator('[data-entry-now="draw"]')).toBeVisible();
  await entrant.context.close();
});

test("the sign-up closes, the groups are drawn, moved by hand and published", async ({ browser, page }) => {
  await signIn(page, admin, `/admin/events/${eventId}`);
  await press(page, "ปิดรับสมัคร");
  await says(page, "ปิดรับสมัครแล้ว เปิดใหม่ได้ทุกเมื่อ");
  const late = await onPhone(browser);
  await late.page.goto(`/apply/${SLUG}`);
  await expect(late.page.getByRole("heading", { name: "ปิดรับสมัครแล้ว" })).toBeVisible();

  await open(page, `/admin/events/${eventId}/pairing`);
  await page.locator("#draw").getByRole("button", { name: "จัด 4 คน ลง 2 ก๊วน" }).click();
  await says(page, "จัดก๊วนแล้ว ตรวจผังด้านล่างและลากปรับได้");
  const group = (no: number) => page.locator(`[data-group-no="${no}"]`);
  const chip = (key: Key) => page.locator(`[data-player="${entries[key].registrationId}"]`);
  for (const key of men) await expect(group(1).locator(`[data-player="${entries[key].registrationId}"]`)).toBeVisible();
  for (const key of women) await expect(group(2).locator(`[data-player="${entries[key].registrationId}"]`)).toBeVisible();

  // Out by hand and back again: each move is saved by itself.
  await chip("napa").click();
  await page.locator('[data-place=""]').getByRole("button", { name: "เอาออกจากก๊วน ไว้ที่นี่" }).click();
  await expect(page.locator("[data-board-bar]")).toContainText("ออกจากก๊วน · บันทึกแล้ว");
  await page.locator("[data-board-bar]").getByRole("button", { name: "เลิกทำ" }).click();
  await expect(page.locator("[data-board-bar]")).toContainText("เลิกทำแล้ว · บันทึกแล้ว");
  await shot(page, "09-groups");

  await page.locator("#publish").getByRole("button", { exact: true, name: "ประกาศก๊วน" }).click();
  await page.getByRole("dialog").getByRole("button", { exact: true, name: "ประกาศก๊วน" }).click();
  await says(page, "ประกาศก๊วนแล้ว");

  await open(late.page, `/apply/entry/${entries.somsak.token}`);
  await expect(late.page.locator('[data-entry-now="ready"]')).toContainText("ก๊วนและเวลาออกตัวออกแล้ว");
  await expect(late.page.locator("#group")).toContainText(shortName("thawat"));
  await shot(late.page, "10-own-group");
  await late.page.goto(`/events/${eventId}/start-list`);
  await expect(late.page.locator("[data-start-group]")).toHaveCount(2);
  await late.context.close();
});

test("an entrant who joins the club finds the competition on the member page", async ({ browser }) => {
  // Approved as a member with the same employee code and name (member-approval.spec.ts goes through the form).
  await withDb((db) => seedMember(db, clubId, { code: people.somsak.code, email: member.email, first: people.somsak.first, last: people.somsak.last, phone: people.somsak.phone, userId: member.id }));
  const context = await browser.newContext({ viewport: { height: 812, width: 375 } });
  const page = await context.newPage();
  await signIn(page, member, "/member");
  const own = `/member/events/${entries.somsak.registrationId}`;
  await expect(page.locator(`a[href^="${own}"]`).first()).toBeVisible();
  await shot(page, "11-member-home");
  await open(page, own);
  await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
  await expect(page.locator("[data-entry-state]")).toContainText("จัดก๊วนแล้ว ก๊วน 1");
  await expect(page.getByText(shortName("thawat"))).toBeVisible();
  await expect(page.locator('[data-course-tee="ทีขาว"]')).toBeAttached();
  await shot(page, "12-member-event");
  await context.close();
});

/** Types the round of a group, hole after hole, the way it is done on the course. */
async function playRound(page: Page, group: Key[], atTheTurn?: () => Promise<void>) {
  for (const hole of holes) {
    await expect(page.locator("#hole-title")).toHaveText(`หลุม ${hole}`);
    for (const key of group) {
      const player = page.locator(`[data-live-player="${entries[key].registrationId}"]`);
      const over = overOn(key, hole);
      const more = player.getByRole("button", { name: /^เพิ่ม สกอร์/ });
      // The first tap on + gives par, the first on − one under.
      if (over < 0) await player.getByRole("button", { name: /^ลด สกอร์/ }).click();
      else for (let tap = 0; tap <= over; tap += 1) await more.click();
      await expect(player.locator("[data-live-strokes]")).toHaveText(String(COURSE.par[hole - 1] + over));
    }
    if (hole === 9 && atTheTurn) {
      await expect(page.locator('[data-live-save="saved"]')).toBeVisible();
      await atTheTurn();
    }
    if (hole < 18) await page.getByRole("button", { exact: true, name: `หลุม ${hole + 1}` }).last().click();
  }
  await expect(page.locator('[data-live-save="saved"]')).toBeVisible();
  await page.getByRole("button", { name: `ส่งการ์ด ${group.length} ใบ` }).click();
  await expect(page.locator("[data-score-signing]")).toBeVisible();
  for (const [index, key] of group.entries()) {
    const signing = page.locator("[data-score-signing]");
    if (index < group.length - 1) await signing.getByRole("radio", { name: shortNameOrFull(key) }).check();
    await signing.getByLabel(/^เลขท้ายเบอร์โทร 4 ตัว/).fill(people[key].phone.slice(-4));
    if (!index) await shot(page, `15-sign-${key}`);
    await signing.getByRole("button", { exact: true, name: "เซ็นชื่อ" }).click();
  }
  await expect(page.locator("[data-score-done]")).toBeVisible();
}

/** The group's own page may say the name in full or short; both start with the first name. */
const shortNameOrFull = (key: Key) => new RegExp(`^${people[key].first} `);

test("on the day each group types every hole on one phone and signs, and the board follows", async ({ browser, page }) => {
  test.setTimeout(300_000);
  await rows(`update public.events set event_date = ${today} where id = $1`, [eventId]);
  await signIn(page, admin, `/admin/events/${eventId}/scoring`);
  await press(page, "บันทึกกติกา");
  await says(page, "ตั้งกติกาแล้ว พร้อมรับสกอร์ในวันแข่ง");
  // One person keeps score for group 1; group 2 names nobody, so anyone there may.
  await page.locator("#live").getByRole("radio", { name: /ก๊วนละ 1 คน/ }).check();
  await press(page, "บันทึกการตั้งค่า");
  await says(page, "บันทึกการตั้งค่ากรอกสกอร์ก๊วนแล้ว");
  await page.getByLabel("ผู้จดสกอร์ ก๊วน 1").selectOption({ label: fullName("thawat") });
  await expect(page.locator('[data-score-group="1"]').getByText("บันทึกแล้ว")).toBeVisible();
  await press(page, /^สร้าง QR ทุกก๊วน/);
  await says(page, "สร้าง QR ครบทุกก๊วนแล้ว");
  await shot(page, "13-scoring-staff");
  const links = await rows<{ no: number; token: string }>("select g.group_no as no, l.token from public.event_score_links l join public.event_pairing_groups g on g.id = l.pairing_group_id where g.event_id = $1 order by 1", [eventId]);
  expect(links).toHaveLength(2);

  const spectator = await onPhone(browser);
  const boardRow = (key: Key) => spectator.page.locator("[data-live-row]").filter({ hasText: shortName(key) }).first();

  const first = await onPhone(browser);
  await open(first.page, `/score/${links[0].token}`);
  // The phone asks once who is typing; staff named ธวัช.
  await first.page.locator("[data-score-who]").getByLabel(/^เลขท้ายเบอร์โทร 4 ตัว/).fill("0000");
  await press(first.page, "เริ่มลงสกอร์");
  await expect(first.page.locator("[data-score-who]")).toContainText("เลขไม่ตรงกับเบอร์โทรที่ให้ไว้");
  await first.page.locator("[data-score-who]").getByLabel(/^เลขท้ายเบอร์โทร 4 ตัว/).fill(people.thawat.phone.slice(-4));
  await press(first.page, "เริ่มลงสกอร์");
  await playRound(first.page, men, async () => {
    await shot(first.page, "14-typing", false);
    await open(spectator.page, `/events/${eventId}/leaderboard`);
    // After nine holes: สมศักดิ์ is three over, ธวัช two over.
    await expect(boardRow("somsak")).toContainText("+3");
    await expect(boardRow("thawat")).toContainText("+2");
    await shot(spectator.page, "14-board");
  });
  await first.context.close();

  const second = await onPhone(browser);
  await open(second.page, `/score/${links[1].token}`);
  await playRound(second.page, women);
  await second.context.close();

  // The open board brings the finished rounds by itself; it shows one division at a time.
  await spectator.page.getByRole("navigation", { name: "แยกอันดับ" }).getByRole("link", { name: "หญิง" }).click();
  await expect(boardRow("aree")).toContainText("+6", { timeout: 60_000 });
  await expect(boardRow("napa")).toContainText("+9", { timeout: 60_000 });
  await spectator.context.close();

  const cards = await rows<{ id: string; total: number }>(
    `select v.event_registration_id as id, (select sum(value)::int from unnest(s.strokes) as value) as total
     from public.verified_scores v join public.score_entries s on s.id = v.score_entry_id join public.competitions c on c.id = v.competition_id where c.event_id = $1`,
    [eventId],
  );
  expect(Object.fromEntries(cards.map(({ id, total }) => [keys.find((key) => entries[key].registrationId === id), total]))).toEqual(Object.fromEntries(keys.map((key) => [key, scoreOf(key)])));
});

test("the standings and the team are announced, and everybody reads their own round", async ({ browser, page }) => {
  await signIn(page, admin, `/admin/events/${eventId}/scoring`);
  await page.locator("#leaderboard").getByRole("button", { exact: true, name: "ประกาศผล" }).click();
  await page.getByRole("dialog").getByRole("button", { exact: true, name: "ประกาศผล" }).click();
  await says(page, "ประกาศผลแล้ว");

  await open(page, `/admin/events/${eventId}/results`);
  const selection = page.locator("#selection");
  await selection.getByText("เริ่มคัดเลือก").click();
  for (const division of ["ชาย", "หญิง"]) await selection.getByRole("group", { exact: true, name: division }).getByLabel("ตัวจริง (คน)").fill("1");
  await selection.getByRole("button", { name: "เปิดการคัดเลือก" }).click();
  await says(page, "เปิดการคัดเลือกแล้ว");
  await expect(page.getByLabel(`ผลคัดเลือกของ ${fullName("somsak")}`)).toHaveValue("selected");
  await expect(page.getByLabel(`ผลคัดเลือกของ ${fullName("aree")}`)).toHaveValue("selected");
  await press(page, "บันทึกผลคัดเลือก");
  await says(page, "บันทึกผลคัดเลือกแล้ว");
  await shot(page, "16-selection");
  await press(page, "ประกาศผลคัดเลือก");
  await page.getByRole("dialog").getByRole("button", { exact: true, name: "ประกาศ" }).click();
  await says(page, "ประกาศผลคัดเลือกแล้ว");

  const visitor = await onPhone(browser);
  await open(visitor.page, `/events/${eventId}/results`);
  await expect(visitor.page.locator('[data-selection="ชาย"]')).toContainText(shortName("somsak"));
  await expect(visitor.page.locator('[data-selection="หญิง"]')).toContainText(shortName("aree"));
  await expect(visitor.page.getByRole("table", { name: "อันดับและสกอร์ ชาย" }).getByRole("rowheader")).toHaveText([shortName("somsak"), shortName("thawat")]);
  await shot(visitor.page, "17-results");
  await open(visitor.page, `/apply/entry/${entries.napa.token}`);
  await expect(visitor.page.locator("#result")).toContainText("ครั้งนี้คุณยังไม่ผ่านการคัดเลือก");
  await expect(visitor.page.locator("#result")).toContainText("2 จาก 2 คน");
  await expect(visitor.page.locator("#analysis [data-gain-hole], #analysis [data-round-hole]").first()).toBeAttached();
  await shot(visitor.page, "18-own-result");
  await visitor.context.close();

  const context = await browser.newContext({ viewport: { height: 812, width: 375 } });
  const own = await context.newPage();
  await signIn(own, member, `/member/events/${entries.somsak.registrationId}`);
  await expect(own.locator("[data-entry-state]")).toContainText("ประกาศผลแล้ว");
  await expect(own.locator("#result")).toContainText("ผ่านการคัดเลือก");
  await expect(own.locator("#analysis")).toBeVisible();
  await shot(own, "19-member-result");
  // Joining after the draw was published: the team is what the club has told this member about.
  expect(await rows("select metadata->>'link' as link from public.member_notifications n join public.members m on m.id = n.member_id where m.user_id = $1 and metadata->>'trigger' = 'event.selection_published'", [member.id])).toEqual([
    { link: `/member/events/${entries.somsak.registrationId}` },
  ]);
  await context.close();

  await open(page, `/admin/events/${eventId}/analysis`);
  await expect(page.locator("[data-hole-row]")).toHaveCount(18);
  await shot(page, "20-analysis");
});
