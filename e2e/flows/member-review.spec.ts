import { expect, type Page, test } from "@playwright/test";

import { type Applicant, cleanup, createAdmin, E2E, seed, withDb } from "../support/local-db";

/**
 * The review card: a waiting member is compared by employee code with the association directory and
 * the lesson applications before staff approve. Same person = ticked and linked by the approval;
 * someone else's data stays unticked and is never linked by itself. Local database only.
 */

const stamp = String(Date.now()).slice(-7);
const person = (n: number, firstName: string): Applicant => ({
  email: `e2e-review${n}-${stamp}@${E2E.emailDomain}`,
  employeeCode: `RV${n}${stamp}`,
  firstName,
  lastName: "ทดสอบเทียบ",
  nickname: "เทียบ",
  password: "unused",
  phone: `08${n}${stamp}`,
});
/** In the directory and the lesson applications, with a new phone number since. */
const moved = person(1, "ย้ายเบอร์");
/** Typed a code that belongs to somebody else. */
const wrongCode = person(2, "กรอกผิด");
/** Everything agrees. */
const exact = person(3, "ตรงครบ");
/** Nothing known about this code. */
const unknown = person(4, "ไม่พบ");

const ids: Record<string, string> = {};
let admin: { email: string; password: string };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    // seed() makes the club and the course with `moved`'s application; the others join it.
    const { clubId } = await seed(db, { ...moved, phone: "0899999999" });
    const round = (await db.query<{ cohort_id: string; id: string }>("select r.id, r.cohort_id from hh69.rounds r join hh69.cohorts c on c.id = r.cohort_id where c.slug = $1", [E2E.cohortSlug])).rows[0];
    for (const [who, first, phone] of [
      [wrongCode, "เจ้าของรหัส", "0811111111"],
      [exact, exact.firstName, exact.phone],
    ] as const) {
      await db.query(
        `insert into hh69.bookings (ref, cohort_id, round_id, emp_id, first_name, last_name, phone, terms_version, consented_at)
         values ($1, $2, $3, $1, $4, $5, $6, 1, now())`,
        [who.employeeCode, round.cohort_id, round.id, first, who.lastName, phone],
      );
    }
    for (const [who, first] of [[moved, moved.firstName], [wrongCode, "เจ้าของรหัส"], [exact, exact.firstName]] as const) {
      await db.query(
        `insert into public.employee_directory (club_id, employee_code, title_prefix, first_name, last_name, full_name, department, association_member_code)
         values ($1, $2, 'นาย', $3, $4, $5, 'แผนกจากฐานสมาคม', $6)`,
        [clubId, who.employeeCode, first, who.lastName, `นาย${first} ${who.lastName}`, `A${who.employeeCode}`],
      );
    }
    for (const who of [moved, wrongCode, exact, unknown]) {
      ids[who.employeeCode] = (
        await db.query<{ id: string }>(
          `insert into public.members (club_id, full_name, first_name, last_name, email, phone, employee_code, department, status)
           values ($1, $2, $3, $4, $5, $6, $7, 'แผนกที่พิมพ์เอง', 'pending_verification') returning id`,
          [clubId, `${who.firstName} ${who.lastName}`, who.firstName, who.lastName, who.email, who.phone, who.employeeCode],
        )
      ).rows[0].id;
    }
    admin = await createAdmin(db, clubId);
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

async function openWaiting(page: Page) {
  await page.goto("/login");
  await page.locator('form input[name="email"]').fill(admin.email);
  await page.locator('form input[name="password"]').fill(admin.password);
  await page.getByRole("button", { exact: true, name: "เข้าสู่ระบบ" }).click();
  await expect(page).toHaveURL(/\/admin/);
  await page.goto("/admin/members?filter=pending");
}

/** The review queue shows one applicant's card at a time; their row in the list carries the verdict. */
const cardOf = (page: Page, who: Applicant) => page.locator(`#review-queue form[data-review][data-member="${ids[who.employeeCode]}"]`);
const rowOf = (page: Page, who: Applicant) => page.locator(`#member-${ids[who.employeeCode]}`);

async function state(who: Applicant) {
  return withDb(async (db) => ({
    links: (await db.query<{ method: string; status: string }>("select status, method from public.lesson_applicant_links where member_id = $1", [ids[who.employeeCode]])).rows,
    member: (
      await db.query<{ association_member_code: string | null; department: string | null; employee_match_status: string | null; full_name: string; status: string }>(
        "select status, full_name, department, association_member_code, employee_match_status from public.members where id = $1",
        [ids[who.employeeCode]],
      )
    ).rows[0],
  }));
}

test("same code and name: one confirmation approves, fills the unit and links the lesson application", async ({ page }) => {
  await openWaiting(page);
  const card = cardOf(page, moved);
  await expect(card).toHaveAttribute("data-review", "check");
  await expect(card).toContainText("เบอร์โทรไม่ตรงกับใบสมัครเรียน");
  await expect(card.locator('input[name="directoryId"]')).toBeChecked();
  await expect(card.locator('input[name="bookingIds"]')).toBeChecked();

  await card.getByRole("button", { name: "ยืนยันและอนุมัติ" }).click();
  await Promise.all([page.waitForURL(/status=approved/), page.getByRole("button", { name: "ตรวจแล้ว อนุมัติ" }).click()]);
  // One press and done: the name (now the association's), number and classes in the banner, the same list, no edit form.
  await expect(page.getByText(new RegExp(`อนุมัติ นาย${moved.firstName} ${moved.lastName} แล้ว · เลขสมาชิก PEAGC-\\d+ · เชื่อมสิทธิ์เรียน \\d+ คาบ`))).toBeVisible();
  await expect(page).toHaveURL(/filter=pending/);
  await expect(page.getByRole("button", { name: "บันทึกการแก้ไข" })).toHaveCount(0);
  await expect(page.locator(`#member-${ids[moved.employeeCode]}`)).toHaveCount(0);
  await expect(cardOf(page, wrongCode)).toBeVisible();

  const { links, member } = await state(moved);
  expect(links).toEqual([{ method: "staff_confirmed", status: "linked" }]);
  expect(member).toMatchObject({
    association_member_code: `A${moved.employeeCode}`,
    department: "แผนกจากฐานสมาคม",
    employee_match_status: "matched",
    status: "active",
  });
});

test("a code that belongs to someone else: their data is not ticked and not linked", async ({ page }) => {
  await openWaiting(page);
  await page.goto("/admin/members"); // from the whole list the row stays where it was
  await rowOf(page, wrongCode).getByRole("link", { exact: true, name: "ตรวจ" }).click();
  const card = cardOf(page, wrongCode);
  await expect(card).toHaveAttribute("data-review", "check");
  await expect(card).toContainText("ชื่อไม่ตรงกับฐานสมาคม");
  await expect(card.locator('input[name="directoryId"]')).not.toBeChecked();
  await expect(card.locator('input[name="bookingIds"]')).not.toBeChecked();

  await card.getByRole("button", { name: "ยืนยันและอนุมัติ" }).click();
  await Promise.all([page.waitForURL(/status=approved/), page.getByRole("button", { name: "ตรวจแล้ว อนุมัติ" }).click()]);
  const row = page.locator(`#member-${ids[wrongCode.employeeCode]}`);
  await expect(row).toContainText("ใช้งาน");
  await expect(row.locator("form[data-review]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "บันทึกการแก้ไข" })).toHaveCount(0);
  await row.getByRole("link", { name: "แก้ไข" }).click(); // the edit form opens only when asked for
  await expect(row.getByRole("button", { name: "บันทึกการแก้ไข" })).toBeVisible();

  const { links, member } = await state(wrongCode);
  expect(links).toEqual([{ method: "staff_confirmed", status: "suggested" }]);
  expect(member).toMatchObject({ association_member_code: null, department: "แผนกที่พิมพ์เอง", full_name: `${wrongCode.firstName} ${wrongCode.lastName}`, status: "active" });
});

test("bulk: only the rows whose data agrees are ticked, approved and linked", async ({ page }) => {
  await openWaiting(page);
  await expect(cardOf(page, exact)).toHaveAttribute("data-review", "ready");
  await expect(rowOf(page, unknown)).toHaveAttribute("data-verdict", "unmatched");

  await page.getByRole("button", { name: /เลือกเฉพาะที่ข้อมูลตรงกัน/ }).click();
  await page.getByRole("button", { name: "อนุมัติที่เลือก" }).click();
  await Promise.all([page.waitForURL(/status=bulk-approved/), page.getByRole("button", { exact: true, name: "อนุมัติ" }).click()]);

  expect((await state(unknown)).member.status).toBe("pending_verification");
  const { links, member } = await state(exact);
  expect(links).toEqual([{ method: "staff_confirmed", status: "linked" }]);
  expect(member).toMatchObject({ department: "แผนกจากฐานสมาคม", employee_match_status: "matched", status: "active" });
});
