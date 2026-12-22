import { expect, type Page, test } from "@playwright/test";

import { cleanup, createAdmin, ensureClub, withDb } from "../support/local-db";
import { pickDate, pickTime } from "../support/pickers";

/**
 * /admin/lessons layout: each tab has its own "+ เพิ่ม…" button at the top of its list, the add
 * form opens in a side panel, a refused save keeps the panel open next to the error, and a save
 * closes it. Rounds: one from an empty calendar cell, an edit from its panel, and a repeated schedule
 * from the generator with a skipped date and a clash. Local database only (see e2e/support/local-env.ts).
 */

let admin: { email: string; password: string };
let clubId: string;
/** A Monday at least a week ahead: the week the round tests work in. */
let monday: string;

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const rounds = () =>
  withDb(
    async (db) =>
      (
        await db.query<{ day: string; ends: string; starts: string; title: string }>(
          `select to_char(s.lesson_date, 'YYYY-MM-DD') as day, to_char(s.start_time, 'HH24:MI') as starts, to_char(s.end_time, 'HH24:MI') as ends, s.title
           from public.lesson_slots s join public.clubs c on c.id = s.club_id where c.short_name = 'E2E' order by s.lesson_date, s.start_time`,
        )
      ).rows,
  );

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    monday = (await db.query<{ day: string }>("select to_char(date_trunc('week', (now() at time zone 'Asia/Bangkok')) + interval '14 days', 'YYYY-MM-DD') as day")).rows[0].day;
  });
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(admin.email);
  await page.locator('form input[name="password"]').fill(admin.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL(/\/admin/);
}

test("each tab offers its own add button; courses and packages are separate tabs", async ({ page }) => {
  await signIn(page);

  // The page header's button: "สร้างรอบเรียน" on the calendar only.
  const headerCreate = page.locator("main header").getByRole("link", { name: "สร้างรอบเรียน" });
  await page.goto("/admin/lessons");
  await expect(headerCreate).toBeVisible();

  await page.goto("/admin/lessons?tab=courses");
  await expect(page.getByRole("button", { name: "เพิ่มคอร์ส" })).toBeVisible();
  await expect(headerCreate).toHaveCount(0);
  await expect(page.getByRole("button", { name: "เพิ่มแพ็กเกจ" })).toHaveCount(0);

  await page.goto("/admin/lessons?tab=packages");
  await expect(page.getByRole("button", { name: "เพิ่มแพ็กเกจ" })).toBeVisible();
  await expect(page.getByRole("button", { name: "เพิ่มคอร์ส" })).toHaveCount(0);

  await page.goto("/admin/lessons?tab=coaches");
  // Instructors come from the member list only.
  await expect(page.getByRole("button", { name: "เพิ่มผู้สอน" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "ไปที่รายชื่อสมาชิก" })).toBeVisible();
  await expect(page.getByRole("button", { name: "เพิ่มสถานที่" })).toBeVisible();
});

test("staff close and open course booking for members on the courses page; the calendar is not marked closed", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/lessons?tab=courses");
  const menu = (name: string) => page.locator("aside, nav").getByRole("link", { name }).first();
  const section = page.locator("#member-booking");
  for (const [from, to, confirm] of [["เปิดอยู่", "ปิดอยู่", "ปิดเมนูนี้"], ["ปิดอยู่", "เปิดอยู่", "เปิดเมนูนี้"]]) {
    await expect(section).toContainText(from);
    await section.getByRole("switch").click();
    await page.getByRole("button", { name: confirm }).click();
    await expect(section).toContainText(to);
    await expect(page).toHaveURL(/tab=courses/);
    if (to === "ปิดอยู่") {
      await expect(menu("คอร์สและแพ็กเกจ")).toContainText("ปิดสำหรับสมาชิก");
      await expect(menu("ปฏิทินและเช็กชื่อ")).not.toContainText("ปิดสำหรับสมาชิก");
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/member-booking-1280.png` });
    }
  }
});

test("adding a course: a refused save keeps the panel open, a save closes it and lists the course", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/lessons?tab=courses");
  const addCourse = page.getByRole("button", { name: "เพิ่มคอร์ส" });
  const panel = page.getByRole("dialog", { name: "เพิ่มคอร์สเรียน" });
  const save = panel.getByRole("button", { name: "บันทึกคอร์ส" });

  await addCourse.click();
  await expect(panel).toBeVisible();
  // Spaces pass the browser's "required" check; the server refuses an empty name.
  await panel.locator('input[name="name"]').fill("   ");
  await Promise.all([page.waitForURL(/status=program-missing/), save.click()]);
  await expect(page.getByText("กรุณากรอกชื่อคอร์สเรียน")).toBeVisible();
  await expect(panel).toBeVisible();

  await panel.locator('input[name="name"]').fill("E2E คอร์สแรก");
  await Promise.all([page.waitForURL(/status=program-created/), save.click()]);
  await expect(panel).toBeHidden();
  await expect(page.locator("summary", { hasText: "E2E คอร์สแรก" })).toBeVisible();

  // A second course right away: the URL status is the same as before, the panel still closes.
  await addCourse.click();
  await panel.locator('input[name="name"]').fill("E2E คอร์สที่สอง");
  await save.click();
  await expect(page.locator("summary", { hasText: "E2E คอร์สที่สอง" })).toBeVisible();
  await expect(panel).toBeHidden();
});

test("instructors and venues: the edit form opens only from แก้ไข and folds after a save", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/lessons?tab=coaches");
  const openRows = page.locator("details[id^='coach-'][open], details[id^='venue-'][open]");

  for (const item of [
    // An instructor row from before, without a member behind it: still has its own name.
    { add: null, field: "fullName", kind: "coach", save: "", saved: "บันทึกผู้สอนแล้ว", refused: "กรุณากรอกชื่อผู้สอน" },
    { add: "เพิ่มสถานที่", field: "name", kind: "venue", save: "บันทึกสถานที่", saved: "บันทึกสถานที่แล้ว", refused: "กรุณากรอกชื่อสถานที่" },
  ]) {
    const name = `E2E ${item.kind}`;
    const row = page.locator(`details[id^="${item.kind}-"]`, { hasText: name });
    if (item.add) {
      await page.getByRole("button", { name: item.add }).click();
      const drawer = page.getByRole("dialog", { name: item.add });
      await drawer.locator(`input[name="${item.field}"]`).fill(name);
      await Promise.all([page.waitForURL(new RegExp(`status=${item.kind}-created`)), drawer.getByRole("button", { name: item.save }).click()]);
      await expect(drawer).toBeHidden();
    } else {
      await withDb((db) => db.query("insert into public.lesson_coaches (club_id, full_name) values ($1, $2)", [clubId, name]));
      await page.reload();
    }
    await expect(row).toHaveCount(1);

    // Two saves in a row: the second answer has the same address as the first.
    for (const next of [`${name} หนึ่ง`, `${name} สอง`]) {
      await row.locator("summary").first().click();
      await row.locator(`input[name="${item.field}"]`).fill(next);
      await row.getByRole("button", { name: "บันทึกการแก้ไข" }).click();
      await expect(row.locator("summary").first()).toContainText(next);
      await expect(page.getByText(item.saved)).toBeVisible();
      await page.waitForTimeout(500); // long enough for the address bar's "#…" to have had its say
      await expect(openRows).toHaveCount(0);
      await expect(row.locator("summary").first()).toBeInViewport();
    }

    // Refused (only spaces): the form stays open next to the reason.
    await row.locator("summary").first().click();
    await row.locator(`input[name="${item.field}"]`).fill("   ");
    await row.getByRole("button", { name: "บันทึกการแก้ไข" }).click();
    // The banner takes ?status= out of the address bar as soon as it shows, so look at the banner.
    await expect(page.getByText(item.refused)).toBeVisible();
    await expect(row.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeVisible();
    await expect(openRows).toHaveCount(1);
    await row.locator("summary").first().click();
  }
});

test("a tap on an empty calendar cell adds a round at that day and time; its panel edits it", async ({ page }) => {
  await signIn(page);
  const tuesday = addDays(monday, 1);
  await page.goto(`/admin/lessons?date=${monday}`);
  // The calendar refreshes itself: one that is under way must not close the form just opened.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.locator(`button[data-add-slot="${tuesday}T17:00"]`).click();
  const add = page.getByRole("dialog", { name: "เพิ่มรอบเรียน" });
  await page.waitForTimeout(2_000);
  await expect(add).toBeVisible();
  await expect(add.getByRole("button", { name: "เวลาเริ่ม 17:00 น." })).toBeVisible();
  await expect(add.getByRole("button", { name: "เวลาเลิก 18:00 น." })).toBeVisible();
  await Promise.all([page.waitForURL(/status=slot-created/), add.getByRole("button", { name: "เพิ่มรอบนี้" }).click()]);
  await expect(add).toBeHidden();
  const [created] = await rounds();
  // No name typed: the round takes the course's.
  expect(created).toMatchObject({ day: tuesday, ends: "18:00", starts: "17:00" });
  expect(created.title).toMatch(/^E2E คอร์ส/);

  await page.locator("main a:visible").filter({ hasText: created.title }).first().click();
  await page.getByRole("link", { name: "แก้ไขรอบ" }).click();
  const edit = page.locator("#slot-edit");
  await expect(edit.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeVisible();
  await pickTime(edit, "เวลาเริ่ม", "18:30");
  await Promise.all([page.waitForURL(/status=slot-updated/), edit.getByRole("button", { name: "บันทึกการแก้ไข" }).click()]);
  expect(await rounds()).toMatchObject([{ day: tuesday, ends: "19:30", starts: "18:30" }]);
});

test("the generator: two weekdays, a skipped date, a clash marked before saving, one button", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/lessons?tab=create");
  const tuesday = addDays(monday, 1);
  const thursday = addDays(monday, 3);

  await page.getByRole("button", { exact: true, name: "อ." }).click();
  await page.getByRole("button", { exact: true, name: "พฤ." }).click();
  await pickTime(page, "ช่วงที่ 1 เวลาเริ่ม", "18:30");
  await pickDate(page, "ตั้งแต่วันที่", monday);
  await page.getByRole("button", { exact: true, name: "4 สัปดาห์" }).click();
  await pickDate(page, "เพิ่มวันงดเรียน", thursday);

  // 4 weeks × 2 days − the skipped Thursday = 7, and the first Tuesday is already on the calendar.
  const list = page.getByTestId("plan-list");
  await expect(list.locator("li")).toHaveCount(7);
  await expect(list.locator("li").filter({ hasText: "ข้าม" })).toHaveCount(1);
  await Promise.all([page.waitForURL(/\/admin\/lessons\?date=/), page.getByRole("button", { name: "สร้าง 6 รอบ" }).click()]);

  const saved = await rounds();
  expect(saved).toHaveLength(7);
  expect(saved.map((round) => round.day)).not.toContain(thursday);
  expect(saved.filter((round) => round.day === tuesday)).toHaveLength(1);
  expect(new Set(saved.map((round) => `${round.starts}-${round.ends}`))).toEqual(new Set(["18:30-19:30"]));
});
