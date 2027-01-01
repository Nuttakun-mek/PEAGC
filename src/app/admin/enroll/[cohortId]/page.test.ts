import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { testRest } from "@/lib/supabase/test-rest";

const COHORT = "00000000-0000-4000-8000-000000000001";
const COACH = "00000000-0000-4000-8000-0000000000c1";

vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fake.client }));
vi.mock("@/lib/auth/access", () => ({ resolveAccess: async () => ({ clubId: "club-1", isBypass: false }) }));
vi.mock("@/lib/auth/admin-area", () => ({ requireAdminArea: async () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "app.test" }) }));

const { default: Hh69ProjectPage } = await import("./page");

const cohort = { club_id: "club-1", contact_text: "", id: COHORT, is_published: true, page_title: "", session_count: 10, skip_dates: [], slug: "test", terms_md: "", title: "โครงการทดสอบ" };
const round = { booked: 0, capacity: 2, coach: "โปรเอ", cohort_id: COHORT, ends_at: "2027-01-04T11:00:00Z", id: "round-1", is_open: true, location: "สนาม", starts_at: "2027-01-04T10:00:00Z", weekdays: [1] };

/** The คาบเรียน tab of a project whose one group has an instructor, while reading `failing` does not work. */
async function sessionsTab(failing?: "lesson_coaches" | "rounds") {
  fake.client = testRest(({ query, table }) => {
    if (table === "cohorts") return { rows: [cohort] };
    if (table === "lesson_coaches") return failing === table ? { status: 500 } : { rows: [{ full_name: "ผู้สอน บี", id: "coach-2", nickname: "โปรบี" }, { full_name: "ผู้สอน เอ", id: COACH, nickname: "โปรเอ" }] };
    if (table === "rounds") {
      // A read that leaves the instructor out must not stand in for the one that failed.
      if (!query.get("select")?.includes("coach_id")) return { rows: [round] };
      return failing === table ? { status: 500 } : { rows: [{ ...round, coach_id: COACH }] };
    }
  }).client;
  const html = renderToStaticMarkup(await Hh69ProjectPage({ params: Promise.resolve({ cohortId: COHORT }), searchParams: Promise.resolve({ tab: "sessions" }) }));
  const form = html.match(/<form(?:(?!<\/form>).)*name="roundId".*?<\/form>/)?.[0];
  const options = [...(form ?? "").matchAll(/<option value="([^"]*)"( selected="")?>/g)];
  return {
    /** The instructor that pressing บันทึก of the group would write ("" = ไม่ระบุ; a browser takes the first option when none is marked); null = no such form. */
    saves: (options.find(([, , selected]) => selected) ?? options[0])?.[1] ?? null,
    warned: html.match(/ส่วนที่โหลดไม่สำเร็จ: ([^<]*?) กรุณา/)?.[1] ?? null,
  };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a group's instructor on the คาบเรียน tab", () => {
  it("shows the one that is saved", async () => {
    expect(await sessionsTab()).toEqual({ saves: COACH, warned: null });
  });

  // Without them the field says "ไม่ระบุ", and saving that takes the instructor off the group and its classes.
  it("cannot be saved over when the groups did not load", async () => {
    expect(await sessionsTab("rounds")).toEqual({ saves: null, warned: "กลุ่มเรียน" });
  });

  it("cannot be saved over when the instructors did not load", async () => {
    expect(await sessionsTab("lesson_coaches")).toEqual({ saves: null, warned: "รายชื่อผู้สอน" });
  });
});
