import { describe, expect, it } from "vitest";

import { type DivisionRow, type TeeChoice, readEventForm, renameSlots, renamedDivisions, suggestEntrySlug, teeOnCourse, usualTee } from "./workflow-setup";

const RED = "11111111-1111-4111-8111-111111111111";
const base = { entryMode: "form_public", eventDate: "2027-01-16", eventType: "tournament", memberPrice: "1200", name: "คัดตัวนักกีฬา" };
const entry = { divisions: JSON.stringify([{ name: "ชาย", tee: "", was: "" }]), entryCloseAt: "2027-01-10T18:00", entryOpenAt: "", entrySlug: "selection-jan-2027" };

function form(values: Record<string, string>) {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
}
const read = (values: Record<string, string>, options = { canTakeMoney: true, open: false }) => readEventForm(form(values), options);

describe("readEventForm", () => {
  it("turns a form event into columns", () => {
    const { columns, errors } = read({
      ...base,
      ...entry,
      divisions: JSON.stringify([{ name: " ชาย ", tee: "", was: "ชาย" }, { name: "หญิง", tee: RED, was: "" }, { name: "", tee: "", was: "" }]),
      entryTerms: "# ประกาศ\r\n- อ่านก่อน  ",
      entryTermsScroll: "on",
      lookupLabel: "ค้นหาเลขสมาชิก",
      lookupUrl: "https://example.com/find",
      requireAssociation: "on",
      slipWithEntry: "on",
    });
    expect(errors).toEqual({});
    expect(columns).toMatchObject({
      association_lookup_label: "ค้นหาเลขสมาชิก",
      association_lookup_url: "https://example.com/find",
      capacity: null,
      division_tees: { หญิง: RED },
      entry_close_at: "2027-01-10T18:00:00+07:00",
      entry_divisions: ["ชาย", "หญิง"],
      entry_open_at: null,
      entry_slug: "selection-jan-2027",
      entry_terms: "# ประกาศ\n- อ่านก่อน",
      entry_terms_scroll: true,
      member_price: 1200,
      require_association: true,
      require_club_member: false,
      slip_with_entry: true,
    });
    // Not on this form: their stored values stay.
    expect(columns).not.toHaveProperty("guest_price");
    expect(columns).not.toHaveProperty("target_bureaus");
    expect(columns).not.toHaveProperty("course_tee_id");
  });

  it("leaves the link settings alone on a one-press event", () => {
    const { columns, divisions } = read({ ...base, courseTeeId: "", entryMode: "member", guestPrice: "1,500", targetBureaus: "สำนัก ก, สำนัก ข," });
    expect(columns).toMatchObject({ course_id: null, course_tee_id: null, entry_mode: "member", guest_price: 1500, target_bureaus: ["สำนัก ก", "สำนัก ข"] });
    expect(columns).not.toHaveProperty("entry_slug");
    expect(columns).not.toHaveProperty("entry_divisions");
    expect(divisions).toBeNull();
  });

  it("names what is missing or wrong", () => {
    const { errors } = read({ ...base, ...entry, capacity: "2.5", eventDate: "", entrySlug: "", lookupUrl: "http://example.com", memberPrice: "-5", name: " ", teeOffTime: "25:00" });
    expect(Object.keys(errors).sort()).toEqual(["capacity", "entrySlug", "eventDate", "lookupUrl", "memberPrice", "name", "teeOffTime"]);
    expect(read({ ...base, ...entry, entrySlug: "คัดตัว" }).errors.entrySlug).toContain("a–z");
    expect(read({ ...base, ...entry, name: "????? PEAGC" }).errors.name).toContain("พิมพ์ใหม่");
  });

  it("keeps the closing time between the opening time and the event day", () => {
    const at = (entryOpenAt: string, entryCloseAt: string) => read({ ...base, ...entry, entryCloseAt, entryOpenAt }).errors;
    expect(at("2027-01-05T09:00", "2027-01-05T09:00").entryCloseAt).toContain("หลังเวลาเปิด");
    expect(at("", "2027-01-17T00:00").entryCloseAt).toContain("ไม่เกินวันจัดงาน");
    expect(at("2027-01-17T08:00", "").entryOpenAt).toContain("ไม่เกินวันจัดงาน");
    expect(at("2027-01-05T09:00", "2027-01-16T07:00")).toEqual({});
  });

  it("refuses double, empty and overlong division names", () => {
    const names = (...rows: Partial<DivisionRow>[]) => read({ ...base, ...entry, divisions: JSON.stringify(rows) }).errors.divisions;
    expect(names({ name: "ชาย" }, { name: "ชาย " })).toContain("ซ้ำกัน");
    expect(names({ name: "", was: "ชาย" })).toContain("ให้ครบ");
    expect(names({ name: "ก".repeat(61) })).toContain("60");
    expect(names()).toBeUndefined();
  });

  it("asks for no fee on an open form event while the club has no account", () => {
    const noAccount = { canTakeMoney: false, open: true };
    expect(read({ ...base, ...entry }, { ...noAccount, open: false }).errors).toEqual({});
    expect(read({ ...base, ...entry }, noAccount).errors.memberPrice).toContain("บัญชีรับเงิน");
    expect(read({ ...base, ...entry, memberPrice: "" }, noAccount).errors).toEqual({});
    expect(read({ ...base, entryMode: "member", guestPrice: "" }, noAccount).errors).toEqual({});
  });
});

describe("divisions", () => {
  it("moves the team sizes along with a new name, also when two names are swapped", () => {
    const rows = [{ name: "หญิง", tee: "", was: "ชาย" }, { name: "ชาย", tee: "", was: "หญิง" }, { name: "อาวุโส", tee: "", was: "อาวุโส" }, { name: "ใหม่", tee: "", was: "" }];
    const renamed = renamedDivisions(rows);
    expect(renamed).toEqual([{ from: "ชาย", to: "หญิง" }, { from: "หญิง", to: "ชาย" }]);
    const size = (main: number) => ({ main, reserve: 0 });
    expect(renameSlots({ ชาย: size(6), หญิง: size(4), อาวุโส: size(2) }, renamed)).toEqual({ ชาย: size(4), หญิง: size(6), อาวุโส: size(2) });
    // A removed division gives way to the one that takes its name.
    expect(renameSlots({ ก: size(1), ข: size(2) }, [{ from: "ก", to: "ข" }])).toEqual({ ข: size(1) });
  });
});

describe("suggestEntrySlug", () => {
  const event = { eventDate: "2027-01-16", eventType: "golf_round", name: "คัดตัวนักกีฬา" };
  it("reads the name, then the type", () => {
    expect(suggestEntrySlug(event)).toBe("selection-jan-2027");
    expect(suggestEntrySlug({ ...event, name: "PEAGC Open คัดตัว" })).toBe("open-selection-jan-2027");
    expect(suggestEntrySlug({ ...event, eventType: "tournament", name: "" })).toBe("tournament-jan-2027");
    expect(suggestEntrySlug({ ...event, eventDate: "", name: "ออกรอบ" })).toBe("golf");
  });
  it("goes on to a free name", () => {
    expect(suggestEntrySlug(event, ["selection-jan-2027"])).toBe("selection-16-jan-2027");
    expect(suggestEntrySlug(event, ["selection-jan-2027", "selection-16-jan-2027"])).toBe("selection-16-jan-2027-2");
  });
});

describe("tees per division", () => {
  const tee = (id: string, courseId: string, name: string, color: string | null): TeeChoice => ({ color, courseId, courseName: courseId, id, label: name, name });
  const tees = [tee("a-white", "a", "ทีขาว", "white"), tee("a-red", "a", "ทีแดง", "red"), tee("b-red", "b", "Ladies", "red"), tee("b-white", "b", "ทีขาว", null), tee("c-one", "c", "ทีเดียว", null)];
  it("finds the same tee on the new course, or falls back to the event's tee", () => {
    expect(teeOnCourse("a-red", tees, "b")).toBe("b-red");
    expect(teeOnCourse("a-white", tees, "b")).toBe("b-white");
    expect(teeOnCourse("a-red", tees, "c")).toBe("");
    expect(teeOnCourse("a-red", tees, "a")).toBe("a-red");
    expect(teeOnCourse("", tees, "a")).toBe("");
  });
  it("suggests the red tee for women only", () => {
    expect(usualTee("หญิง", tees, "a")).toBe("a-red");
    expect(usualTee("หญิงอาวุโส", tees, "c")).toBe("");
    expect(usualTee("ชาย", tees, "a")).toBe("");
  });
});
