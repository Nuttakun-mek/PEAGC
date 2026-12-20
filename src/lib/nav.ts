import { type AdminArea, type AdminRoleKey, adminAreas, areaHome, canAccessArea, hasAdminRole, rolesForArea } from "./auth/roles";
import type { AppIconName } from "@/lib/icons";

/** Counts shown next to menu items, loaded once in the admin layout. */
export type NavBadgeKey = "pendingMembers" | "pendingSlips";

export type NavItem = {
  /**
   * Admin area that decides which roles see the item (src/lib/auth/roles.ts) and which area the
   * page guards with requireAdminArea. Derived from `href` when omitted.
   */
  area?: AdminArea;
  badge?: NavBadgeKey;
  href: string;
  icon: AppIconName;
  label: string;
  /** Shorter label for the phone tab bar. */
  short?: string;
  /** ?tab= values of `href`'s page that belong to this item, when several items share one page. */
  tabs?: readonly string[];
};

export type NavGroup = { items: NavItem[]; label: string };

/**
 * Admin menu, grouped by the job instead of by database table, with daily work first. The
 * sidebar, the phone drawer and the phone tab bar all read this list.
 */
export const adminNav: NavGroup[] = [
  {
    label: "งานวันนี้",
    items: [
      { area: "dashboard", href: "/admin", icon: "dashboard", label: "ภาพรวมวันนี้", short: "วันนี้" },
      { area: "payments", badge: "pendingSlips", href: "/admin/payments", icon: "payments", label: "ตรวจสลิป", short: "สลิป" },
    ],
  },
  {
    label: "สมาชิก",
    items: [
      { area: "members", badge: "pendingMembers", href: "/admin/members", icon: "members", label: "รายชื่อสมาชิก", short: "สมาชิก" },
      { area: "directory", href: "/admin/employees", icon: "directory", label: "ข้อมูลสมาชิก สฟภ.", short: "สมาชิก สฟภ." },
      { area: "points", href: "/admin/points", icon: "points", label: "แต้มสะสม" },
    ],
  },
  {
    // In the order the work is done: today's classes, who is coming in, then what is set up once.
    label: "การเรียน",
    items: [
      { area: "lessons", href: "/admin/lessons", icon: "calendar", label: "ปฏิทินและเช็กชื่อ", short: "เรียน" },
      // Public first-come sign-up (no login), schema hh69; same staff as the lessons area.
      { area: "lessons", href: "/admin/enroll", icon: "enroll", label: "รับสมัครและผู้เรียน", short: "รับสมัคร" },
      { area: "lessons", href: "/admin/lessons?tab=courses", icon: "lessons", label: "คอร์สและแพ็กเกจ", tabs: ["courses", "packages", "credits"] },
      { area: "lessons", href: "/admin/lessons?tab=coaches", icon: "coach", label: "ผู้สอนและสถานที่", tabs: ["coaches", "venues"] },
      { area: "lessons", href: "/admin/lessons?tab=settings", icon: "rules", label: "กติกาและประกาศ", tabs: ["settings", "rules", "announcement"] },
      // The coach portal (outside /admin) as staff see it: pick a coach, roster, check-in.
      { area: "lessons", href: "/coach", icon: "checkIn", label: "มุมมองผู้สอน" },
    ],
  },
  {
    label: "กิจกรรม",
    items: [
      { area: "events", href: "/admin/events", icon: "events", label: "กิจกรรมออกรอบ", short: "กิจกรรม" },
    ],
  },
  {
    label: "สื่อสาร",
    items: [{ area: "content", href: "/admin/content", icon: "news", label: "ข่าวและรางวัล" }],
  },
  {
    label: "รายงานและตั้งค่า",
    items: [
      { area: "reports", href: "/admin/reports", icon: "reports", label: "รายงาน" },
      { area: "audit", href: "/admin/audit", icon: "audit", label: "บันทึกการแก้ไข", short: "บันทึก" },
      { area: "settings", href: "/admin/settings", icon: "settings", label: "เปิด/ปิดโมดูล" },
    ],
  },
];

export const adminNavItems: NavItem[] = adminNav.flatMap((group) => group.items);

/** Phone tab bar: the jobs done at the course (today, slips, members) plus the full menu. */
export const adminTabBar: NavItem[] = [
  { area: "dashboard", href: "/admin", icon: "dashboard", label: "วันนี้" },
  { area: "payments", badge: "pendingSlips", href: "/admin/payments", icon: "payments", label: "สลิป" },
  { area: "members", badge: "pendingMembers", href: "/admin/members", icon: "members", label: "สมาชิก" },
];

export function isNavActive(pathname: string, href: string) {
  return href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The one menu item to highlight. Items that share a page differ by ?tab=: the item listing the
 * tab wins, and the plain link of the page takes every other tab.
 */
export function activeNavHref(items: readonly NavItem[], pathname: string, tab: string | null): string | null {
  const here = items.filter((item) => isNavActive(pathname, item.href.split("?")[0]));
  const byTab = tab ? here.find((item) => item.tabs?.includes(tab)) : undefined;
  return (byTab ?? here.find((item) => !item.tabs))?.href ?? null;
}

/** Area of a menu item: its own `area`, else the area whose landing page is the longest prefix of `href`. */
export function navItemArea(item: Pick<NavItem, "area" | "href">): AdminArea | null {
  if (item.area) return item.area;
  const path = item.href.split(/[?#]/)[0];
  const match = adminAreas
    .filter((area) => isNavActive(path, areaHome[area]))
    .sort((a, b) => areaHome[b].length - areaHome[a].length)[0];
  return match ?? null;
}

/** Role keys that may see a menu item. Items outside every area are for club managers and committee. */
export function navItemRoles(item: Pick<NavItem, "area" | "href">): AdminRoleKey[] {
  const area = navItemArea(item);
  return area ? rolesForArea(area) : ["platform_owner", "club_admin", "committee"];
}

function canSee(item: NavItem, roleKeys: readonly string[]) {
  const area = navItemArea(item);
  return area ? canAccessArea(roleKeys, area) : navItemRoles(item).some((role) => roleKeys.includes(role));
}

/**
 * Menu for a set of role keys. `null` (no signed-in staff, e.g. the bypass preview) keeps the
 * full menu; empty groups are dropped.
 */
export function filterNavForRoles(nav: NavGroup[], roleKeys: readonly string[] | null): NavGroup[] {
  if (roleKeys === null || !hasAdminRole(roleKeys)) return nav;
  return nav
    .map((group) => ({ ...group, items: group.items.filter((item) => canSee(item, roleKeys)) }))
    .filter((group) => group.items.length > 0);
}

/**
 * Phone tab bar for a set of role keys: the daily jobs the person may open, topped up with their
 * other menu items (short labels) so every role gets three shortcuts where it has them.
 */
export function tabBarForRoles(roleKeys: readonly string[] | null, nav: NavGroup[] = adminNav, size = 3): NavItem[] {
  const allowed = filterNavForRoles(nav, roleKeys).flatMap((group) => group.items);
  const allowedHrefs = new Set(allowed.map((item) => item.href));
  const tabs = adminTabBar.filter((item) => allowedHrefs.has(item.href));
  for (const item of allowed) {
    if (tabs.length >= size) break;
    if (tabs.some((tab) => tab.href === item.href)) continue;
    tabs.push({ ...item, label: item.short ?? item.label });
  }
  return tabs.slice(0, size);
}
