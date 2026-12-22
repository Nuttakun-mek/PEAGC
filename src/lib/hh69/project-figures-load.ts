import "server-only";

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError } from "@/lib/supabase/errors";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

import type { ProjectClassFigures } from "./project-figures";

/** Project classes starting in [from, to). Empty before migration 20261222190000. */
export async function loadProjectFigures(supabase: SupabaseClient, clubId: string, from: string, to: string): Promise<{ data: ProjectClassFigures[]; error: PostgrestError | null }> {
  const { data, error } = await fetchAllRows<ProjectClassFigures>(
    (first, last) =>
      supabase.rpc("project_classes", { from_at: from, target_club: clubId, to_at: to }).range(first, last) as unknown as PromiseLike<{ data: ProjectClassFigures[] | null; error: PostgrestError | null }>,
  );
  if (error && classifyDbError(error) === "schema-outdated") return { data: [], error: null };
  return { data: data ?? [], error };
}
