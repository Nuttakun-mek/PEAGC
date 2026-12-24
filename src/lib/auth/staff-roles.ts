// Staff roles a club manager gives or takes on /admin/settings/staff (rules in the database:
// public.set_staff_role). Kept pure so the page and the tests share it.

/** Roles given on the page, most powerful first. platform_owner and coach are never given here. */
export const GRANTABLE_STAFF_ROLES = ["club_admin", "committee", "finance_officer", "tournament_director", "scoring_officer", "auditor"] as const;

export type GrantableStaffRole = (typeof GRANTABLE_STAFF_ROLES)[number];

/** What each role opens, in the words staff use (matches roleAreas in roles.ts). */
export const staffRoleScope: Record<GrantableStaffRole | "platform_owner", string> = {
  auditor: "ดูรายงานและประวัติการทำงานอย่างเดียว แก้ไขไม่ได้",
  club_admin: "ทุกเมนู รวมตั้งค่าชมรมและสิทธิ์เจ้าหน้าที่",
  committee: "ทุกเมนู ยกเว้นตั้งค่าชมรม",
  finance_officer: "ภาพรวม สลิปชำระเงิน และรายงาน",
  platform_owner: "ทุกเมนู (ตั้งจากระบบ เปลี่ยนที่หน้านี้ไม่ได้)",
  scoring_officer: "ภาพรวม กิจกรรม และบันทึกคะแนน",
  tournament_director: "ภาพรวม กิจกรรม และการแข่งขัน",
};

export function isGrantableStaffRole(role: string): role is GrantableStaffRole {
  return (GRANTABLE_STAFF_ROLES as readonly string[]).includes(role);
}

/** One row of public.club_staff_roles(). */
export type StaffRoleRow = {
  email: string | null;
  full_name: string | null;
  granted_at: string;
  granted_by_name: string | null;
  member_code: string | null;
  member_id: string | null;
  role_key: string;
  user_id: string;
};

export type StaffPerson = {
  email: string | null;
  fullName: string;
  memberCode: string | null;
  memberId: string | null;
  roles: Array<{ grantedAt: string; grantedBy: string | null; key: string }>;
  userId: string;
};

const roleOrder = ["platform_owner", ...GRANTABLE_STAFF_ROLES] as string[];

/** Rows of the database function grouped per person: roles in power order, people by name. */
export function groupStaff(rows: readonly StaffRoleRow[]): StaffPerson[] {
  const people = new Map<string, StaffPerson>();
  for (const row of rows) {
    const person = people.get(row.user_id) ?? {
      email: row.email,
      fullName: row.full_name || row.email || "ไม่ทราบชื่อ",
      memberCode: row.member_code,
      memberId: row.member_id,
      roles: [],
      userId: row.user_id,
    };
    person.roles.push({ grantedAt: row.granted_at, grantedBy: row.granted_by_name, key: row.role_key });
    people.set(row.user_id, person);
  }
  for (const person of people.values()) {
    person.roles.sort((a, b) => roleOrder.indexOf(a.key) - roleOrder.indexOf(b.key));
  }
  return [...people.values()].sort((a, b) => a.fullName.localeCompare(b.fullName, "th"));
}

/** How many people can manage the club (and so give roles); the page warns when it is one. */
export function managerCount(people: readonly StaffPerson[]) {
  return people.filter((person) => person.roles.some((role) => role.key === "club_admin" || role.key === "platform_owner")).length;
}
