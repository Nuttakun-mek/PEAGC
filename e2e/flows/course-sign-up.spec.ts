import { expect, type Page } from "@playwright/test";

import { test } from "../support/browser";
import { cleanup, ensureClub, withDb } from "../support/local-db";

/**
 * The public course sign-up (/enroll/<slug>), step by step on a phone: applicant, terms that have
 * to be read to the end and acknowledged, class group, confirm, booking number. Terms that change
 * while somebody is filling in the form send them back to read and tick again. Competitions reuse
 * the stepper and the terms step, so this keeps both honest. Local database only.
 */

const SLUG = "e2e-sign-up";
const TERMS = ["# ข้อกำหนดการสมัคร", ...Array.from({ length: 24 }, (_, index) => `${index + 1}. ข้อความทดสอบข้อที่ ${index + 1} ยาวพอให้ต้องเลื่อนอ่านบนโทรศัพท์ก่อนจะถึงข้อสุดท้าย`)].join("\n");
let cohortId = "";

const query = <T extends Record<string, unknown>>(sql: string, values: unknown[] = []) => withDb(async (db) => (await db.query<T>(sql, values)).rows);
const next = (page: Page) => page.getByRole("button", { exact: true, name: "ถัดไป" }).click();
const step = (page: Page, title: string) => expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();

test.describe.configure({ mode: "serial" });
test.use({ viewport: { height: 780, width: 375 } });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    cohortId = (
      await db.query<{ id: string }>(
        `insert into hh69.cohorts (club_id, title, slug, session_count, is_published, mode, require_nickname, require_member_no, require_line_id, terms_md, must_scroll, member_lookup_url, member_lookup_label)
         values ($1, 'โครงการทดสอบหน้าสมัคร', $2, 10, true, 'open', false, true, false, $3, true, 'https://example.test/lookup', 'ค้นหาหมายเลขสมาชิก') returning id`,
        [clubId, SLUG, TERMS],
      )
    ).rows[0].id;
    await db.query(
      `insert into hh69.rounds (cohort_id, starts_at, ends_at, coach, location, capacity, weekdays)
       values ($1, ((now() at time zone 'Asia/Bangkok')::date + 7 + time '17:00') at time zone 'Asia/Bangkok',
               ((now() at time zone 'Asia/Bangkok')::date + 7 + time '18:00') at time zone 'Asia/Bangkok', 'โปรทดสอบ', 'สนามทดสอบ', 2,
               array[extract(dow from (now() at time zone 'Asia/Bangkok')::date + 7)::smallint])`,
      [cohortId],
    );
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

test("applicant, terms, group, confirm: each step asks for what is missing", async ({ page }) => {
  await page.goto(`/enroll/${SLUG}`);
  await step(page, "ข้อมูลผู้สมัคร");
  const steps = page.getByRole("navigation", { name: "ขั้นตอนการสมัคร" });
  await expect(steps.getByRole("listitem")).toHaveCount(5);
  await expect(steps.locator('[aria-current="step"]')).toContainText("ผู้สมัคร");

  await next(page);
  await expect(page.locator("#hh69-field-first_name")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("link", { name: /ค้นหาหมายเลขสมาชิก/ })).toHaveAttribute("href", "https://example.test/lookup");
  for (const [field, value] of [["first_name", "สมหมาย"], ["last_name", "ทดสอบสมัคร"], ["emp_id", "900123"], ["phone", "0812345678"], ["member_no", "55501"]] as const) {
    await page.locator(`#hh69-field-${field}`).fill(value);
  }
  await next(page);

  // The tick does nothing until the end has been on screen.
  await step(page, "ข้อกำหนด");
  const accept = page.getByRole("checkbox", { name: /รับทราบ: ข้าพเจ้าอ่านข้อกำหนดครบแล้วและยอมรับ/ });
  await expect(page.getByText("เลื่อนอ่านให้ถึงคำว่า “จบข้อกำหนด” ก่อนติ๊กรับทราบ")).toBeAttached();
  await page.getByText("จบข้อกำหนด", { exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByText("อ่านถึงข้อสุดท้ายแล้ว")).toBeVisible();
  await accept.check();
  await next(page);

  // Terms changed while they were filling in the form.
  await step(page, "เลือกกลุ่มเรียน");
  await query("update hh69.cohorts set terms_md = terms_md || E'\\n25. ข้อใหม่' where id = $1", [cohortId]);
  await page.getByRole("button", { name: /โปรทดสอบ/ }).click();
  await expect(page.getByRole("button", { name: /โปรทดสอบ/ })).toHaveAttribute("aria-pressed", "true");
  await next(page);
  await step(page, "ยืนยันการสมัคร");
  await page.getByRole("button", { exact: true, name: "ยืนยัน" }).click();
  await step(page, "ข้อกำหนด");
  await expect(page.getByText("ข้อใหม่")).toBeAttached();
  await expect(accept).not.toBeChecked();
  await page.getByText("จบข้อกำหนด", { exact: true }).scrollIntoViewIfNeeded();
  await accept.check();
  await next(page);
  await step(page, "เลือกกลุ่มเรียน");
  await next(page);
  await step(page, "ยืนยันการสมัคร");
  // A finished step can be opened again from the numbers.
  await steps.getByRole("button", { name: "กลับไปขั้นที่ 1 ข้อมูลผู้สมัคร" }).click();
  await expect(page.locator("#hh69-field-first_name")).toHaveValue("สมหมาย");
  await next(page);
  await next(page);
  await next(page);
  await page.getByRole("button", { exact: true, name: "ยืนยัน" }).click();

  await step(page, "สมัครสำเร็จ");
  await expect(steps.getByRole("button")).toHaveCount(0);
  const [booking] = await query<{ emp_id: string; ref: string; terms_version: number }>("select ref, emp_id, terms_version from hh69.bookings where cohort_id = $1", [cohortId]);
  expect(booking).toMatchObject({ emp_id: "900123", terms_version: 2 });
  await expect(page.getByText(booking.ref).first()).toBeVisible();
});
