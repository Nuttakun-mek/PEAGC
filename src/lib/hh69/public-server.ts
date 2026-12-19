import "server-only";

import { cache } from "react";

import { hasSupabasePublicConfig, isAuthBypassEnabled } from "@/lib/supabase/env";

import { hh69Public } from "./db";
import { HH69_PUBLIC_COHORT_COLUMNS, hh69CohortPhase, type Hh69Phase, type Hh69PublicCohort, hh69ProjectSettings } from "./public";
import { hh69PreviewVariant, hh69PublicSampleAvailability, hh69PublicSampleCohort, hh69PublicSampleSettings } from "./sample";
import type { Hh69Availability, Hh69Settings } from "./types";

export type Hh69PublicPage = {
  settings: Hh69Settings;
  /** The cohort of the link, or null when it does not exist or is not published. */
  cohort: Hh69PublicCohort | null;
  availability: Hh69Availability | null;
  phase: Hh69Phase | null;
  preview: boolean;
  loadFailed: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const defaultSettings: Hh69Settings = {
  contact_text: "สอบถามเพิ่มเติม ติดต่อเลขานุการชมรมกอล์ฟ",
  page_title: "สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค",
};

/** Text of the pages that have no project: no project open, unknown link. */
export const hh69LoadPublicSettings = cache(async (): Promise<Hh69Settings> => {
  if (!hasSupabasePublicConfig()) return defaultSettings;
  try {
    const { data, error } = await hh69Public().from("settings").select("page_title, contact_text").maybeSingle();
    if (error) console.error("[hh69] settings failed:", error.code, error.message);
    return (data as Hh69Settings | null) ?? defaultSettings;
  } catch (error) {
    console.error("[hh69] settings threw:", error instanceof Error ? error.message : error);
    return defaultSettings;
  }
});

/**
 * Settings + cohort + first availability for /enroll/<slug>. Wrapped in React `cache` so
 * generateMetadata and the page share one set of queries per request.
 */
export const hh69LoadPublicPage = cache(async (slugParam: string, bypass?: string, previewParam?: string): Promise<Hh69PublicPage> => {
  const now = Date.now();

  if (bypass && isAuthBypassEnabled()) {
    const cohort = hh69PublicSampleCohort(hh69PreviewVariant(previewParam), now);
    return {
      availability: hh69PublicSampleAvailability(cohort, now),
      cohort,
      loadFailed: false,
      phase: hh69CohortPhase(cohort, now),
      preview: true,
      settings: hh69PublicSampleSettings,
    };
  }

  const settings = await hh69LoadPublicSettings();
  const empty: Hh69PublicPage = { availability: null, cohort: null, loadFailed: false, phase: null, preview: false, settings };
  const slug = slugParam.trim().toLowerCase();
  if (!SLUG.test(slug)) return empty;
  if (!hasSupabasePublicConfig()) return { ...empty, loadFailed: true };

  try {
    const db = hh69Public();
    const { data, error } = await db.from("cohorts").select(HH69_PUBLIC_COHORT_COLUMNS).eq("slug", slug).eq("is_published", true).maybeSingle();
    if (error) {
      console.error("[hh69] cohort failed:", error.code, error.message);
      return { ...empty, loadFailed: true };
    }
    const cohort = (data as Hh69PublicCohort | null) ?? null;
    if (!cohort) return empty;
    const own = { ...empty, settings: hh69ProjectSettings(cohort, settings) };

    const { data: availability, error: availabilityError } = await db.rpc("get_availability", { p_cohort_id: cohort.id });
    if (availabilityError) {
      console.error("[hh69] get_availability failed:", availabilityError.code, availabilityError.message);
      return { ...own, cohort, loadFailed: true };
    }
    if (!availability) return own;

    const snapshot = availability as Hh69Availability;
    return {
      availability: snapshot,
      cohort,
      loadFailed: false,
      phase: hh69CohortPhase(cohort, Date.parse(snapshot.server_now) || now),
      preview: false,
      settings: hh69ProjectSettings(cohort, settings),
    };
  } catch (error) {
    console.error("[hh69] public page failed:", error instanceof Error ? error.message : error);
    return { ...empty, loadFailed: true };
  }
});

/**
 * Link name of the cohort that /enroll (and the old /half-half-69 link) should open: the one asked
 * for with ?c=<id> when it is published, else the newest published cohort that is open now, else
 * the newest one that opens later. Test projects (is_test) are never picked: people reach them only
 * by their own link. null when there is none (or the read failed).
 */
export async function hh69FindCurrentSlug(cohortId?: string | null): Promise<string | null> {
  if (!hasSupabasePublicConfig()) return null;
  try {
    const db = hh69Public();
    if (cohortId && UUID.test(cohortId)) {
      const { data } = await db.from("cohorts").select("slug").eq("id", cohortId).eq("is_published", true).maybeSingle();
      if (data?.slug) return data.slug as string;
    }
    const now = Date.now();
    const { data, error } = await db
      .from("cohorts")
      .select("slug, mode, open_at, close_at")
      .eq("is_published", true)
      .eq("is_test", false)
      .neq("mode", "closed")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) {
      console.error("[hh69] current cohort failed:", error.code, error.message);
      return null;
    }
    const rows = (data ?? []) as (Pick<Hh69PublicCohort, "close_at" | "mode" | "open_at"> & { slug: string })[];
    const open = rows.find((row) => hh69CohortPhase(row, now) === "open");
    return (open ?? rows.find((row) => hh69CohortPhase(row, now) === "before"))?.slug ?? null;
  } catch (error) {
    console.error("[hh69] current cohort threw:", error instanceof Error ? error.message : error);
    return null;
  }
}
