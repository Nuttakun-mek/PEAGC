import QRCode from "qrcode";

import { type Browser, expect, type Locator, type Page } from "@playwright/test";

import { test } from "../support/browser";
import { COURSE, enableEventModules, seedCourse, seedEntry, seedEvent, seedGroup, seedMember, today } from "../support/events";
import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";

/**
 * A group keeps its own score from a printed QR, without signing in: staff set the rules and make
 * the codes with one press each and print them; two phones type for one group, also without a
 * signal; the cards are handed in and signed with phone digits, and staff confirm for somebody
 * without a phone. The public board ranks each division and keeps up by itself. Then a code that is
 * switched off or replaced, the three ways of deciding who types the scores, and the announced
 * result, which closes every code. Local database only.
 */

/** Invented people. They sign with the last four digits of their phone: 0001, 0002 ... */
const people = {
  thana: { division: "ชาย", first: "ธนา", group: 1, last: "แดนสน" },
  mali: { division: "หญิง", first: "มาลี", group: 1, last: "สวนหลวง" },
  wichai: { division: "ชาย", first: "วิชัย", group: 2, last: "ทางไกล" }, // a member of the club, with a login
  arun: { division: "หญิง", first: "อรุณ", group: 2, last: "นาข้าว" },
};
type Key = keyof typeof people;
const keys = Object.keys(people) as Key[];
const name = (key: Key) => `${people[key].first} ${people[key].last}`;
const pin = (key: Key) => `000${keys.indexOf(key) + 1}`;
const phoneOf = (key: Key) => `089000${pin(key)}`;
/** Plays in group 1; staff added him by name only, so there is no phone to sign with. */
const GUEST = "สมพร มาแทน";

let admin: { email: string; password: string };
let member: { email: string; password: string };
let eventId = "";
const ids = {} as Record<Key | "guest", string>;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    const login = await createLogin("scorer");
    member = login;
    await enableEventModules(db, clubId);
    const { red, white } = await seedCourse(db, clubId);
    eventId = await seedEvent(db, clubId, { courseTeeId: white, dateSql: today, slug: "e2e-scoring" });
    await db.query("update public.events set division_tees = jsonb_build_object('หญิง', $2::text) where id = $1", [eventId, red]);
    // Same code and name as the entry below, so that entry belongs to the member from the start.
    await seedMember(db, clubId, { code: "E2E-S-WICHAI", email: login.email, first: people.wichai.first, last: people.wichai.last, phone: phoneOf("wichai"), userId: login.id });
    for (const key of keys) {
      const { division, first, last } = people[key];
      ids[key] = (await seedEntry(db, eventId, { code: `E2E-S-${key.toUpperCase()}`, division, first, last, phone: phoneOf(key) })).registrationId;
    }
    ids.guest = (
      await db.query<{ id: string }>("insert into public.event_registrations (club_id, event_id, guest_name, status, division) values ($1, $2, $3, 'registered', 'ชาย') returning id", [
        clubId,
        eventId,
        GUEST,
      ])
    ).rows[0].id;
    await seedGroup(db, clubId, eventId, { no: 1, registrations: [ids.thana, ids.mali, ids.guest], startHole: 10, teeTime: "07:00" });
    await seedGroup(db, clubId, eventId, { no: 2, registrations: [ids.wichai, ids.arun], startHole: 1, teeTime: "07:08" });
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

/** Loaded far enough to answer to taps. */
const READY = { waitUntil: "networkidle" } as const;

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL(/\/(admin|member)/);
}

async function openScoring(page: Page) {
  await signIn(page, admin);
  await page.goto(`/admin/events/${eventId}/scoring`, READY);
}

/** Somebody's phone; nobody is signed in on it. */
async function phone(browser: Browser) {
  const context = await browser.newContext({ viewport: { height: 812, width: 375 } });
  return { context, page: await context.newPage() };
}

/** Nothing sticks out on the narrowest phone; with E2E_SHOTS also a picture for each of `widths`. */
async function lookAt(page: Page, shot: string, widths = [375]) {
  const before = page.viewportSize()!;
  await page.setViewportSize({ height: 740, width: 360 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${shot}: sideways scrolling at 360 px`).toBeLessThanOrEqual(0);
  for (const width of process.env.E2E_SHOTS ? widths : []) {
    await page.setViewportSize({ height: width < 600 ? 812 : 900, width });
    await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/${shot}-${width}.png` });
  }
  await page.setViewportSize(before);
}

/** The address behind a group's code, "/score/...". */
const scorePath = (no: number) =>
  withDb(async (db) => {
    const { rows } = await db.query<{ token: string }>(
      "select l.token from public.event_score_links l join public.event_pairing_groups g on g.id = l.pairing_group_id where g.event_id = $1 and g.group_no = $2",
      [eventId, no],
    );
    return `/score/${rows[0].token}`;
  });

/** Strokes on the 18 holes as the server has them. */
const saved = (key: Key) =>
  withDb(async (db) => (await db.query<{ strokes: (number | null)[] }>("select strokes from public.live_score_cards where event_registration_id = $1", [ids[key]])).rows[0]?.strokes);

/** Saves holes 1, 2, 3 ... through the group's link, the way a phone does. */
async function play(no: number, cards: Partial<Record<Key | "guest", number[]>>) {
  const token = (await scorePath(no)).slice("/score/".length);
  await withDb(async (db) => {
    for (const [key, strokes] of Object.entries(cards)) {
      for (const [index, value] of strokes.entries()) {
        const { rows } = await db.query<{ answer: { status: string } }>("select public.link_save_hole($1, $2, $3, $4, false) as answer", [token, ids[key as Key], index + 1, value]);
        expect(rows[0].answer.status).toBe("saved");
      }
    }
  });
}

/** 18 holes on par, but for `over`. */
const round = (over: Record<number, number> = {}) => COURSE.par.map((par, index) => par + (over[index + 1] ?? 0));

const playerRow = (page: Page, key: Key) => page.locator(`[data-live-player="${ids[key]}"]`);
const boardRow = (page: Page, key: Key | "guest") => page.locator(`[data-live-row="${ids[key]}"]`);
const allSaved = (page: Page) => page.locator('[data-live-save="saved"]');
const plus = (page: Page) => page.getByRole("button", { name: /^เพิ่ม สกอร์/ });
const staffGroup = (page: Page, no: number) => page.locator(`[data-score-group="${no}"]`);

/** "Who types" and "sign" ask the same: a name, where there is a choice, and the digits. */
async function sayWho(form: Locator, key: Key, digits: string, button: string) {
  const choice = form.getByRole("radio", { name: name(key) });
  if (await choice.count()) await choice.check();
  await form.getByLabel(`เลขท้ายเบอร์โทร 4 ตัว ของ ${name(key)}`).fill(digits);
  await form.getByRole("button", { name: button }).click();
}

async function chooseWhoTypes(page: Page, label: string) {
  const live = page.locator("#live");
  await live.getByRole("radio", { name: label }).check();
  await live.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
  await expect(page.getByText("บันทึกการตั้งค่ากรอกสกอร์ก๊วนแล้ว")).toBeVisible();
}

test("one press sets the rules, one more makes a code for every group", async ({ page }) => {
  await openScoring(page);
  // The event already says what is played: two divisions, gross scores, the women from the red tee.
  const setup = page.locator("#setup");
  await expect(setup.getByLabel("รูปแบบการนับ")).toHaveValue("stroke_gross");
  await expect(setup.getByLabel("แต้มต่อที่ใช้")).toHaveValue("none");
  await expect(setup.getByLabel("แยกอันดับ")).toHaveValue("division");
  await expect(setup.locator('[data-rules-tee="ทีแดง"]')).toContainText("สำหรับหญิง");
  await expect(setup.getByLabel(/ให้ก๊วนกรอกสกอร์เอง/)).toBeChecked();
  await lookAt(page, "score-rules", [375, 1280]);
  await setup.getByRole("button", { name: "บันทึกกติกา" }).click();
  await expect(page.getByText("ตั้งกติกาแล้ว พร้อมรับสกอร์ในวันแข่ง")).toBeVisible();

  const groups = page.locator("#groups");
  await expect(groups).toContainText("ยังไม่มี QR 2 ก๊วน");
  await groups.getByRole("button", { name: "สร้าง QR ทุกก๊วน (2)" }).click();
  await expect(page.getByText("สร้าง QR ครบทุกก๊วนแล้ว")).toBeVisible();
  await expect(groups.locator('[data-link-readiness="working"]')).toContainText(`เจ้าหน้าที่ยืนยันแทน: ${GUEST}`);
  await expect(staffGroup(page, 1)).toHaveAttribute("data-stage", "not_started");
  await expect(page.locator("#setup")).toContainText("หญิงใช้ทีแดง");
});

test("the codes are printed, one ticket per group", async ({ page }) => {
  await openScoring(page);
  await page.locator("#groups").getByRole("link", { name: "พิมพ์ QR ทุกก๊วน" }).click();
  await expect(page).toHaveURL(/\/scoring\/qr$/);
  const ticket = page.locator('[data-score-ticket="1"]');
  const other = page.locator('[data-score-ticket="2"]');
  await expect(page.locator("[data-score-ticket]")).toHaveCount(2);
  for (const text of ["ก๊วน 1", "ออกตัว 07:00 น.", "เริ่มหลุม 10", name("thana"), GUEST]) await expect(ticket).toContainText(text);
  // The printed code leads to this group's page: the same address gives the same drawing.
  const drawing = await QRCode.toString(`${new URL(page.url()).origin}${await scorePath(1)}`, { errorCorrectionLevel: "M", margin: 2, type: "svg" });
  await expect(ticket.getByRole("img", { name: "QR กรอกสกอร์ก๊วน 1" }).locator("path").last()).toHaveAttribute("d", /stroke="[^"]+" d="([^"]+)"/.exec(drawing)![1]);
  await lookAt(page, "score-qr", [375, 1280]);

  // On paper (A4 less the margins, in pixels): the tickets alone, two beside each other, three rows on a page.
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ height: 1062, width: 733 });
  await expect(page.getByRole("button", { name: "พิมพ์ 2 ก๊วน" })).toBeHidden();
  const [left, right] = [(await ticket.boundingBox())!, (await other.boundingBox())!];
  expect(right.y).toBe(left.y);
  expect(right.x).toBeGreaterThanOrEqual(left.x + left.width - 1);
  expect(Math.max(left.height, right.height) * 3).toBeLessThanOrEqual(1062);
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/score-qr-a4.png` });
});

test("two phones keep one group's score, without signing in and also without a signal", async ({ browser }) => {
  const path = await scorePath(1);
  const one = await phone(browser);
  const two = await phone(browser);
  for (const { page } of [one, two]) {
    await page.goto(path, READY);
    await expect(page.getByRole("heading", { level: 1, name: "ก๊วน 1" })).toBeVisible();
  }
  // The group starts on hole 10. The page knows who has a phone number, but never the number.
  await expect(one.page.getByRole("heading", { exact: true, name: "หลุม 10" })).toBeVisible();
  await expect(one.page.locator("[data-hole-facts]")).toHaveText(`พาร์${COURSE.par[9]}ลำดับความยาก (SI)${COURSE.strokeIndex[9]}`);
  expect(await one.page.content()).not.toContain(phoneOf("thana"));

  await playerRow(one.page, "thana").getByRole("button", { name: /ใส่พาร์ 4/ }).click();
  await expect(allSaved(one.page)).toBeVisible();
  const maliUp = playerRow(two.page, "mali").getByRole("button", { name: /^เพิ่ม สกอร์/ });
  await maliUp.click();
  await maliUp.click();
  await expect(allSaved(two.page)).toBeVisible();
  // The answer to the second phone brought what the first one typed.
  await expect(playerRow(two.page, "thana").locator("[data-live-strokes]")).toHaveText("4");

  // The newest value wins, whoever types it.
  await one.page.getByRole("button", { name: "ดูล่าสุด" }).click();
  await expect(playerRow(one.page, "mali").locator("[data-live-strokes]")).toHaveText("5");
  await playerRow(one.page, "mali").getByRole("button", { name: /^ลด สกอร์/ }).click();
  await expect(allSaved(one.page)).toBeVisible();
  await two.page.getByRole("button", { name: "ดูล่าสุด" }).click();
  await expect(playerRow(two.page, "mali").locator("[data-live-strokes]")).toHaveText("4");
  await lookAt(one.page, "score-group");

  await two.context.setOffline(true);
  await two.page.getByRole("button", { name: "หลุม 11" }).last().click();
  await playerRow(two.page, "mali").getByRole("button", { name: /ใส่พาร์ 3/ }).click();
  await expect(two.page.locator('[data-live-save="offline"]')).toContainText("ยังไม่ได้ส่ง 1 รายการ", { timeout: 15_000 });
  expect((await saved("mali"))[10]).toBeNull();
  await two.context.setOffline(false);
  await expect(allSaved(two.page)).toBeVisible({ timeout: 25_000 });
  expect((await saved("mali")).slice(9, 11)).toEqual([4, 3]);
  await one.context.close();
  await two.context.close();
});

test("the cards are handed in and signed; staff confirm for the player without a phone", async ({ browser, page: staff }) => {
  await play(1, { guest: round({ 1: 1, 2: 1, 3: 1 }), mali: round({ 1: 1, 10: 1 }), thana: round() });
  const path = await scorePath(1);
  const one = await phone(browser);
  await one.page.goto(path, READY);
  await one.page.getByRole("button", { name: "ส่งการ์ด 3 ใบ" }).click();
  const signing = one.page.locator("[data-score-signing]");
  await expect(signing.locator('[data-sign-state="missing"]')).toHaveCount(2);
  await expect(signing.locator('[data-sign-state="no-phone"]')).toContainText(GUEST);

  await sayWho(signing, "thana", "9999", "เซ็นชื่อ");
  await expect(signing).toContainText("เลขไม่ตรงกับเบอร์โทรที่ให้ไว้");
  await lookAt(one.page, "score-sign");
  await sayWho(signing, "thana", pin("thana"), "เซ็นชื่อ");
  await expect(signing.locator('[data-sign-state="signed"]')).toContainText(name("thana"));

  // Everybody signs on their own phone, or passes one around.
  const two = await phone(browser);
  await two.page.goto(path, READY);
  await sayWho(two.page.locator("[data-score-signing]"), "mali", pin("mali"), "เซ็นชื่อ");
  await expect(two.page.locator('[data-sign-state="confirmed"]')).toHaveCount(2);
  await expect(two.page.locator("[data-score-signing]")).toContainText(`การ์ดของ ${GUEST} ต้องให้เจ้าหน้าที่สกอร์ยืนยันแทน`);
  await two.context.close();

  await openScoring(staff);
  await expect(staffGroup(staff, 1).locator("[data-group-progress]")).toHaveText("กรอก 54/54 หลุม · ส่ง 3/3 · เซ็น 2/3 · ยืนยัน 2/3");
  await lookAt(staff, "score-staff", [375, 1280]);
  await staffGroup(staff, 1).getByRole("button", { name: "ยืนยันทั้งก๊วน (1 ใบ)" }).click();
  await staff.getByRole("dialog").getByRole("button", { name: "ยืนยัน 1 ใบ" }).click();
  await expect(staff.getByText("ยืนยันการ์ดของก๊วนแล้ว")).toBeVisible();
  await expect(staffGroup(staff, 1)).toHaveAttribute("data-stage", "confirmed");

  await one.page.getByRole("button", { name: "ดูล่าสุด" }).click();
  const done = one.page.locator("[data-score-done]");
  await expect(done).toContainText("การ์ดของทั้งก๊วนยืนยันครบแล้ว");
  await done.getByRole("link", { name: "ดูตารางคะแนนสด" }).click();
  await expect(one.page).toHaveURL(new RegExp(`/events/${eventId}/leaderboard`));
  await one.context.close();
});

test("the public board ranks each division and keeps up by itself", async ({ browser }) => {
  const { context, page } = await phone(browser);
  await page.goto(`/events/${eventId}/leaderboard`);
  const tabs = page.getByRole("navigation", { name: "แยกอันดับ" });
  const rows = page.locator("[data-live-row]");
  await expect(tabs.getByRole("link")).toHaveText(["ชาย", "หญิง", "รวม"]);
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("ธนา ด.");
  await expect(rows.first()).toContainText("ยืนยันแล้ว");
  await expect(rows.first().locator("[data-live-value]")).toHaveText("E");
  await expect(boardRow(page, "guest").locator("[data-live-value]")).toHaveText("+3");
  await expect(boardRow(page, "wichai")).toContainText("ยังไม่เริ่ม");
  // Short names only, also in what the browser got but does not show.
  expect(await page.content()).not.toContain(people.thana.last);
  await lookAt(page, "score-board", [375, 1280]);

  await tabs.getByRole("link", { name: "หญิง" }).click();
  await expect(rows.first()).toHaveAttribute("data-live-row", ids.mali);
  await play(2, { arun: [3] });
  // Nobody touches the page: the birdie takes the lead within seconds, on the tab that is open.
  await expect(boardRow(page, "arun")).toContainText("เล่นแล้ว 1 หลุม", { timeout: 30_000 });
  await expect(rows.first()).toHaveAttribute("data-live-row", ids.arun);
  await expect(boardRow(page, "mali").locator("[data-live-move]")).toHaveAttribute("data-live-move", "-1");
  await expect(tabs.getByRole("link", { name: "หญิง" })).toHaveAttribute("aria-current", "page");

  // The clubhouse screen turns its own pages, one division after the other.
  await page.setViewportSize({ height: 720, width: 1280 });
  await page.goto(`/events/${eventId}/leaderboard?view=screen`);
  await expect(page.locator('[data-live-screen="ชาย"]')).toContainText("ธนา ด.");
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/score-screen-1280.png` });
  await expect(page.locator('[data-live-screen="หญิง"]')).toContainText("อรุณ น.", { timeout: 25_000 });
  await context.close();
});

test("a code can be switched off and replaced; a hole typed on the old one is not lost", async ({ browser, page: staff }) => {
  const { context, page } = await phone(browser);
  await page.goto("/score/not-a-code");
  await expect(page.locator('[data-score-link="unknown"]')).toContainText("QR หรือลิงก์นี้ใช้ไม่ได้");

  await openScoring(staff);
  const group = staffGroup(staff, 2);
  /** The rare steps are folded; they may still be open from the step before. */
  const manage = async (button: string) => {
    const more = group.locator("details");
    if (!(await more.evaluate((element) => (element as HTMLDetailsElement).open))) await more.locator("summary").click();
    await more.getByRole("button", { exact: true, name: button }).click();
  };
  const old = await scorePath(2);
  await manage("ปิด QR");
  await expect(staff.getByText("ปิด QR ของก๊วนแล้ว")).toBeVisible();
  await page.goto(old);
  await expect(page.locator('[data-score-link="off"]')).toContainText("เจ้าหน้าที่ปิด QR ของก๊วนนี้ไว้");
  await group.getByRole("button", { exact: true, name: "เปิด QR" }).click();
  await expect(staff.getByText("เปิด QR ของก๊วนแล้ว")).toBeVisible();
  await page.goto(old, READY);
  await expect(page.getByRole("heading", { exact: true, name: "หลุม 1" })).toBeVisible();

  await manage("เปลี่ยน QR ใหม่");
  await staff.getByRole("dialog").getByRole("button", { exact: true, name: "เปลี่ยน QR" }).click();
  await expect(staff.getByText("เปลี่ยน QR แล้ว ใบเดิมใช้ไม่ได้แล้ว")).toBeVisible();
  // This phone still shows the old page. The hole waits on it until the new code is scanned.
  await playerRow(page, "wichai").getByRole("button", { name: /ใส่พาร์ 4/ }).click();
  await expect(page.locator('[data-live-save="replaced"]')).toContainText("สแกน QR ใบใหม่ของก๊วน");
  expect(await saved("wichai")).toBeUndefined();
  await page.goto(await scorePath(2));
  await expect(allSaved(page)).toBeVisible();
  await expect.poll(async () => (await saved("wichai"))?.[0]).toBe(4);
  await page.goto(old);
  await expect(page.locator('[data-score-link="unknown"]')).toBeVisible();

  // Printed days before: the code says when it opens.
  await withDb((db) => db.query(`update public.events set event_date = ${today} + 1 where id = $1`, [eventId]));
  await page.goto(await scorePath(2));
  await expect(page.locator('[data-score-link="early"]')).toContainText("เปิดให้กรอกสกอร์");
  await withDb((db) => db.query(`update public.events set event_date = ${today} where id = $1`, [eventId]));
  await context.close();
});

test("one person keeps score for the group: the others only follow, also when signed in", async ({ browser, page: staff }) => {
  await openScoring(staff);
  await chooseWhoTypes(staff, "ก๊วนละ 1 คน ลงให้ทั้งก๊วน");
  await staffGroup(staff, 2).getByLabel("ผู้จดสกอร์").selectOption({ label: name("arun") });
  await expect(staffGroup(staff, 2).getByText("บันทึกแล้ว")).toBeVisible();

  const { context, page } = await phone(browser);
  await page.goto(await scorePath(2), READY);
  const who = page.locator("[data-score-who]");
  await expect(who).toContainText(`เจ้าหน้าที่ให้ ${name("arun")} ลงสกอร์ให้ทั้งก๊วน`);
  await expect(plus(page)).toHaveCount(0);
  await lookAt(page, "score-who");
  await sayWho(who, "arun", "9999", "เริ่มลงสกอร์");
  await expect(who).toContainText("เลขไม่ตรงกับเบอร์โทรที่ให้ไว้");
  await sayWho(who, "arun", pin("arun"), "เริ่มลงสกอร์");
  await expect(page.locator("[data-score-typist]")).toContainText(`${name("arun")} ลงสกอร์ให้ทั้งก๊วนจากเครื่องนี้`);
  await expect(plus(page)).toHaveCount(2);
  await playerRow(page, "wichai").getByRole("button", { name: /ใส่พาร์ 4/ }).click();
  await expect(allSaved(page)).toBeVisible();
  expect((await saved("wichai")).slice(0, 2)).toEqual([4, 4]);
  // The phone asks once.
  await page.reload();
  await expect(page.locator("[data-score-typist]")).toBeVisible();
  await expect(who).toHaveCount(0);
  await context.close();

  const mate = await phone(browser);
  await signIn(mate.page, member);
  const prompt = mate.page.locator("[data-live-prompt]");
  await expect(prompt).toContainText(`${name("arun")} จดให้ก๊วนนี้`);
  await prompt.getByRole("link", { name: "ดูสกอร์ก๊วน" }).click();
  await expect(mate.page.locator("[data-score-typist]")).toContainText("หน้านี้ดูได้อย่างเดียว");
  await expect(plus(mate.page)).toHaveCount(0);
  await mate.page.locator('[data-hole-chip="1"]').click();
  await expect(playerRow(mate.page, "wichai").locator("[data-live-strokes]")).toHaveText("4");
  await mate.context.close();
});

test("everybody types only their own card", async ({ browser, page: staff }) => {
  await openScoring(staff);
  await chooseWhoTypes(staff, "ต่างคนต่างลงของตัวเอง");

  const { context, page } = await phone(browser);
  await page.goto(await scorePath(2), READY);
  const who = page.locator("[data-score-who]");
  const lock = (until: string) =>
    withDb((db) => db.query(`update public.event_score_links set sign_locked_until = ${until} where event_id = $1`, [eventId]));
  // After ten wrong tries the code takes no digits for a quarter of an hour.
  await lock("now() + interval '15 minutes'");
  await sayWho(who, "arun", pin("arun"), "เริ่มลงสกอร์");
  await expect(who).toContainText("ใส่เลขผิดหลายครั้ง ระบบพักไว้ 15 นาที");
  await lock("null");

  await sayWho(who, "arun", pin("arun"), "เริ่มลงสกอร์");
  await expect(page.locator("[data-score-typist]")).toContainText(`เครื่องนี้ลงสกอร์ของ ${name("arun")}`);
  await expect(plus(page)).toHaveCount(1);
  await expect(playerRow(page, "arun").getByRole("button", { name: /^เพิ่ม สกอร์/ })).toBeVisible();
  // The phone goes to somebody else.
  await page.getByRole("button", { name: "เปลี่ยนคน" }).click();
  await sayWho(who, "wichai", pin("wichai"), "เริ่มลงสกอร์");
  await expect(plus(page)).toHaveCount(1);
  await expect(playerRow(page, "wichai").getByRole("button", { name: /^เพิ่ม สกอร์/ })).toBeVisible();
  await context.close();

  const mine = await phone(browser);
  await signIn(mine.page, member);
  await mine.page.locator("[data-live-prompt]").getByRole("link", { name: "กรอกสกอร์ของคุณ" }).click();
  await expect(playerRow(mine.page, "wichai").getByRole("button", { name: /^เพิ่ม สกอร์/ })).toBeVisible();
  await expect(plus(mine.page)).toHaveCount(1);
  await mine.context.close();
});

test("the announced result shows at once and closes every code", async ({ browser, page: staff }) => {
  const { context, page } = await phone(browser);
  await page.goto(`/events/${eventId}/leaderboard`);
  await expect(page.getByText("ผลสด ยังไม่เป็นทางการ")).toBeVisible();

  await openScoring(staff);
  await staff.locator("#leaderboard").getByRole("button", { exact: true, name: "ประกาศผล" }).click();
  const dialog = staff.getByRole("dialog");
  await expect(dialog).toContainText("ยังไม่ยืนยัน 2 คน จะไม่อยู่ในผล");
  await dialog.getByRole("button", { exact: true, name: "ประกาศผล" }).click();
  await expect(staff.getByText("ประกาศผลแล้ว สมาชิกเห็นสกอร์และอันดับของตน")).toBeVisible();

  await page.reload();
  await expect(page.getByText("ผลอย่างเป็นทางการ")).toBeVisible();
  await expect(boardRow(page, "thana").locator("[data-live-value]")).toHaveText("72");
  await page.goto(await scorePath(1));
  const closed = page.locator('[data-score-link="closed"]');
  await expect(closed).toContainText("ประกาศผลแล้ว");
  await closed.getByRole("link", { name: "ดูผลการแข่งขัน" }).click();
  await expect(page).toHaveURL(new RegExp(`/events/${eventId}/leaderboard`));
  await context.close();
});
