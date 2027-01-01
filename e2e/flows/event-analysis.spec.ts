import { type Browser, expect, type Page } from "@playwright/test";
import type pg from "pg";

import { test } from "../support/browser";
import { COURSE, enableEventModules, seedCompetition, seedCourse, seedEntry, seedEvent, seedMember, today } from "../support/events";
import { cleanup, createAdmin, ensureClub, withDb } from "../support/local-db";

/**
 * What the confirmed cards say. Staff see how hard every hole played next to its printed SI, sort the
 * players, open one and put a second beside them, and find a member's rounds together on the member's
 * page. Everybody with the link sees the holes without a name, an entrant their own round. While staff
 * hide the live standings, neither of those two gives the others away. Local database only.
 */

type Round = {
  /** Strokes over par on single holes. */
  over?: Record<number, number>;
  /** The hole they picked up on. */
  pickup?: number;
  /** One over par on every hole up to this SI. */
  toIndex: number;
};

/** Printed as the easiest hole (SI 18); here it cost everybody two strokes over par. */
const SURPRISE = 11;

/** Invented people. บดินทร์ is a member of the club; รัตนา has handed her card in, but nobody has confirmed it. */
const people = {
  anan: { division: "ชาย", first: "อนันต์", last: "ตีตรง", toIndex: 4 }, // 78
  bodin: { division: "ชาย", first: "บดินทร์", last: "ลงหลุม", over: { 9: -1, 13: -1 }, toIndex: 8 }, // 80, two birdies on par 5s
  chat: { division: "ชาย", first: "ชัชวาล", last: "ข้ามน้ำ", toIndex: 12 }, // 86
  decha: { division: "ชาย", first: "เดชา", last: "พ้นทราย", toIndex: 16 }, // 90
  ekachai: { division: "ชาย", first: "เอกชัย", last: "ลมส่ง", pickup: 18, toIndex: 9 }, // no total
  malee: { division: "หญิง", first: "มาลี", last: "วงสวย", toIndex: 14 }, // 88
  pim: { division: "หญิง", first: "พิมพ์ใจ", last: "ชิพนุ่ม", toIndex: 10 }, // 84
  ratana: { division: "หญิง", first: "รัตนา", last: "ขึ้นกรีน", toIndex: 6 },
} satisfies Record<string, Round & { division: string; first: string; last: string }>;

type Key = keyof typeof people;
const keys = Object.keys(people) as Key[];
const fullName = (key: Key) => `${people[key].first} ${people[key].last}`;

let admin: { email: string; password: string };
let clubId = "";
let competitionId = "";
let eventId = "";
let memberId = "";
const entries = {} as Record<Key, { ref: string; registrationId: string; token: string }>;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    await enableEventModules(db, clubId);
    const { courseId, red, white } = await seedCourse(db, clubId);
    eventId = await seedEvent(db, clubId, { courseTeeId: white, dateSql: today, slug: "e2e-analysis" });
    // The ladies play from another tee than the competition's.
    await db.query("update public.events set course_id = $2, division_tees = jsonb_build_object('หญิง', $3::text) where id = $1", [eventId, courseId, red]);
    // Same code and name as the entry below, so that one belongs to the member from the start.
    memberId = await seedMember(db, clubId, { code: "E2E-A-BODIN", first: people.bodin.first, last: people.bodin.last });
    for (const [index, key] of keys.entries()) {
      const { division, first, last } = people[key];
      entries[key] = await seedEntry(db, eventId, { code: `E2E-A-${key.toUpperCase()}`, division, first, last, phone: `08900000${index + 30}` });
    }
    competitionId = await seedCompetition(db, clubId, eventId, { courseTeeId: white, teeName: "ทีขาว" });

    // The member's round of last month: 84.
    const lastMonth = await seedEvent(db, clubId, { dateSql: `${today} - 30`, divisions: [], entryMode: "member", name: "ออกรอบเดือนก่อน E2E", slug: null });
    const played = (
      await db.query<{ id: string }>("insert into public.event_registrations (club_id, event_id, member_id, status) values ($1, $2, $3, 'paid') returning id", [clubId, lastMonth, memberId])
    ).rows[0].id;
    await seedCard(db, await seedCompetition(db, clubId, lastMonth, {}, "published"), played, { toIndex: 10 });
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

/** A card typed by staff and, unless `confirmed` is false, confirmed by them. */
async function seedCard(db: pg.Client, competition: string, registrationId: string, { over = {}, pickup, toIndex }: Round, confirmed = true) {
  const strokes = COURSE.par.map((par, i) => {
    const hole = i + 1;
    if (hole === pickup) return null;
    return par + (over[hole] ?? (hole === SURPRISE ? 2 : Number(COURSE.strokeIndex[i] <= toIndex)));
  });
  const cardId = (
    await db.query<{ id: string }>(
      "insert into public.score_entries (club_id, competition_id, event_registration_id, source, strokes, pickups) values ($1, $2, $3, 'manual', $4, $5) returning id",
      [clubId, competition, registrationId, strokes, COURSE.par.map((_, i) => i + 1 === pickup)],
    )
  ).rows[0].id;
  if (!confirmed) return;
  await db.query("insert into public.verified_scores (club_id, competition_id, event_registration_id, score_entry_id) values ($1, $2, $3, $4)", [clubId, competition, registrationId, cardId]);
}

const changeCompetition = (set: string) => withDb((db) => db.query(`update public.competitions set ${set} where id = $1`, [competitionId]));

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(admin.email);
  await page.locator('form input[name="password"]').fill(admin.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL(/\/admin/);
}

/** Somebody with the link and no account, on a phone. */
async function visitor(browser: Browser) {
  const context = await browser.newContext({ viewport: { height: 812, width: 375 } });
  return { context, page: await context.newPage() };
}

/** Nothing sticks out on the narrowest phone; with E2E_SHOTS also a phone and a desktop picture. */
async function lookAt(page: Page, name: string) {
  await page.setViewportSize({ height: 740, width: 360 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: sideways scrolling at 360 px`).toBeLessThanOrEqual(0);
  for (const [width, height] of [[375, 812], [1280, 900]]) {
    await page.setViewportSize({ height, width });
    if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/${name}-${width}.png` });
  }
}

const analysisPath = () => `/admin/events/${eventId}/analysis`;
const view = (page: Page, name: string) => page.getByRole("navigation", { name: "มุมมอง" }).getByRole("link", { name });
const divisionFilter = (page: Page) => page.getByRole("combobox", { exact: true, name: "ประเภท" });
const count = (page: Page) => page.locator("[data-analysis-count]");
const finding = (page: Page) => page.locator("[data-holes-finding]");
const surprise = "หลุม 11 ยากกว่าที่สนามกำหนด เป็น SI 18 แต่ยากเป็นอันดับ 1";

/** The table's rows from top to bottom. */
async function expectOrder(page: Page, ...order: Key[]) {
  await expect
    .poll(() => page.locator("[data-player-row]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-player-row"))))
    .toEqual(order.map((key) => entries[key].registrationId));
}

test("before a card is confirmed: staff are led to the scores, the public page waits, visitors stay out", async ({ browser, page }) => {
  await signIn(page);
  await page.goto(analysisPath());
  await expect(page.getByRole("heading", { name: "ยังไม่มีการ์ดที่ยืนยันแล้ว" })).toBeVisible();
  await expect(count(page)).toHaveText("คิดจากการ์ดที่ยืนยันแล้ว 0 จาก 8 ใบ");
  await expect(page.getByRole("link", { name: "ไปหน้าสกอร์" })).toHaveAttribute("href", `/admin/events/${eventId}/scoring`);

  const guest = await visitor(browser);
  await guest.page.goto(`/events/${eventId}/stats`);
  await expect(guest.page.locator("[data-stats-closed]")).toHaveText("การ์ดที่ยืนยันแล้วยังน้อย สถิติจะขึ้นเมื่อมีสกอร์มากพอ");
  await guest.page.goto(analysisPath());
  await expect(guest.page).toHaveURL(/\/login/);
  await guest.context.close();
});

test("holes: one sentence, the chart and the 18 holes; a small division is not ranked", async ({ page }) => {
  await withDb(async (db) => {
    for (const key of keys) await seedCard(db, competitionId, entries[key].registrationId, people[key], key !== "ratana");
  });
  await signIn(page);
  await page.goto(analysisPath());
  await expect(count(page)).toHaveText("คิดจากการ์ดที่ยืนยันแล้ว 7 จาก 8 ใบ");
  await expect(finding(page)).toHaveText(surprise);
  await expect(page.locator("[data-hole-bar]")).toHaveCount(18);
  await expect(page.locator("[data-hole-bar]").first()).toHaveAttribute("data-hole-bar", "11");
  await expect(page.locator("[data-hole-row]")).toHaveCount(18);
  // Par, SI, place, average, then how many made birdie, par, bogey, double or worse.
  await expect(page.locator('[data-hole-row="11"]').getByRole("cell")).toHaveText(["3", "18", /1$/, "+2.00", "0", "0", "0", "7"]);
  // เอกชัย picked up on 18: double or worse, and in no average.
  await expect(page.locator('[data-hole-row="18"]').getByRole("cell")).toHaveText(["5", "14", "13", "+0.33", "0", "4", "2", "1"]);
  await expect(page.getByText("พาร์และลำดับความยาก (SI) ของทีขาว")).toBeVisible();
  await lookAt(page, "analysis-holes");

  await divisionFilter(page).selectOption("หญิง");
  await expect(count(page)).toHaveText("คิดจากการ์ดที่ยืนยันแล้ว 2 จาก 3 ใบ");
  await expect(finding(page)).toHaveText("สกอร์ยังน้อย ยังบอกไม่ได้ว่าหลุมไหนยาก");
  await expect(page.locator("[data-hole-bar]")).toHaveCount(0);
  await expect(page.locator('[data-hole-row="11"]').getByRole("cell")).toHaveText(["3", "18", "–", "+2.00", "0", "0", "0", "2"]);
  await expect(page.getByText("พาร์และลำดับความยาก (SI) ของทีแดง")).toBeVisible();
});

test("players: the official order, sorted by any heading, and two of them side by side", async ({ page }) => {
  await signIn(page);
  await page.goto(analysisPath());
  await expect(finding(page)).toBeVisible();
  await view(page, "ผู้เล่น").click();
  // The places are per division: two firsts, two seconds; no total, no place.
  await expectOrder(page, "anan", "pim", "bodin", "malee", "chat", "decha", "ekachai");
  await expect(page.getByRole("columnheader", { exact: true, name: "อันดับ" })).toHaveAttribute("aria-sort", "ascending");
  await lookAt(page, "analysis-players");

  const address = page.url();
  await page.getByRole("button", { exact: true, name: "เบอร์ดี้" }).click();
  await expectOrder(page, "bodin", "anan", "pim", "chat", "malee", "decha", "ekachai");
  const total = page.getByRole("button", { exact: true, name: "รวม" });
  await total.click();
  await expectOrder(page, "anan", "bodin", "pim", "chat", "malee", "decha", "ekachai");
  await total.click();
  await expect(page.getByRole("columnheader", { exact: true, name: "รวม" })).toHaveAttribute("aria-sort", "descending");
  await expectOrder(page, "decha", "malee", "chat", "pim", "bodin", "anan", "ekachai");
  // A phone has a list instead of the headings.
  await page.setViewportSize({ height: 812, width: 375 });
  await page.getByLabel("เรียงตาม").selectOption({ label: "พาร์ 5" });
  await expectOrder(page, "bodin", "anan", "pim", "ekachai", "chat", "malee", "decha");
  expect(page.url()).toBe(address);
  await page.setViewportSize({ height: 900, width: 1280 });

  // A filter keeps the official places.
  await divisionFilter(page).selectOption("ชาย");
  await expect(count(page)).toHaveText("คิดจากการ์ดที่ยืนยันแล้ว 5 จาก 5 ใบ");
  await expect(page.locator(`[data-player-row="${entries.bodin.registrationId}"]`).getByRole("cell").first()).toHaveText("2");
  await page.getByRole("link", { name: fullName("bodin") }).click();

  await expect(page.getByRole("heading", { level: 2, name: fullName("bodin") })).toBeVisible();
  await expect(page.getByText("อันดับ 2 · ชาย", { exact: true })).toBeVisible();
  await expect(page.locator('[data-notes="0"]')).toContainText("หลุมพาร์ 5 ดีกว่าค่าเฉลี่ย 0.6 สโตรกต่อหลุม");
  await expect(page.locator('[data-notes="0"]')).toContainText("ดีกว่าคนอื่นมากที่สุดที่หลุม 13, 9 และ 6");
  await expect(page.getByRole("row", { name: /เบอร์ดี้หรือดีกว่า/ }).getByRole("cell")).toHaveText(["2", "0.4"]);
  await expect(page.locator('[data-gain-hole="13"]')).toHaveAttribute("aria-label", `หลุม 13: ${fullName("bodin")} ดีกว่าเฉลี่ย 1.20`);
  await expect(page.locator("[data-round-hole]")).toHaveCount(18);
  await lookAt(page, "analysis-round");

  await page.getByRole("combobox", { name: "เทียบกับผู้เล่นอีกคน" }).selectOption({ label: `1 ${fullName("anan")} (78)` });
  await expect(page.locator("[data-duel]")).toHaveText(`${fullName("bodin")} ดีกว่า 2 หลุม · เท่ากัน 12 หลุม · ${fullName("anan")} ดีกว่า 4 หลุม`);
  await expect(page.locator('[data-notes="1"]')).toContainText(fullName("anan"));
  await lookAt(page, "analysis-compare");

  await page.getByRole("link", { name: "ผู้เล่นทั้งหมด" }).click();
  await expectOrder(page, "anan", "bodin", "chat", "decha", "ekachai");
  await page.goto(`${analysisPath()}?view=players&player=${entries.ratana.registrationId}`);
  await expect(page.getByText("ผู้เล่นคนนี้ยังไม่มีการ์ดที่ยืนยันแล้ว เลือกจากรายชื่อด้านล่าง")).toBeVisible();
});

test("a member's rounds stand together on the page staff open for them", async ({ page }) => {
  await signIn(page);
  await page.goto(`/admin/members/${memberId}`);
  const profile = page.locator("#scoring-profile");
  await expect(profile).toContainText("จากการ์ดที่ยืนยันแล้ว 2 รอบ");
  // +8 today and +12 last month.
  await expect(profile).toContainText("+10.0");
  await expect(profile).toContainText("รอบละ 82.0 สโตรก");
  await expect(profile).toContainText("80 สโตรก · คัดตัวนักกีฬา E2E");
  await expect(profile.getByRole("heading", { name: "เทียบพาร์ 2 รอบล่าสุด" })).toBeVisible();
  await profile.locator("summary").click();
  await expect(profile.getByRole("listitem")).toHaveText([/^คัดตัวนักกีฬา E2E.*80 \(\+8\)$/, /^ออกรอบเดือนก่อน E2E.*84 \(\+12\)$/]);
  if (process.env.E2E_SHOTS) await profile.screenshot({ path: `${process.env.E2E_SHOTS}/analysis-profile-1280.png` });
});

test("everybody with the link sees the holes without a name; an entrant their own round", async ({ browser }) => {
  const { context, page } = await visitor(browser);
  await page.goto(`/events/${eventId}/stats`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("สถิติรายหลุม คัดตัวนักกีฬา E2E");
  await expect(page.locator("[data-stats-count]")).toHaveText("คิดจากการ์ดที่ยืนยันแล้ว 7 จาก 8 ใบ");
  await expect(finding(page)).toHaveText(surprise);
  await expect(page.locator("[data-hole-row]")).toHaveCount(18);
  const html = await page.content();
  for (const { first } of Object.values(people)) expect(html).not.toContain(first);
  await lookAt(page, "stats");

  await page.goto(`/apply/entry/${entries.bodin.token}`);
  const own = page.locator("#analysis");
  await expect(own).toContainText("เทียบกับค่าเฉลี่ยของการ์ดที่ยืนยันแล้ว 5 ใบ ประเภทชาย");
  await expect(own).toContainText("80 (+8)");
  await expect(own).toContainText("ดีกว่าคนอื่นมากที่สุดที่หลุม 13, 9 และ 6");
  await expect(own.locator("[data-gain-hole]")).toHaveCount(18);
  for (const key of keys.filter((name) => name !== "bodin")) await expect(own).not.toContainText(people[key].first);
  await page.setViewportSize({ height: 812, width: 375 });
  await own.locator("summary").click();
  await expect(own.locator('[data-round-hole="9"]')).toBeVisible();
  if (process.env.E2E_SHOTS) await own.screenshot({ path: `${process.env.E2E_SHOTS}/analysis-own-375.png` });

  await page.goto(`/apply/entry/${entries.ekachai.token}`);
  await expect(own).toContainText("เก็บลูกที่หลุม 18");
  // Handed in but not confirmed: nothing to analyse yet.
  await page.goto(`/apply/entry/${entries.ratana.token}`);
  await expect(page.locator("[data-entry-ref]")).toHaveText(entries.ratana.ref);
  await expect(own).toHaveCount(0);
  await context.close();
});

test("standings kept hidden: the public page and the entrant say nothing about the others until the result is out", async ({ browser }) => {
  await changeCompetition("live_board_hidden = true");
  const { context, page } = await visitor(browser);
  await page.goto(`/events/${eventId}/stats`);
  await expect(page.locator("[data-stats-closed]")).toHaveText("ผู้จัดปิดผลสดไว้ รอลุ้นตอนประกาศผล");
  await expect(page.locator("[data-hole-row]")).toHaveCount(0);
  await page.goto(`/apply/entry/${entries.bodin.token}`);
  await expect(page.locator("#analysis")).toContainText("เทียบกับผู้เล่นคนอื่นได้หลังประกาศผล");
  await expect(page.locator("#analysis")).toContainText("80 (+8)");
  await expect(page.locator("[data-gain-hole]")).toHaveCount(0);

  await changeCompetition("status = 'published', published_at = now(), published_version = 1");
  await page.goto(`/events/${eventId}/stats`);
  await expect(finding(page)).toHaveText(surprise);
  await context.close();
});
