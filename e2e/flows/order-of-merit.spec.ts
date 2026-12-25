import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, createLogin, ensureClub, withDb } from "../support/local-db";

/**
 * Order of Merit: two published competitions this year (one with a guest winner); staff see the
 * season standings, make one event count double, set best-of and open the standings to members;
 * a member then finds them from the member page. Local database only.
 */

type Login = { email: string; id: string; password: string };

let admin: { email: string; password: string };
let playerA: Login;
let playerB: Login;
const members: Record<"a" | "b" | "c", string> = { a: "", b: "", c: "" };
const competitions: string[] = [];
const year = Number(new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 4));
const shots = process.env.E2E_SHOTS;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    playerA = await createLogin("merit-a");
    playerB = await createLogin("merit-b");
    await db.query(
      "insert into public.club_modules (club_id, module_key, enabled) values ($1, 'events', true), ($1, 'scores', true) on conflict (club_id, module_key) do update set enabled = true",
      [clubId],
    );
    for (const [key, login, first, last] of [
      ["a", playerA, "สมศักดิ์", "ตีไกล"],
      ["b", playerB, "บุญมี", "พัตต์แม่น"],
      ["c", null, "ชาตรี", "สะสมแต้ม"],
    ] as const) {
      if (login) await db.query("insert into public.profiles (id, display_name, phone) values ($1, $2, '0812345678') on conflict (id) do nothing", [login.id, `${first} ${last}`]);
      members[key] = (
        await db.query<{ id: string }>(
          `insert into public.members (club_id, user_id, first_name, last_name, full_name, email, phone, status)
           values ($1, $2, $3, $4, $5, $6, '0812345678', 'active') returning id`,
          [clubId, login?.id ?? null, first, last, `${first} ${last}`, login?.email ?? null],
        )
      ).rows[0].id;
    }

    // [member key or guest, overall rank (null = no return)]
    const plan: { date: string; name: string; rows: ["a" | "b" | "c" | null, number | null][] }[] = [
      { date: `${year}-01-15`, name: "ออกรอบสะสมแต้ม มกราคม", rows: [[null, 1], ["a", 2], ["b", 3], ["c", null]] },
      { date: `${year}-02-15`, name: "ออกรอบสะสมแต้ม กุมภาพันธ์", rows: [["b", 1], ["c", 2], ["a", 3]] },
    ];
    for (const item of plan) {
      const eventId = (
        await db.query<{ id: string }>("insert into public.events (club_id, name, event_date, status) values ($1, $2, $3, 'completed') returning id", [clubId, item.name, item.date])
      ).rows[0].id;
      const overall = [];
      for (const [key, rank] of item.rows) {
        const reg = (
          await db.query<{ id: string }>(
            "insert into public.event_registrations (club_id, event_id, member_id, guest_name, registration_type, status) values ($1, $2, $3, $4, $5, 'paid') returning id",
            [clubId, eventId, key ? members[key] : null, key ? null : "แขกรับเชิญ", key ? "single" : "guest"],
          )
        ).rows[0].id;
        overall.push({ flight: "", flightRank: null, id: reg, name: key ?? "แขก", rank });
      }
      const competitionId = (
        await db.query<{ id: string }>(
          `insert into public.competitions (club_id, event_id, name, rules, status, published_version)
           values ($1, $2, $3, '{"format": "stroke_gross", "handicapSource": "none"}', 'published', 1) returning id`,
          [clubId, eventId, item.name],
        )
      ).rows[0].id;
      competitions.push(competitionId);
      await db.query(
        "insert into public.leaderboard_snapshots (club_id, competition_id, version, rule_version, rows) values ($1, $2, 1, 1, $3)",
        [clubId, competitionId, JSON.stringify({ flights: [], overall })],
      );
    }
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

async function standings(page: Page) {
  const rows = page.locator("[data-merit-row]");
  const count = await rows.count();
  const out: [string, string][] = [];
  for (let i = 0; i < count; i += 1) {
    const row = rows.nth(i);
    out.push([(await row.getAttribute("data-merit-row")) ?? "", (await row.locator("[data-merit-total]").textContent()) ?? ""]);
  }
  return out;
}

test("staff see the season standings, guests left out", async ({ page }) => {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto("/admin/events");
  await page.getByRole("link", { name: "อันดับสะสม" }).click();
  await expect(page).toHaveURL(/\/admin\/events\/merit/);
  await expect(page.getByRole("heading", { name: `อันดับสะสม ปี ${year + 543}` })).toBeVisible();
  // Jan: guest won, so A is 1st among members (25 + 1), B 2nd (20 + 1), C no return (1).
  // Feb: B 26, C 21, A 17.
  expect(await standings(page)).toEqual([
    [members.b, "47"],
    [members.a, "43"],
    [members.c, "22"],
  ]);
  const rowA = page.locator(`[data-merit-row="${members.a}"]`);
  await rowA.locator("summary").click();
  await expect(rowA.locator("[data-merit-breakdown]")).toContainText("ออกรอบสะสมแต้ม มกราคม");
  await expect(rowA.locator("[data-merit-breakdown]")).toContainText("อันดับ 1");
  if (shots) await page.screenshot({ fullPage: true, path: `${shots}/merit-staff.png` });
});

test("a major counts double", async ({ page }) => {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/events/merit?year=${year}`);
  const events = page.locator("#events");
  await events.getByLabel("การนับคะแนน ออกรอบสะสมแต้ม กุมภาพันธ์").selectOption("2");
  await events.getByRole("button", { name: "บันทึกการนับคะแนน" }).click();
  await expect(page.getByText("บันทึกการนับคะแนนของแต่ละรายการแล้ว")).toBeVisible();
  // Feb x2 on position points only: B 21 + 51, A 26 + 33, C 1 + 41.
  expect(await standings(page)).toEqual([
    [members.b, "72"],
    [members.a, "59"],
    [members.c, "42"],
  ]);
  const weight = await withDb(async (db) => (await db.query<{ merit_weight: string }>("select merit_weight from public.competitions where id = $1", [competitions[1]])).rows[0]);
  expect(Number(weight.merit_weight)).toBe(2);
});

test("a wrong points table is refused", async ({ page }) => {
  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/events/merit?year=${year}`);
  const settings = page.locator("#settings");
  await settings.getByLabel(/คะแนนตามอันดับ/).fill("10, 20");
  await settings.getByRole("button", { name: "บันทึกกติกา" }).click();
  await expect(page.getByText(/ตารางคะแนนไม่ถูกต้อง/)).toBeVisible();
});

test("members see the standings once staff open them", async ({ browser, page }) => {
  const context = await browser.newContext({ viewport: { height: 812, width: 375 } });
  const member = await context.newPage();
  await signIn(member, playerA);
  await expect(member).toHaveURL(/\/member/);
  await expect(member.locator("[data-merit-link]")).toHaveCount(0);
  await member.goto("/member/merit");
  await expect(member.locator("[data-merit-closed]")).toContainText("ยังไม่เปิดอันดับสะสม");

  await signIn(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/events/merit?year=${year}`);
  const settings = page.locator("#settings");
  await settings.getByLabel(/นับเฉพาะนัดที่ดีที่สุด/).fill("1");
  await settings.getByLabel(/ให้สมาชิกเห็นอันดับสะสม/).check();
  await settings.getByRole("button", { name: "บันทึกกติกา" }).click();
  await expect(page.getByText("บันทึกกติกาคะแนนแล้ว")).toBeVisible();
  // Best one event: B 51 (Feb), C 41 (Feb), A 33 (Feb x2 beats Jan 26).
  expect(await standings(page)).toEqual([
    [members.b, "51"],
    [members.c, "41"],
    [members.a, "33"],
  ]);

  await member.goto("/member");
  const link = member.locator("[data-merit-link]");
  await expect(link).toContainText("อันดับสะสมประจำปี");
  await link.click();
  await expect(member).toHaveURL(/\/member\/merit/);
  await expect(member.locator("[data-merit-mine]")).toContainText("อันดับของคุณ");
  await expect(member.locator("[data-merit-mine]")).toContainText("33");
  const mine = member.locator(`[data-merit-row="${members.a}"]`);
  await expect(mine).toContainText("(คุณ)");
  await expect(mine).toContainText("สมศักดิ์ ต.");
  await expect(member.getByText("บุญมี พัตต์แม่น")).toHaveCount(0);
  await mine.locator("summary").click();
  await expect(mine.locator("[data-merit-breakdown] .line-through").first()).toBeVisible();
  if (shots) await member.screenshot({ fullPage: true, path: `${shots}/merit-member-375.png` });
  await context.close();
});
