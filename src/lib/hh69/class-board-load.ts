import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import type { ClassBoard } from "./self-service";

/** The signed-in member's boards (public.my_class_boards). Before migration 20261222090000: none, and no error. */
export async function loadMyClassBoards(supabase: SupabaseClient): Promise<{ boards: ClassBoard[]; failed: boolean }> {
  const { data, error } = await supabase.rpc("my_class_boards");
  if (!error) return { boards: (data as ClassBoard[] | null) ?? [], failed: false };
  const missing = classifyDbError(error) === "schema-outdated";
  if (!missing) logDbError("member.class_boards", error);
  return { boards: [], failed: !missing };
}
