import { describe, expect, it } from "vitest";

import { groupStaff, isGrantableStaffRole, managerCount, type StaffRoleRow } from "./staff-roles";

const row = (user: string, name: string | null, role: string, extra: Partial<StaffRoleRow> = {}): StaffRoleRow => ({
  email: `${user}@example.test`,
  full_name: name,
  granted_at: "2026-12-24T03:00:00Z",
  granted_by_name: null,
  member_code: null,
  member_id: null,
  role_key: role,
  user_id: user,
  ...extra,
});

describe("groupStaff", () => {
  it("puts each person's roles together, most powerful first, people by Thai name", () => {
    const people = groupStaff([row("b", "สมศรี", "auditor"), row("a", "กมล", "auditor"), row("b", "สมศรี", "club_admin"), row("b", "สมศรี", "committee")]);
    expect(people.map((person) => person.fullName)).toEqual(["กมล", "สมศรี"]);
    expect(people[1].roles.map((role) => role.key)).toEqual(["club_admin", "committee", "auditor"]);
  });

  it("falls back to the e-mail when there is no member or profile name", () => {
    expect(groupStaff([row("x", null, "club_admin")])[0].fullName).toBe("x@example.test");
  });
});

describe("managerCount", () => {
  it("counts people who hold club_admin or platform_owner once each", () => {
    const people = groupStaff([row("a", "ก", "club_admin"), row("a", "ก", "platform_owner"), row("b", "ข", "committee"), row("c", "ค", "platform_owner")]);
    expect(managerCount(people)).toBe(2);
  });
});

describe("isGrantableStaffRole", () => {
  it("never offers platform_owner, coach or member", () => {
    expect(isGrantableStaffRole("committee")).toBe(true);
    expect(isGrantableStaffRole("platform_owner")).toBe(false);
    expect(isGrantableStaffRole("coach")).toBe(false);
    expect(isGrantableStaffRole("member")).toBe(false);
  });
});
