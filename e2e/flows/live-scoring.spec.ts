import { type Browser, expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";

/**
 * Group scoring and the live leaderboard: staff switch it on; a player keeps score for their
 * group on a phone (the group starts on hole 10), also with no signal for a while; the public
 * leaderboard shows the standings as they are played; a card is handed in, confirmed by the player
 * and by a group-mate as marker; staff can hide the live standings. Local database only.
 */

type Login = { email: string; id: string; password: string };

let admin: { email: string; password: string };
let playerA: Login;
let playerB: Login;
let playerC: Login;
let eventId = "";
const regs: Record<"a" | "b" | "c", string> = { a: "", b: "", c: "" };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    playerA = await createLogin("live-a");
    playerB = await createLogin("live-b");
    playerC = await createLogin("live-c");
    await db.query(
      "insert into public.club_modules (club_id, module_key, enabled) values ($1, 'events', true), ($1, 'scores', true) on conflict (club_id, module_key) do update set enabled = true",
      [clubId],
    );
    const members: Record<"a" | "b" | "c", string> = { a: "", b: "", c: "" };
    for (const [key, login, first, last] of [
      ["a", playerA, "สมศักดิ์", "ตีไกล"],
      ["b", playerB, "บุญมี", "พัตต์แม่น"],
      ["c", playerC, "ชาตรี", "ก๊วนอื่น"],
    ] as const) {
      await db.query("insert into public.profiles (id, display_name, phone) values ($1, $2, '0812345678') on conflict (id) do nothing", [login.id, `${first} ${last}`]);
      members[key] = (
        await db.query<{ id: string }>(
          `insert into public.members (club_id, user_id, first_name, last_name, full_name, email, phone, status)
           values ($1, $2, $3, $4, $5, $6, '0812345678', 'active') returning id`,
          [clubId, login.id, first, last, `${first} ${last}`, login.email],
        )
      ).rows[0].id;
    }
    eventId = (
      await db.query<{ id: string }>(
        "insert into public.events (club_id, name, event_date, status) values ($1, 'ออกรอบทดสอบสกอร์สด', (now() at time zone 'Asia/Bangkok')::date, 'open') returning id",
        [clubId],
      )
    ).rows[0].id;
    const group1 = (
      await db.query<{ id: string }>("insert into public.event_pairing_groups (club_id, event_id, group_no, start_hole) values ($1, $2, 1, 10) returning id", [clubId, eventId])
    ).rows[0].id;
    const group2 = (
      await db.query<{ id: string }>("insert into public.event_pairing_groups (club_id, event_id, group_no, start_hole) values ($1, $2, 2, 1) returning id", [clubId, eventId])
    ).rows[0].id;
    for (const [key, group] of [["a", group1], ["b", group1], ["c", group2]] as const) {
      regs[key] = (
        await db.query<{ id: string }>(
          "insert into public.event_registrations (club_id, event_id, member_id, status, pairing_group_id) values ($1, $2, $3, 'paid', $4) returning id",
          [clubId, eventId, members[key], group],
        )
      ).rows[0].id;
    }
    await db.query(
      `insert into public.competitions (club_id, event_id, name, rules, status)
       values ($1, $2, 'ออกรอบทดสอบสกอร์สด', '{"format": "stroke_gross", "handicapSource": "none"}', 'scoring')`,
      [clubId, eventId],
    );
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

async function signIn(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(who.email);
  await page.locator('form input[name="password"]').fill(who.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
}

async function phone(browser: Browser) {
  const context = await browser.newContext({ viewport: { height: 812, width: 375 } });
  return { context, page: await context.newPage() };
}

const working = (registrationId: string) =>
  withDb(async (db) =>
    (await db.query<{ pickups: boolean[]; strokes: (number | null)[]; submitted_entry_id: string | null }>(
      "select strokes, pickups, submitted_entry_id from public.live_score_cards where event_registration_id = $1",
      [registrationId],
    )).rows[0],
  );

test("staff switch group scoring on", async ({ page }) => {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/events/${eventId}/scoring`);
  const panel = page.locator("#live");
  await expect(panel).toContainText("ให้ก๊วนกรอกสกอร์เองและผลสด");
  await panel.getByLabel(/ให้ก๊วนกรอกสกอร์เอง/).check();
  await panel.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
  await expect(page.getByText("บันทึกการตั้งค่ากรอกสกอร์ก๊วนแล้ว")).toBeVisible();
  const flags = await withDb(async (db) => (await db.query<{ player_scoring: boolean }>("select player_scoring from public.competitions where event_id = $1", [eventId])).rows[0]);
  expect(flags.player_scoring).toBe(true);
});

test("a player keeps score for their group from hole 10, and the live board shows it", async ({ browser }) => {
  const { context, page } = await phone(browser);
  await signIn(page, playerA);
  await expect(page).toHaveURL(/\/member/);
  const prompt = page.locator("[data-live-prompt]");
  await expect(prompt).toContainText("กรอกสกอร์ก๊วนได้แล้ว");
  await prompt.getByRole("link", { name: "กรอกสกอร์ก๊วน" }).click();
  await expect(page).toHaveURL(/\/member\/scoring/);

  await expect(page.getByRole("heading", { name: "หลุม 10" })).toBeVisible();
  await expect(page.locator("[data-live-player]")).toHaveCount(2);
  await expect(page.getByText("ชาตรี ก๊วนอื่น")).toHaveCount(0);
  const rowA = page.locator(`[data-live-player="${regs.a}"]`);
  const rowB = page.locator(`[data-live-player="${regs.b}"]`);
  await expect(rowA).toContainText("(คุณ)");

  // Hole 10 is a par 4: A taps "par", B goes one over.
  await rowA.getByRole("button", { name: /ใส่พาร์ 4/ }).click();
  await rowB.getByRole("button", { name: /เพิ่ม สกอร์/ }).click();
  await rowB.getByRole("button", { name: /เพิ่ม สกอร์/ }).click();
  await expect(rowB.locator("[data-live-strokes]")).toHaveText("5");
  await expect(rowB.locator("[data-live-running]")).toHaveText("เทียบพาร์ +1 · 1 หลุม");
  await expect(page.locator('[data-live-save="saved"]')).toHaveText("บันทึกทุกหลุมแล้ว");
  expect((await working(regs.a)).strokes[9]).toBe(4);
  expect((await working(regs.b)).strokes[9]).toBe(5);

  // Next hole follows the group's order: 11.
  await page.getByRole("button", { name: "หลุม 11" }).last().click();
  await expect(page.getByRole("heading", { name: "หลุม 11" })).toBeVisible();
  if (process.env.E2E_SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/live-scorer-375.png` });

  const board = await context.newPage();
  await board.goto(`/events/${eventId}/leaderboard`);
  await expect(board.getByText("ผลสด ยังไม่เป็นทางการ")).toBeVisible();
  const liveA = board.locator(`[data-live-row="${regs.a}"]`);
  await expect(liveA).toContainText("สมศักดิ์ ต.");
  await expect(liveA.locator("[data-live-value]")).toHaveText("E");
  await expect(liveA).toContainText("เล่นแล้ว 1 หลุม");
  await expect(board.locator(`[data-live-row="${regs.b}"] [data-live-value]`)).toHaveText("+1");
  await expect(board.locator(`[data-live-row="${regs.c}"]`)).toContainText("ยังไม่เริ่ม");
  await expect(board.locator("[data-live-row]").first()).toHaveAttribute("data-live-row", regs.a);
  if (process.env.E2E_SHOTS) await board.screenshot({ fullPage: true, path: `${process.env.E2E_SHOTS}/live-board-375.png` });
  await context.close();
});

test("no signal: the hole waits on the phone and goes when the signal is back", async ({ browser }) => {
  const { context, page } = await phone(browser);
  await signIn(page, playerA);
  await expect(page).toHaveURL(/\/member/);
  await page.goto("/member/scoring");
  // Hole 10 is filled for both, so the page opens on 11 (par 4).
  await expect(page.getByRole("heading", { name: "หลุม 11" })).toBeVisible();
  await context.setOffline(true);
  await page.locator(`[data-live-player="${regs.a}"]`).getByRole("button", { name: /ลด สกอร์/ }).click();
  await expect(page.locator('[data-live-save="offline"]')).toContainText("ยังไม่ได้ส่ง 1 รายการ", { timeout: 15000 });
  expect((await working(regs.a)).strokes[10]).toBeNull();
  await context.setOffline(false);
  await expect(page.locator('[data-live-save="saved"]')).toBeVisible({ timeout: 25000 });
  expect((await working(regs.a)).strokes[10]).toBe(3);
  await context.close();
});

test("hand in, the player confirms, a group-mate confirms as marker", async ({ browser }) => {
  // The rest of A's round, as if typed hole by hole (holes 1-9 and 12-18; hole 18 picked up).
  await withDb(async (db) => {
    await db.query(
      `update public.live_score_cards
       set strokes = array[4,4,3,5,4,4,3,4,5, 4,3,3,5,4,4,3,4,null]::smallint[],
           pickups = array_fill(false, array[17]) || array[true]
       where event_registration_id = $1`,
      [regs.a],
    );
  });
  const a = await phone(browser);
  await signIn(a.page, playerA);
  await expect(a.page).toHaveURL(/\/member/);
  await a.page.goto("/member/scoring");
  const cardA = a.page.locator(`[data-live-card="${regs.a}"]`);
  await expect(cardA.locator("[data-live-card-state]")).toHaveText("ครบ 18 หลุม พร้อมส่ง");
  const cardB = a.page.locator(`[data-live-card="${regs.b}"]`);
  await expect(cardB.locator("[data-live-card-state]")).toHaveText("ยังขาด 17 หลุม");
  await expect(cardB.getByRole("button", { name: "ส่งการ์ด" })).toBeDisabled();

  await cardA.getByRole("button", { name: "ส่งการ์ด" }).click();
  await expect(a.page.getByText("ส่งการ์ดแล้ว ต่อไปให้เจ้าของการ์ดยืนยัน")).toBeVisible();
  await a.page.locator(`[data-live-card="${regs.a}"]`).getByRole("button", { name: "ยืนยันการ์ดของฉัน" }).click();
  await expect(a.page.getByText("ยืนยันการ์ดของคุณแล้ว")).toBeVisible();
  await expect(a.page.locator(`[data-live-card="${regs.a}"]`)).toContainText("รอคนในก๊วนยืนยันในฐานะ marker");
  if (process.env.E2E_SHOTS) await a.page.locator(`[data-live-card="${regs.a}"]`).screenshot({ path: `${process.env.E2E_SHOTS}/live-card-375.png` });
  await a.context.close();

  const b = await phone(browser);
  await signIn(b.page, playerB);
  await expect(b.page).toHaveURL(/\/member/);
  await b.page.goto("/member/scoring");
  await b.page.locator(`[data-live-card="${regs.a}"]`).getByRole("button", { name: "ยืนยันในฐานะ marker" }).click();
  await expect(b.page.getByText("ยืนยันครบแล้ว การ์ดนี้นับเป็นผลการแข่ง")).toBeVisible();
  await expect(b.page.locator(`[data-live-card="${regs.a}"] [data-live-card-state]`)).toHaveText("ยืนยันแล้ว");
  await expect(b.page.locator(`[data-live-player="${regs.a}"]`)).toContainText("การ์ดยืนยันแล้ว");

  const entry = await withDb(async (db) =>
    (await db.query<{ source: string; verified: boolean }>(
      `select e.source, exists (select 1 from public.verified_scores v where v.score_entry_id = e.id) as verified
       from public.score_entries e where e.event_registration_id = $1 order by e.created_at desc limit 1`,
      [regs.a],
    )).rows[0],
  );
  expect(entry).toEqual({ source: "live", verified: true });

  await b.page.goto(`/events/${eventId}/leaderboard`);
  const liveA = b.page.locator(`[data-live-row="${regs.a}"]`);
  await expect(liveA).toContainText("ยืนยันแล้ว");
  // A picked up hole 18: no total in stroke play, listed after the players with a score.
  await expect(liveA.locator("[data-live-value]")).toHaveText("–");
  await expect(b.page.locator("[data-live-row]").first()).toHaveAttribute("data-live-row", regs.b);
  await b.context.close();
});

test("staff see the group's progress and can hide the live standings", async ({ page, browser }) => {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/events/${eventId}/scoring`);
  // The group keeps the score, so the cards nobody waits for are folded.
  for (const block of ["open", "confirmed"]) await page.locator(`[data-card-block="${block}"] summary`).click();
  await expect(page.locator(`#card-${regs.b} [data-live-note]`)).toHaveText("ก๊วนกรอกแล้ว 1/18 หลุม");
  await expect(page.locator(`#card-${regs.a}`)).toContainText("ก๊วนกรอก");
  if (process.env.E2E_SHOTS) await page.locator("#live").screenshot({ path: `${process.env.E2E_SHOTS}/live-staff-panel.png` });
  await page.locator("#live").getByLabel(/ซ่อนผลสดจนกว่าจะประกาศผล/).check();
  await page.locator("#live").getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
  await expect(page.getByText("บันทึกการตั้งค่ากรอกสกอร์ก๊วนแล้ว")).toBeVisible();

  const visitor = await browser.newContext();
  const board = await visitor.newPage();
  await board.goto(`/events/${eventId}/leaderboard`);
  await expect(board.locator("[data-live-hidden]")).toHaveText("ผู้จัดปิดผลสดไว้ รอลุ้นตอนประกาศผล");
  await expect(board.locator("[data-live-row]")).toHaveCount(0);
  await visitor.close();

  await page.locator("#live").getByLabel(/ให้ก๊วนกรอกสกอร์เอง/).uncheck();
  await page.locator("#live").getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
  await expect(page.getByText("บันทึกการตั้งค่ากรอกสกอร์ก๊วนแล้ว")).toBeVisible();
});

test("switched off: the member page shows nothing to score", async ({ browser }) => {
  const { context, page } = await phone(browser);
  await signIn(page, playerB);
  await expect(page).toHaveURL(/\/member/);
  await expect(page.locator("[data-live-prompt]")).toHaveCount(0);
  await page.goto("/member/scoring");
  await expect(page.locator("[data-live-empty]")).toContainText("ตอนนี้ยังไม่มีการแข่งที่เปิดให้ก๊วนกรอกสกอร์");
  await context.close();
});
