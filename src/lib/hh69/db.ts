import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabasePublicConfig } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

/**
 * Clients scoped to the `hh69` schema. The schema must be listed in the project's exposed API
 * schemas (Supabase → Settings → API), otherwise every call fails with PGRST106.
 *
 * - hh69Public():  publishable key, no session — availability (counts only) and published cohorts.
 * - hh69Server():  service role — ONLY for hh69.book_rounds after the bot check, and cron jobs.
 * - hh69Session(): the signed-in PEAGC staff session — admin pages; RLS (hh69.is_admin()) decides.
 */
export function hh69Public() {
  const { url, publishableKey } = getSupabasePublicConfig();
  return createSupabaseClient(url, publishableKey, { auth: { autoRefreshToken: false, persistSession: false } }).schema("hh69");
}

export function hh69Server() {
  return createAdminClient().schema("hh69");
}

export async function hh69Session() {
  return (await createClient()).schema("hh69");
}
