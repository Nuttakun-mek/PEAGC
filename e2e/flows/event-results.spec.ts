import { type Browser, expect, type Locator, type Page } from "@playwright/test";

import { test } from "../support/browser";
import { COURSE, enableEventModules, seedCompetition, seedCourse, seedEntry, seedEvent, seedGroup, seedMember, today } from "../support/events";
import { cleanup, createAdmin, E2E, ensureClub, withDb } from "../support/local-db";

/**
 * The end of a competition: staff say how many each division takes, the ranking suggests who, and a
 * tie where the places run out is left to the committee. Staff change what they want and announce it
 * although the list of checks still warns; everybody with the link reads and sorts the result, the
 * entrants read their own. Then the prizes, and a tee typed from a scorecard with a stroke index
 * that is there twice. Local database only.
 */

const NOTE = "ซ้อมกับทีมครบทุกครั้ง";

/** Invented people. `over` = strokes above par on that hole; ขวัญชัย and คีรี stay level after countback. */
const people = {
  gawin: { division: "ชาย", first: "กวิน", group: 2, last: "ดงไผ่", over: { 1: 1, 2: 1, 3: 1, 4: 1, 10: 1, 11: 1, 12: 1, 13: 1 } }, // 80
  khiri: { division: "ชาย", first: "คีรี", group: 2, last: "สายธาร", over: { 2: 1, 11: 1 } }, // 74
  khwan: { division: "ชาย", first: "ขวัญชัย", group: 1, last: "ทุ่งกว้าง", over: { 2: 1, 11: 1 } }, // 74
  wira: { division: "ชาย", first: "วีระ", group: 1, last: "ลมหนาว", over: { 4: -1, 13: -1 } }, // 70, a member of the club
  chon: { division: "หญิง", first: "ชลธิชา", group: 1, last: "ฟ้าใส", over: { 5: 1, 6: 1, 7: 1, 14: 1, 15: 1, 16: 1 } }, // 78
  duang: { division: "หญิง", first: "ดวงใจ", group: 2, last: "หาดสวย", over: { 1: 4 } }, // 76, handed in but not confirmed
  yada: { division: "หญิง", first: "ญาดา", group: 2, last: "ลานทราย", over: { 1: 2, 2: 2, 3: 2, 10: 2, 11: 2, 12: 1 } }, // 83
} satisfies Record<string, { division: string; first: string; group: number; last: string; over: Record<number, number> }>;

type Key = keyof typeof people;
const keys = Object.keys(people) as Key[];
const fullName = (key: Key) => `${people[key].first} ${people[key].last}`;

let admin: { email: string; password: string };
let eventId = "";
const entries = {} as Record<Key, { ref: string; registrationId: string; token: string }>;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await withDb(async (db) => {
    await cleanup(db);
    const clubId = await ensureClub(db);
    admin = await createAdmin(db, clubId);
    await enableEventModules(db, clubId);
    const { courseId, red, white } = await seedCourse(db, clubId);
    eventId = await seedEvent(db, clubId, { courseTeeId: white, dateSql: today, requireClubMember: true, slug: "e2e-results" });
    await db.query("update public.events set course_id = $2, division_tees = jsonb_build_object('หญิง', $3::text) where id = $1", [eventId, courseId, red]);
    // Same code and name as the entry below, so that one belongs to a member from the start.
    await seedMember(db, clubId, { code: "E2E-R-WIRA", first: people.wira.first, last: people.wira.last });
    for (const [index, key] of keys.entries()) {
      const { division, first, last } = people[key];
      entries[key] = await seedEntry(db, eventId, { code: `E2E-R-${key.toUpperCase()}`, division, first, last, phone: `08900000${index + 10}` });
    }
    for (const no of [1, 2]) {
      await seedGroup(db, clubId, eventId, { no, registrations: keys.filter((key) => people[key].group === no).map((key) => entries[key].registrationId) });
    }
    const competitionId = await seedCompetition(db, clubId, eventId);
    for (const key of keys) {
      const over: Record<number, number> = people[key].over;
      const { registrationId } = entries[key];
      const cardId = (
        await db.query<{ id: string }>(
          "insert into public.score_entries (club_id, competition_id, event_registration_id, source, strokes) values ($1, $2, $3, 'manual', $4) returning id",
          [clubId, competitionId, registrationId, COURSE.par.map((par, hole) => par + (over[hole + 1] ?? 0))],
        )
      ).rows[0].id;
      if (key === "duang") continue;
      await db.query("insert into public.verified_scores (club_id, competition_id, event_registration_id, score_entry_id) values ($1, $2, $3, $4)", [clubId, competitionId, registrationId, cardId]);
    }
  });
});

test.afterAll(async () => {
  await withDb(cleanup);
});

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

/** Pastes the way people do it: the clipboard keeps the line breaks, which fill() would drop. */
async function paste(cell: Locator, text: string) {
  await cell.focus();
  await cell.evaluate((input, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", value);
    input.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
  }, text);
}

const row = (page: Page, key: Key) => page.locator(`[data-selection-row="${fullName(key)}"]`);
const choice = (page: Page, key: Key) => page.getByLabel(`ผลคัดเลือกของ ${fullName(key)}`);

test("places per division: the ranking suggests the team and leaves a tie at the cut to the committee", async ({ page }) => {
  await signIn(page);
  await page.goto(`/admin/events/${eventId}/results`);
  await expect(page.locator("#standing")).toContainText("6/7 คน");
  await expect(page.locator("#standing")).toContainText("ยังไม่ประกาศ");

  const selection = page.locator("#selection");
  await selection.getByText("เริ่มคัดเลือก").click();
  const men = selection.getByRole("group", { exact: true, name: "ชาย" });
  const women = selection.getByRole("group", { exact: true, name: "หญิง" });
  await men.getByLabel("ตัวสำรอง (คน)").fill("1");
  await selection.getByRole("button", { name: "เปิดการคัดเลือก" }).click();
  // Refused in place: what was typed is still there.
  await expect(page.getByText("ใส่จำนวนตัวจริงอย่างน้อย 1 คน")).toBeVisible();
  await expect(men.getByLabel("ตัวสำรอง (คน)")).toHaveValue("1");

  await men.getByLabel("ตัวจริง (คน)").fill("1");
  await women.getByLabel("ตัวจริง (คน)").fill("๒");
  await women.getByLabel("ตัวสำรอง (คน)").fill("1");
  await selection.getByRole("button", { name: "เปิดการคัดเลือก" }).click();
  await expect(page.getByText("เปิดการคัดเลือกแล้ว ตรวจรายชื่อด้านล่าง แล้วบันทึก")).toBeVisible();

  await expect(choice(page, "wira")).toHaveValue("selected");
  await expect(choice(page, "khwan")).toHaveValue("");
  await expect(choice(page, "khiri")).toHaveValue("");
  await expect(choice(page, "gawin")).toHaveValue("not_selected");
  await expect(choice(page, "chon")).toHaveValue("selected");
  await expect(choice(page, "yada")).toHaveValue("selected");
  await expect(choice(page, "duang")).toHaveValue("");
  await expect(selection.getByText("อันดับ 2 เท่ากัน 2 คน แต่เหลือตัวสำรอง 1 ที่")).toBeVisible();
  await expect(row(page, "duang")).toContainText("การ์ดรอยืนยัน");
  // Nothing is saved yet, so there is nothing to announce.
  await expect(page.getByText("บันทึกรายชื่อด้านบนก่อน แล้วจึงประกาศ")).toBeVisible();
  await expect(page.getByRole("button", { name: "ประกาศผลคัดเลือก" })).toBeHidden();
});

test("staff decide the tie, change a suggestion and announce the list although it still warns", async ({ browser, page }) => {
  await signIn(page);
  await page.goto(`/admin/events/${eventId}/results`);
  await choice(page, "khiri").selectOption("reserve");
  await choice(page, "khwan").selectOption("not_selected");
  await choice(page, "yada").selectOption("reserve");
  await expect(row(page, "yada")).toContainText("ต่างจากอันดับ ระบบเสนอตัวจริง");
  await row(page, "khiri").getByText("หมายเหตุ", { exact: true }).click();
  await page.getByLabel(`หมายเหตุถึง ${fullName("khiri")}`).fill(NOTE);
  await page.getByRole("button", { name: "บันทึกผลคัดเลือก" }).click();
  await expect(page.getByText("บันทึกผลคัดเลือกแล้ว ยังไม่ประกาศ")).toBeVisible();

  const saved = await withDb(async (db) =>
    (await db.query<{ note: string | null; position: number | null; registration_id: string; result: string }>("select registration_id, result, position, note from public.event_selections where event_id = $1", [eventId])).rows,
  );
  const savedOf = (key: Key) => {
    const found = saved.find((item) => item.registration_id === entries[key].registrationId);
    return found ? [found.result, found.position, found.note] : null;
  };
  expect(Object.fromEntries(keys.map((key) => [key, savedOf(key)]))).toEqual({
    chon: ["selected", 1, null],
    duang: null,
    gawin: ["not_selected", null, null],
    khiri: ["reserve", 1, NOTE],
    khwan: ["not_selected", null, null],
    wira: ["selected", 1, null],
    yada: ["reserve", 1, null],
  });

  await expect(page.locator('[data-check="cards"]')).toContainText("ยังไม่ยืนยันการ์ด 1 จาก 7 คน");
  await expect(page.locator('[data-check="results"]')).toContainText("ยังไม่ประกาศผลคะแนน");
  await expect(page.locator('[data-check="places"]')).toContainText("หญิง ตัวจริงขาด 1 คน");
  await expect(page.locator('[data-check="decided"]')).toContainText("ยังไม่ตัดสิน 1 คน");
  await expect(page.locator('[data-check="members"]')).toContainText("ยังไม่เป็นสมาชิกชมรม 3 คน");

  // Until it is announced nobody outside sees anything of it.
  const guest = await visitor(browser);
  await guest.page.goto(`/events/${eventId}/results`);
  await expect(guest.page.getByRole("heading", { name: "ยังไม่ประกาศผล" })).toBeVisible();
  await expect(guest.page.getByRole("link", { name: "ดูรายละเอียดกิจกรรม" })).toHaveAttribute("href", `/events/${eventId}`);
  await guest.page.goto(`/apply/entry/${entries.khiri.token}`);
  await expect(guest.page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(guest.page.locator("#result")).toHaveCount(0);

  await page.getByRole("button", { name: "ประกาศผลคัดเลือก" }).click();
  await page.getByRole("dialog", { name: "ประกาศผลคัดเลือก" }).getByRole("button", { exact: true, name: "ประกาศ" }).click();
  await expect(page.getByText("ประกาศผลคัดเลือกแล้ว ส่งลิงก์หน้าผลเข้ากลุ่มได้เลย")).toBeVisible();
  await expect(page.locator("#announce")).toContainText("แจ้งสมาชิกแล้ว 1 คน");
  await lookAt(page, "event-results-staff");

  // Chosen people only: no scores before the results are out, and no word about anybody else.
  await guest.page.goto(`/events/${eventId}/results`);
  await expect(guest.page.locator('[data-selection="ชาย"]')).toContainText("วีระ ล. ก๊วน 1");
  await expect(guest.page.locator('[data-selection="ชาย"]')).toContainText("คีรี ส. ก๊วน 2");
  await expect(guest.page.locator('[data-selection="หญิง"]')).toContainText("ชลธิชา ฟ.");
  await expect(guest.page.locator('[data-selection="หญิง"]')).toContainText("ญาดา ล.");
  await expect(guest.page.getByText(/กวิน|ขวัญชัย|ดวงใจ/)).toHaveCount(0);
  await expect(guest.page.getByRole("heading", { name: "อันดับและสกอร์" })).toHaveCount(0);
  await guest.context.close();
});

test("with the results out everybody can sort them, and each entrant reads their own", async ({ browser, page }) => {
  await signIn(page);
  await page.goto(`/admin/events/${eventId}/scoring`);
  await page.locator("#leaderboard").getByRole("button", { name: /ประกาศผล/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /ประกาศผล/ }).click();
  await expect
    .poll(() => withDb(async (db) => (await db.query<{ status: string }>("select status from public.competitions where event_id = $1", [eventId])).rows[0].status))
    .toBe("published");

  const guest = await visitor(browser);
  await guest.page.goto(`/events/${eventId}/results`);
  await expect(guest.page.locator('[data-selection="ชาย"]')).toContainText("สกอร์รวม 70");
  await expect(guest.page.locator('[data-selection="ชาย"]')).not.toContainText("ขวัญชัย");

  const table = guest.page.getByRole("table", { name: "อันดับและสกอร์ ชาย" });
  const names = table.getByRole("rowheader");
  const places = table.locator("tbody td:first-child");
  await expect(places).toHaveText(["1", "2", "2", "4"]);
  await expect(names.first()).toHaveText("วีระ ล.");
  await table.getByRole("button", { name: "ชื่อ" }).click();
  await expect(names).toHaveText(["กวิน ด.", "ขวัญชัย ท.", "คีรี ส.", "วีระ ล."]);
  await expect(places).toHaveText(["4", "2", "2", "1"]); // the official place stays next to the name
  await table.getByRole("button", { name: "รวม" }).click();
  await expect(names.first()).toHaveText("วีระ ล.");
  await table.getByRole("button", { name: "รวม" }).click();
  await expect(names.first()).toHaveText("กวิน ด.");
  await expect(table.getByRole("columnheader", { name: "รวม" })).toHaveAttribute("aria-sort", "descending");

  // What the page sends to the browser: no entry number, no id, no surname, no phone.
  const html = await guest.page.content();
  for (const [index, key] of keys.entries()) {
    for (const secret of [entries[key].ref, entries[key].registrationId, people[key].last, `08900000${index + 10}`]) expect(html.includes(secret), `${key}: ${secret} is on the public page`).toBe(false);
  }
  // The picture chat apps show with the link.
  const picture = await guest.page.locator('meta[property="og:image"]').first().getAttribute("content");
  expect((await guest.page.request.get(new URL(picture!, guest.page.url()).pathname)).headers()["content-type"]).toContain("image/png");
  await lookAt(guest.page, "event-results-public");

  const own = guest.page.locator("#result");
  await guest.page.goto(`/apply/entry/${entries.khiri.token}`);
  await expect(own).toContainText("คุณอยู่ในรายชื่อตัวสำรอง ลำดับที่ 1");
  await expect(own).toContainText(NOTE);
  await expect(own).toContainText("ผู้ได้รับเลือกต้องเป็นสมาชิกชมรม");
  await expect(own).toContainText("2 จาก 4 คน");
  await expect(own.getByRole("link", { name: "ดูผลทั้งหมด" })).toHaveAttribute("href", `/events/${eventId}/results`);
  await lookAt(guest.page, "event-results-own");
  await guest.page.goto(`/apply/entry/${entries.gawin.token}`);
  await expect(own).toContainText("ครั้งนี้คุณยังไม่ผ่านการคัดเลือก ขอบคุณที่ร่วมแข่งขัน");
  await expect(own).toContainText("4 จาก 4 คน");
  await guest.page.goto(`/apply/entry/${entries.duang.token}`); // no confirmed card, not decided yet
  await expect(guest.page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(own).toHaveCount(0);
  await guest.context.close();
});

test("a change after announcing shows at once, and the list can be hidden again", async ({ browser, page }) => {
  await signIn(page);
  await page.goto(`/admin/events/${eventId}/results`);
  await expect(page.locator('[data-check="results"]')).toContainText("ประกาศผลคะแนนแล้ว");
  await choice(page, "duang").selectOption("selected");
  await page.getByRole("button", { name: "บันทึกผลคัดเลือก" }).click();
  await expect(page.getByText("บันทึกแล้ว หน้าผลที่ประกาศไว้เปลี่ยนตามทันที")).toBeVisible();

  const guest = await visitor(browser);
  await guest.page.goto(`/events/${eventId}/results`);
  await expect(guest.page.locator('[data-selection="หญิง"]')).toContainText("ดวงใจ ห.");

  await page.getByRole("button", { name: "ซ่อนผลคัดเลือก" }).click();
  await page.getByRole("dialog", { name: "ซ่อนผลคัดเลือก" }).getByRole("button", { exact: true, name: "ซ่อนผล" }).click();
  await expect(page.getByText("ซ่อนผลคัดเลือกแล้ว หน้าผลและหน้าผู้สมัครไม่แสดงรายชื่อ")).toBeVisible();
  await guest.page.reload();
  await expect(guest.page.getByRole("table", { name: "อันดับและสกอร์ หญิง" })).toBeVisible();
  await expect(guest.page.locator("[data-selection]")).toHaveCount(0);
  await guest.context.close();
});

test("prizes: one by hand, the winners from the confirmed cards, and one taken away again", async ({ browser, page }) => {
  await signIn(page);
  await page.goto(`/admin/events/${eventId}/results`);
  const prizes = page.locator("#prizes");
  await prizes.getByRole("combobox", { exact: true, name: "รางวัล" }).selectOption("nearest_pin");
  await prizes.getByLabel("หลุม", { exact: true }).fill("หลุม 7");
  await prizes.getByRole("button", { exact: true, name: "เพิ่มรางวัล" }).click();
  await expect(page.getByText("เลือกผู้เล่นหรือพิมพ์ชื่อคนที่ได้รางวัล")).toBeVisible();
  await expect(prizes.getByLabel("หลุม", { exact: true })).toHaveValue("หลุม 7");
  await prizes.getByRole("combobox", { exact: true, name: "ผู้ได้รับ" }).selectOption({ label: "คนอื่น พิมพ์ชื่อเอง" });
  await prizes.getByLabel("ชื่อผู้ได้รับ").fill("อารี ธารทอง");
  await prizes.getByRole("button", { exact: true, name: "เพิ่มรางวัล" }).click();
  await expect(page.getByText("บันทึกรางวัลแล้ว")).toBeVisible();
  const nearest = prizes.getByRole("listitem").filter({ hasText: "ใกล้ธงที่สุด (Nearest to Pin) หลุม 7" });
  await expect(nearest).toContainText("อารี ธารทอง");

  await prizes.getByRole("button", { name: "เติมผู้ชนะ" }).click();
  await expect(page.getByText("เติมผู้ชนะจากตารางคะแนนแล้ว")).toBeVisible();
  await expect(prizes.getByRole("listitem").filter({ hasText: "ชนะเลิศไฟลท์ ชาย" })).toContainText(fullName("wira"));
  await expect(prizes.getByRole("listitem").filter({ hasText: "ชนะเลิศไฟลท์ หญิง" })).toContainText(fullName("chon"));
  await expect(prizes.getByRole("listitem")).toHaveCount(3);

  const guest = await visitor(browser);
  await guest.page.goto(`/events/${eventId}/results`);
  await expect(guest.page.getByRole("listitem").filter({ hasText: "ใกล้ธงที่สุด" })).toContainText("อารี ธ.");
  await expect(guest.page.getByRole("listitem").filter({ hasText: "ชนะเลิศไฟลท์ ชาย" })).toContainText("วีระ ล.");
  await guest.context.close();

  await nearest.getByRole("button", { name: /^ลบรางวัล/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "ลบรางวัล" }).click();
  await expect(page.getByText("ลบรางวัลแล้ว")).toBeVisible();
  await expect(prizes.getByRole("listitem")).toHaveCount(2);

  // Choices that are not saved yet are not thrown away by sending another form of the page.
  let asked = "";
  page.once("dialog", async (dialog) => {
    asked = dialog.message();
    await dialog.dismiss();
  });
  await choice(page, "duang").selectOption("reserve");
  await prizes.getByRole("button", { name: "เติมผู้ชนะ" }).click();
  expect(asked).toContain("ยังไม่ได้บันทึกรายชื่อคัดเลือก");
  await expect(choice(page, "duang")).toHaveValue("reserve");
});

test("a tee from the scorecard: a stroke index used twice is marked on its holes and nothing typed is lost", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/events/courses");
  const add = page.locator("details", { has: page.locator("summary", { hasText: /^\s*เพิ่มที\s*$/ }) });
  await add.locator("summary").click();
  const par = (hole: number) => add.getByLabel(`พาร์หลุม ${hole}`, { exact: true });
  const si = (hole: number) => add.getByLabel(`ลำดับความยาก (SI) หลุม ${hole}`, { exact: true });
  const save = add.locator("form").getByRole("button", { exact: true, name: "เพิ่มที" });

  await add.getByLabel(/^ชื่อที/).fill("ทีน้ำเงิน");
  await add.getByRole("button", { name: "คัดลอกจากทีขาว" }).click();
  await expect(si(18)).toHaveValue(String(COURSE.strokeIndex[17]));

  // The two rows of nine as the card prints them, with the total behind each.
  const nine = (from: number) => COURSE.par.slice(from, from + 9);
  const line = (from: number) => [...nine(from), nine(from).reduce((sum, value) => sum + value, 0)].join(" ");
  await paste(par(1), `${line(0)}\n${line(9)}`);
  await expect(par(13)).toHaveValue("5");
  await expect(add).toContainText("รวม 72");

  // Hole 10 is SI 8 on the card; typed as 7, like hole 1. In Thai digits, separated by tabs.
  const twice = COURSE.strokeIndex.map((value, index) => (index === 9 ? 7 : value)).join("\t");
  await paste(si(1), twice.replace(/\d/g, (digit) => "๐๑๒๓๔๕๖๗๘๙"[Number(digit)]));
  const problem = "เลข 7 ซ้ำที่หลุม 1 และ 10 · ยังไม่ได้ใช้เลข 8";
  await expect(add.getByText(problem)).toBeVisible();
  await expect(si(1)).toHaveAttribute("aria-invalid", "true");
  await expect(si(10)).toHaveAttribute("aria-invalid", "true");
  await expect(add.locator('input[aria-invalid="true"]')).toHaveCount(2);
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: problem })).toBeVisible();
  await expect(si(1)).toBeFocused();
  await expect(add.getByLabel(/^ชื่อที/)).toHaveValue("ทีน้ำเงิน");
  await expect(si(2)).toHaveValue("3");

  await si(10).fill("8");
  await expect(add).toContainText("ครบ 1-18 แล้ว");
  await expect(add).toContainText("ยากที่สุด หลุม 4 (SI 1), หลุม 12 (SI 2), หลุม 2 (SI 3)");
  // Yards on the number keypad: three digits, then the cursor is in the next hole by itself.
  const yards = COURSE.par.map((value, index) => ({ 3: 150, 4: 360, 5: 510 })[value as 3 | 4 | 5] + index);
  await add.getByLabel("ระยะหลุม 1", { exact: true }).focus();
  await page.keyboard.type(yards.join(""));
  await expect(add.getByLabel("ระยะหลุม 18", { exact: true })).toHaveValue(String(yards[17]));
  await lookAt(page, "event-courses");
  await save.click();
  await expect(page.getByText("เพิ่มทีแล้ว")).toBeVisible();

  const tee = await withDb(async (db) =>
    (await db.query<{ par: number[]; stroke_index: number[]; yards: number[] }>("select t.par, t.stroke_index, t.yards from public.golf_course_tees t join public.clubs c on c.id = t.club_id where c.short_name = $1 and t.name = 'ทีน้ำเงิน'", [E2E.clubShortName])).rows[0],
  );
  expect(tee).toEqual({ par: COURSE.par, stroke_index: COURSE.strokeIndex, yards });
});

test("the event page shows the holes of every tee in use and who plays it", async ({ browser }) => {
  const guest = await visitor(browser);
  await guest.page.goto(`/events/${eventId}`);
  const white = guest.page.locator('[data-course-tee="ทีขาว"]');
  await expect(white).toContainText("สำหรับชาย");
  await expect(white).toContainText("ยากที่สุด หลุม 4 (SI 1)");
  await expect(guest.page.locator('[data-course-tee="ทีแดง"]')).toContainText("สำหรับหญิง");
  await expect(guest.page.locator("[data-course-tee]")).toHaveCount(2);
  await lookAt(guest.page, "event-course-table");
  await guest.context.close();
});

test("in an archived event people still read their own result, without a link to the page that closed", async ({ browser }) => {
  await withDb((db) => db.query("update public.events set archived_at = now() where id = $1", [eventId]));
  const guest = await visitor(browser);
  await guest.page.goto(`/events/${eventId}/results`);
  await expect(guest.page.getByRole("heading", { name: "ไม่พบหน้านี้" })).toBeVisible();
  await guest.page.goto(`/apply/entry/${entries.khiri.token}`);
  await expect(guest.page.locator("#result")).toContainText("2 จาก 4 คน");
  await expect(guest.page.getByRole("link", { name: "ดูผลทั้งหมด" })).toHaveCount(0);
  await guest.context.close();
});
