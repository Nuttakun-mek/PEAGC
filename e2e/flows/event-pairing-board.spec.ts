import { type Browser, expect, type Locator, type Page } from "@playwright/test";

import { test } from "../support/browser";
import { enableEventModules, seedCourse, seedEntry, seedEvent, seedMember } from "../support/events";
import { cleanup, createAdmin, ensureClub, withDb } from "../support/local-db";

/**
 * The draw of a competition: staff read what the automatic draw makes and make it with one press,
 * drag names with the mouse, tap them on a phone, use the keyboard. Every move is saved by itself
 * and can be taken back; a move somebody else was faster with is refused with the reason. Then the
 * draw is announced: anyone with the link finds their group without seeing more than short names,
 * the entrant reads it on their own page, and the tee sheet fits on paper. Local database only.
 */

/** Invented people. */
const people = {
  anan: { division: "ชาย", first: "อนันต์", handicap: "4", last: "ทุ่งทอง" },
  boon: { division: "ชาย", first: "บุญส่ง", handicap: "12", last: "ริมธาร" }, // a member of the club
  chai: { division: "ชาย", first: "ชัยยศ", handicap: "20", last: "เขาเขียว" },
  dech: { division: "ชาย", first: "เดชา", handicap: "28", last: "ลมทะเล" },
  kanda: { division: "หญิง", first: "กานดา", handicap: "10", last: "ดอกแก้ว" },
  lada: { division: "หญิง", first: "ลดา", handicap: "18", last: "น้ำใส" },
  mali: { division: "หญิง", first: "มาลี", handicap: "26", last: "ฟ้ากว้าง" },
  wan: { division: "ชาย", first: "วันชัย", handicap: "9", last: "รอตรวจ" }, // staff have not checked this entry
};
type Key = keyof typeof people;
const keys = Object.keys(people) as Key[];
const name = (key: Key) => `${people[key].first} ${people[key].last}`;
const code = (key: Key) => `E2E-P-${key.toUpperCase()}`;
const phoneOf = (key: Key) => `08900001${keys.indexOf(key) + 10}`;

let admin: { email: string; password: string };
let eventId = "";
let boonMember = "";
const entries = {} as Record<Key, { ref: string; registrationId: string; token: string }>;

test.describe.configure({ mode: "serial" });
// High enough that nothing has to scroll during a drag: near an edge the page moves along by itself.
test.use({ viewport: { height: 1500, width: 1280 } });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    await enableEventModules(db, clubId);
    const { courseId, red, white } = await seedCourse(db, clubId);
    eventId = await seedEvent(db, clubId, { courseTeeId: white, slug: "e2e-pairing" });
    await db.query("update public.events set course_id = $2 where id = $1", [eventId, courseId]);
    // Same code and name as the entry below, so that entry belongs to a member from the start.
    boonMember = await seedMember(db, clubId, { code: code("boon"), first: people.boon.first, last: people.boon.last });
    for (const key of keys) {
      const { division, first, handicap, last } = people[key];
      entries[key] = await seedEntry(db, eventId, { code: code(key), division, first, handicap, last, phone: phoneOf(key) });
    }
    await db.query("update public.event_registrations set status = 'pending_review' where id = $1", [entries.wan.registrationId]);
    await db.query("update public.event_entries set review_status = 'waiting' where registration_id = $1", [entries.wan.registrationId]);
    await db.query("update public.event_registrations set course_tee_id = $2 where id = $1", [entries.mali.registrationId, red]);
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

async function openBoard(page: Page) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(admin.email);
  await page.locator('form input[name="password"]').fill(admin.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL(/\/admin/);
  // Until the page answers: what is pressed before that is lost.
  await page.goto(`/admin/events/${eventId}/pairing`, { waitUntil: "networkidle" });
}

async function onPhone(browser: Browser) {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { height: 812, width: 375 } });
  return { context, page: await context.newPage() };
}

const chip = (page: Page, key: Key) => page.locator(`[data-player="${entries[key].registrationId}"]`);
const group = (page: Page, no: number) => page.locator(`[data-group-no="${no}"]`);
const tray = (page: Page) => page.locator('[data-place=""]');
/** Says who is picked up, and what the last move was. */
const bar = (page: Page) => page.locator("[data-board-bar]");

async function expectGroup(page: Page, no: number, members: Key[]) {
  await expect(group(page, no).locator("[data-player]")).toHaveCount(members.length);
  for (const key of members) await expect(group(page, no).locator(`[data-player="${entries[key].registrationId}"]`)).toBeVisible();
}

/** Everybody's group number as the database has it; null = no group. */
const places = () =>
  withDb(async (db) => {
    const { rows } = await db.query<{ group_no: number | null; id: string }>(
      "select r.id, g.group_no from public.event_registrations r left join public.event_pairing_groups g on g.id = r.pairing_group_id where r.event_id = $1",
      [eventId],
    );
    return Object.fromEntries(keys.map((key) => [key, rows.find((row) => row.id === entries[key].registrationId)?.group_no])) as Record<Key, number | null>;
  });

/** Drags as a hand does: the name is moving before the page scrolls (see project-flow.spec.ts). */
async function drag(page: Page, from: Locator, to: Locator) {
  await from.hover();
  const box = (await from.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2, { steps: 3 });
  await expect(from).toHaveAttribute("aria-pressed", "true");
  await to.hover();
  await to.hover(); // the browser sends "dragover" from the second move on
  await page.mouse.up();
}

/** Nothing sticks out on the narrowest phone; with E2E_SHOTS also a phone and a desktop picture. */
async function lookAt(page: Page, shot: string) {
  await page.setViewportSize({ height: 740, width: 360 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${shot}: sideways scrolling at 360 px`).toBeLessThanOrEqual(0);
  for (const [width, height] of [[375, 812], [1280, 900]]) {
    await page.setViewportSize({ height, width });
    if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/${shot}-${width}.png` });
  }
}

/** On A4 (703 px between the margins of the tee sheet) nothing is cut off at the side. */
async function onPaper(page: Page, shot: string) {
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ height: 1031, width: 703 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${shot}: wider than A4`).toBeLessThanOrEqual(703);
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/${shot}-a4.png` });
  await page.emulateMedia({ media: null });
}

test("the draw says what it will make, and makes it with one press", async ({ page }) => {
  await openBoard(page);
  await expect(page.locator("#publish")).toContainText("ยังไม่ได้จัดก๊วน");
  await expect(page.locator("[data-pairing-count]")).toHaveText("ผู้เล่น 7 คน");
  // An entry that waits for its check keeps its seat, but nobody can put it in a group.
  await expect(page.locator("#publish")).toContainText("รอตรวจสิทธิ์ 1 คน ยังจัดก๊วนไม่ได้");
  await expect(chip(page, "wan")).toHaveCount(0);
  await expect(chip(page, "anan")).toBeVisible();

  const draw = page.locator("#draw");
  const preview = draw.locator("[data-draw-preview]");
  await expect(preview).toContainText("ได้ 2 ก๊วน (4 คน 1 ก๊วน · 3 คน 1 ก๊วน) · ก๊วนแรก 07:00 น. ก๊วนสุดท้าย 07:08 น.");
  await draw.getByLabel("ออกตัวแบบไหน").selectOption({ label: "Shotgun เริ่มพร้อมกันคนละหลุม" });
  await expect(preview).toContainText("เริ่ม 07:00 น.");
  await draw.getByLabel("ออกตัวแบบไหน").selectOption({ label: "เรียงเวลาจากหลุม 1" });
  await draw.getByLabel("ห่างกันกี่นาที").fill("10");
  await expect(preview).toContainText("ก๊วนสุดท้าย 07:10 น.");
  await lookAt(page, "pairing-draw");

  await draw.getByRole("button", { name: "จัด 7 คน ลง 2 ก๊วน" }).click();
  await expect(page.getByText("จัดก๊วนแล้ว ตรวจผังด้านล่างและลากปรับได้")).toBeVisible();
  await expectGroup(page, 1, ["anan", "boon", "chai", "dech"]);
  await expectGroup(page, 2, ["kanda", "lada", "mali"]);
  await expect(group(page, 2)).toContainText("07:10 น. · หลุม 1");
  await expect(group(page, 2)).toContainText("3/4 คน · หญิง 3 · แต้มต่อเฉลี่ย 18.0");
  await expect(chip(page, "mali")).toContainText("ทีแดง");
  await expect(tray(page).getByRole("heading")).toHaveText("ยังไม่มีก๊วน (0)");
});

test("a dragged name moves or trades places, and every move is one request that can be taken back", async ({ page }) => {
  await openBoard(page);
  let sent = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/pairing")) sent += 1;
  });

  // A full group takes nobody, and says what to do instead.
  await drag(page, chip(page, "kanda"), group(page, 1).getByRole("heading"));
  await expect(bar(page)).toContainText("ก๊วน 1 เต็มแล้ว เลือกชื่อคนที่จะสลับด้วยแทน");
  await expectGroup(page, 2, ["kanda", "lada", "mali"]);
  expect(sent).toBe(0);

  await drag(page, chip(page, "dech"), tray(page).getByRole("heading"));
  await expect(bar(page)).toContainText(`เอา ${name("dech")} ออกจากก๊วน · บันทึกแล้ว`);
  await expect(tray(page).getByRole("heading")).toHaveText("ยังไม่มีก๊วน (1)");
  await expect(page.locator("#publish")).toContainText("ยังไม่มีก๊วน 1 คน");
  expect(sent).toBe(1);
  expect((await places()).dech).toBeNull();

  await bar(page).getByRole("button", { name: "เลิกทำ" }).click();
  await expect(bar(page)).toContainText("เลิกทำแล้ว · บันทึกแล้ว");
  expect((await places()).dech).toBe(1);

  // They change places although group 1 is full.
  await drag(page, chip(page, "anan"), chip(page, "lada"));
  await expect(bar(page)).toContainText(`สลับ ${name("anan")} กับ ${name("lada")} · บันทึกแล้ว`);
  await expectGroup(page, 1, ["boon", "chai", "dech", "lada"]);

  await drag(page, chip(page, "dech"), group(page, 2).getByRole("heading"));
  await expect(bar(page)).toContainText(`ย้าย ${name("dech")} ไปก๊วน 2 · บันทึกแล้ว`);
  const now = { anan: 2, boon: 1, chai: 1, dech: 2, kanda: 2, lada: 1, mali: 2, wan: null };
  expect(await places()).toEqual(now);

  // The Back button brings the board as it was left, not as it was first read.
  await page.getByRole("link", { name: "พิมพ์ใบออกตัว" }).click();
  await expect(page).toHaveURL(/\/tee-sheet/);
  await page.goBack();
  await expectGroup(page, 2, ["anan", "dech", "kanda", "mali"]);
  await page.reload();
  await expectGroup(page, 1, ["boon", "chai", "lada"]);
  await expectGroup(page, 2, ["anan", "dech", "kanda", "mali"]);
});

test("on a phone: tap the name, then the group or the other name", async ({ browser }) => {
  const { context, page } = await onPhone(browser);
  await openBoard(page);

  await chip(page, "dech").tap();
  await expect(chip(page, "dech")).toHaveAttribute("aria-pressed", "true");
  await expect(bar(page)).toContainText(`${name("dech")} · แตะก๊วนที่จะไป หรือชื่อที่จะสลับด้วย`);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/pairing-picked-375.png` });
  await bar(page).getByRole("button", { name: "ยกเลิก" }).tap();
  await expect(chip(page, "dech")).toHaveAttribute("aria-pressed", "false");

  await chip(page, "dech").tap();
  await group(page, 1).getByRole("button", { name: "ย้ายมาก๊วนนี้" }).tap();
  await expect(bar(page)).toContainText(`ย้าย ${name("dech")} ไปก๊วน 1 · บันทึกแล้ว`);

  await chip(page, "chai").tap();
  await chip(page, "mali").tap();
  await expect(bar(page)).toContainText(`สลับ ${name("chai")} กับ ${name("mali")} · บันทึกแล้ว`);
  await expectGroup(page, 1, ["boon", "dech", "lada", "mali"]);
  await expectGroup(page, 2, ["anan", "chai", "kanda"]);

  // The next group goes on ten minutes after the last one, as the others do.
  await page.getByRole("button", { exact: true, name: "เพิ่มก๊วน" }).tap();
  await expect(page.getByText("เพิ่มก๊วนแล้ว")).toBeVisible();
  await expect(group(page, 3)).toContainText("07:20 น. · หลุม 1");

  // The list in the bar saves the way to a group far down the page.
  await chip(page, "boon").tap();
  await bar(page).getByLabel(`ย้าย ${name("boon")} ไป`).selectOption({ label: "ก๊วน 3 · 07:20 น." });
  await bar(page).getByRole("button", { exact: true, name: "ย้าย" }).tap();
  await expect(bar(page)).toContainText(`ย้าย ${name("boon")} ไปก๊วน 3 · บันทึกแล้ว`);

  // Out of the group, and the free places take her again: never the group of the other division alone.
  await chip(page, "lada").tap();
  await tray(page).getByRole("button", { name: "เอาออกจากก๊วน ไว้ที่นี่" }).tap();
  await expect(tray(page).getByRole("heading")).toHaveText("ยังไม่มีก๊วน (1)");
  await expect(bar(page)).toContainText("บันทึกแล้ว");
  await tray(page).getByRole("button", { name: "เติมลงที่ว่างให้" }).tap();
  await expect(bar(page)).toContainText("เติม 1 คนลงที่ว่าง · บันทึกแล้ว");
  expect(await places()).toEqual({ anan: 2, boon: 3, chai: 2, dech: 1, kanda: 2, lada: 1, mali: 1, wan: null });
  await lookAt(page, "pairing-board");
  await context.close();
});

test("by keyboard, against a colleague who was faster, and without a signal", async ({ context, page }) => {
  await openBoard(page);
  await chip(page, "mali").press("Enter");
  await expect(bar(page)).toContainText(name("mali"));
  await page.keyboard.press("Escape");
  await expect(chip(page, "mali")).toHaveAttribute("aria-pressed", "false");
  await chip(page, "mali").press("Enter");
  await chip(page, "kanda").press("Enter");
  await expect(bar(page)).toContainText(`สลับ ${name("mali")} กับ ${name("kanda")} · บันทึกแล้ว`);
  await expect(chip(page, "mali")).toBeFocused();

  // Meanwhile somebody else puts her in group 3. The older board must not take her from there.
  await withDb((db) =>
    db.query("update public.event_registrations set pairing_group_id = (select id from public.event_pairing_groups where event_id = $1 and group_no = 3) where id = $2", [
      eventId,
      entries.mali.registrationId,
    ]),
  );
  await chip(page, "mali").click();
  await group(page, 1).getByRole("button", { name: "ย้ายมาก๊วนนี้" }).click();
  await expect(bar(page)).toContainText(`${name("mali")} ถูกย้ายไปก๊วน 3 แล้วโดยเจ้าหน้าที่อีกคน หน้านี้แสดงผังล่าสุด`);
  await expectGroup(page, 3, ["boon", "mali"]);
  expect((await places()).mali).toBe(3);

  // No signal: the name goes back to where it was, and the board can be used on.
  await context.setOffline(true);
  await chip(page, "anan").click();
  await group(page, 1).getByRole("button", { name: "ย้ายมาก๊วนนี้" }).click();
  await expect(bar(page)).toContainText("บันทึกไม่สำเร็จ ผู้เล่นกลับไปอยู่ที่เดิม");
  await expectGroup(page, 2, ["anan", "chai"]);
  await context.setOffline(false);
  await chip(page, "anan").click();
  await group(page, 1).getByRole("button", { name: "ย้ายมาก๊วนนี้" }).click();
  await expect(bar(page)).toContainText(`ย้าย ${name("anan")} ไปก๊วน 1 · บันทึกแล้ว`);
  expect(await places()).toEqual({ anan: 1, boon: 3, chai: 2, dech: 1, kanda: 1, lada: 1, mali: 3, wan: null });
});

test("time, hole, places and note of one group, and deleting one", async ({ page }) => {
  await openBoard(page);
  await group(page, 3).getByRole("button", { name: "แก้ไขก๊วน 3" }).click();
  const panel = page.getByRole("dialog", { name: "แก้ไขก๊วน 3" });
  await panel.getByLabel("เริ่มที่หลุม").selectOption("10");
  await panel.getByLabel("หมายเหตุ").fill("รถกอล์ฟ 2 คัน");
  await panel.getByRole("button", { name: "บันทึกก๊วน 3" }).click();
  await expect(page.getByText("บันทึกข้อมูลก๊วนแล้ว")).toBeVisible();
  await expect(group(page, 3)).toContainText("07:20 น. · หลุม 10");
  await expect(group(page, 3)).toContainText("รถกอล์ฟ 2 คัน");

  await page.getByRole("button", { exact: true, name: "เพิ่มก๊วน" }).click();
  await group(page, 4).getByRole("button", { name: "แก้ไขก๊วน 4" }).click();
  await page.getByRole("dialog", { name: "แก้ไขก๊วน 4" }).getByRole("button", { name: "ลบก๊วนนี้" }).click();
  await page.getByRole("dialog", { name: "ลบก๊วน 4?" }).getByRole("button", { exact: true, name: "ลบก๊วน" }).click();
  await expect(page.getByText("ลบก๊วนแล้ว ผู้เล่นในก๊วนกลับไปอยู่ในช่อง")).toBeVisible();
  await expect(group(page, 4)).toHaveCount(0);
});

test("announcing the draw opens the public list and tells the members", async ({ browser, page }) => {
  const { context, page: visitor } = await onPhone(browser);
  await visitor.goto(`/events/${eventId}/start-list`);
  await expect(visitor.locator("[data-start-list-closed]")).toContainText("ผู้จัดยังไม่ประกาศก๊วน");

  await openBoard(page);
  await expect(page.locator("#publish")).toContainText("ยังไม่ประกาศก๊วน");
  await page.locator("#publish").getByRole("button", { exact: true, name: "ประกาศก๊วน" }).click();
  const dialog = page.getByRole("dialog", { name: "ประกาศก๊วนให้ผู้เล่นเห็น?" });
  await expect(dialog).toContainText("สมาชิก 1 คนได้รับแจ้งเตือนก๊วนและเวลาของตน");
  await expect(dialog).toContainText("6 คนไม่มีบัญชีสมาชิก");
  await dialog.getByRole("button", { exact: true, name: "ประกาศก๊วน" }).click();
  await expect(page.getByText("ประกาศก๊วนแล้ว แจ้งเตือนสมาชิก 1 คน")).toBeVisible();
  await expect(page.locator("#publish")).toContainText("ประกาศเมื่อ");
  const notices = await withDb(async (db) => (await db.query<{ body: string }>("select body from public.member_notifications where member_id = $1 and metadata->>'trigger' = 'event.pairing_published'", [boonMember])).rows);
  expect(notices).toEqual([{ body: "ก๊วน 3 ออกตัว 07:20 น. เริ่มหลุม 10" }]);
  await lookAt(page, "pairing-published");

  await visitor.reload();
  await expect(visitor.locator("[data-start-group]")).toHaveCount(3);
  await expect(visitor.locator('[data-start-group="3"]')).toContainText("07:20 น.");
  await expect(visitor.locator('[data-start-group="3"]')).toContainText("เริ่มหลุม 10");
  await expect(visitor.locator('[data-start-group="3"]')).toContainText("มาลี ฟ. · หญิง");
  // Short names are all that leaves the club, also in what the page carries unseen.
  const html = await visitor.content();
  for (const key of keys) {
    for (const secret of [people[key].last, phoneOf(key), code(key), entries[key].ref, entries[key].token, entries[key].registrationId]) expect(html).not.toContain(secret);
  }
  await visitor.getByLabel("หาชื่อของฉัน").fill(name("chai"));
  await expect(visitor.locator("[data-start-group]")).toHaveCount(1);
  await expect(visitor.locator("mark")).toHaveText("ชัยยศ ข.");
  await visitor.getByLabel("หาชื่อของฉัน").fill("สมหญิง");
  await expect(visitor.getByText("ไม่พบชื่อนี้")).toBeVisible();
  await visitor.getByLabel("หาชื่อของฉัน").fill("");
  await lookAt(visitor, "start-list");
  await onPaper(visitor, "start-list");

  // The entrant's own page says it too, with who they play with.
  await visitor.goto(`/apply/entry/${entries.mali.token}`);
  const own = visitor.locator("#group");
  await expect(own).toContainText("ก๊วนของคุณ");
  await expect(own).toContainText("07:20 น.");
  await expect(own).toContainText("ควรถึงสนามก่อน 06:50 น.");
  await expect(own).toContainText("บุญส่ง ร.");
  await expect(own.getByRole("link", { name: "ดูก๊วนทั้งหมด" })).toHaveAttribute("href", `/events/${eventId}/start-list`);

  // A move after the announcement is on the public list at once.
  await page.setViewportSize({ height: 1500, width: 1280 });
  await chip(page, "mali").click();
  await group(page, 2).getByRole("button", { name: "ย้ายมาก๊วนนี้" }).click();
  await expect(bar(page)).toContainText(`ย้าย ${name("mali")} ไปก๊วน 2 · บันทึกแล้ว`);
  await visitor.goto(`/events/${eventId}/start-list`);
  await expect(visitor.locator('[data-start-group="2"]')).toContainText("มาลี ฟ.");

  await page.locator("#publish").getByRole("button", { name: "แจ้งคนที่ก๊วนเปลี่ยน" }).click();
  await expect(page.getByText("ไม่มีสมาชิกที่ก๊วนหรือเวลาเปลี่ยน")).toBeVisible();
  await page.locator("#publish").getByRole("button", { name: "ซ่อนไว้ก่อน" }).click();
  await page.getByRole("dialog", { name: "ซ่อนหน้าก๊วนไว้ก่อน?" }).getByRole("button", { name: "ซ่อนหน้าก๊วน" }).click();
  await expect(page.getByText("ซ่อนหน้าก๊วนแล้ว")).toBeVisible();
  await visitor.reload();
  await expect(visitor.locator("[data-start-list-closed]")).toBeVisible();
  await visitor.goto(`/apply/entry/${entries.mali.token}`);
  await expect(visitor.getByText(entries.mali.ref, { exact: true })).toBeVisible();
  await expect(visitor.locator("#group")).toHaveCount(0);
  await context.close();
});

test("the tee sheet has every group with the tee each person plays, and fits on A4", async ({ page }) => {
  await openBoard(page);
  await page.getByRole("link", { name: "พิมพ์ใบออกตัว" }).click();
  await expect(page.locator("[data-sheet-group]")).toHaveCount(3);
  const second = page.locator('[data-sheet-group="2"]');
  await expect(second.locator("tr")).toHaveCount(2);
  const mali = second.locator("tr", { hasText: name("mali") });
  await expect(mali).toContainText("หญิง");
  await expect(mali).toContainText("ทีแดง");
  await expect(mali).toContainText("26.0");
  await expect(second.locator("tr", { hasText: name("chai") })).toContainText("ทีขาว");
  await lookAt(page, "tee-sheet");
  await onPaper(page, "tee-sheet");
  await page.getByRole("link", { exact: true, name: "จัดก๊วน" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/events/${eventId}/pairing$`));
});
