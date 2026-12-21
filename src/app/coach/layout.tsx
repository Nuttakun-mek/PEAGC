import { AdminShell } from "@/components/admin-shell";
import { canAccessArea } from "@/lib/auth/roles";
import { getSessionRoles, getSessionUser } from "@/lib/auth/session";
import { hasSupabasePublicConfig } from "@/lib/supabase/env";

/** Lesson staff keep their menu here; an instructor sees only the portal (with its own top bar, CoachHeader). */
async function isLessonStaff() {
  if (!hasSupabasePublicConfig()) return false;
  const user = await getSessionUser().catch(() => null);
  if (!user) return false;
  return canAccessArea((await getSessionRoles(user.id)).map((role) => role.role_key), "lessons");
}

export default async function CoachLayout({ children }: { children: React.ReactNode }) {
  return (await isLessonStaff()) ? <AdminShell>{children}</AdminShell> : children;
}
