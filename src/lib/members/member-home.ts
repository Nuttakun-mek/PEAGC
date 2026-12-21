import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { MyProjectLessonRow } from "@/lib/hh69/project-flow";
import type { ClassBoard } from "@/lib/hh69/self-service";
import { logDbError } from "@/lib/supabase/errors";

/** public.member_home_data: what the member's own read functions answer, for staff of their club. */
export type MemberHomeData = {
  /** public.my_class_boards; missing before migration 20261222090000 */
  boards?: ClassBoard[];
  overview: unknown;
  projects: MyProjectLessonRow[];
  queue: unknown[];
  score_cards: unknown[];
};

export type MemberHomeLoad = { data: MemberHomeData | null; reason: "failed" | "no-access" | "no-login" | null };

export async function loadMemberHome(supabase: SupabaseClient, memberId: string): Promise<MemberHomeLoad> {
  const { data, error } = await supabase.rpc("member_home_data", { target_member: memberId });
  if (error) {
    logDbError("admin.member_view", error);
    return { data: null, reason: "failed" };
  }
  if (!data) return { data: null, reason: "no-access" };
  const row = data as Partial<MemberHomeData> & { has_login: boolean };
  if (!row.has_login) return { data: null, reason: "no-login" };
  return { data: { boards: row.boards ?? [], overview: row.overview ?? null, projects: row.projects ?? [], queue: row.queue ?? [], score_cards: row.score_cards ?? [] }, reason: null };
}
