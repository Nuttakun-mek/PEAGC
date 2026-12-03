import "server-only";

import { cache } from "react";

import { hasSupabasePublicConfig, isAuthBypassEnabled } from "@/lib/supabase/env";

import { hh69Public } from "./db";
import { HH69_PUBLIC_COHORT_COLUMNS, hh69CohortPhase, type Hh69Phase, type Hh69PublicCohort } from "./public";
import { hh69PreviewVariant, hh69PublicSampleAvailability, hh69PublicSampleCohort, hh69PublicSampleSettings } from "./sample";
import type { Hh69Availability, Hh69Settings } from "./types";

export type Hh69PublicPage = {
  settings: Hh69Settings;
  /** The cohort to show, or null when nothing is published (or `?c=` does not exist). */
  cohort: Hh69PublicCohort | null;
  availability: Hh69Availability | null;
  phase: Hh69Phase | null;
  /** `?c=` asked for a cohort that is closed or missing: offer a link to the current one. */
  askedForCohort: boolean;
  preview: boolean;
  loadFailed: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const defaultSettings: Hh69Settings = {
  contact_text: "สอบถามเพิ่มเติม ติดต่อเลขานุการชมรมกอล์ฟ",
  page_title: "สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค",
};

/**
 * Settings + cohort + first availability for /half-half-69. Wrapped in React `cache` so
 * generateMetadata and the page share one set of queries per request.
 */
export const hh69LoadPublicPage = cache(async (cohortParam?: string, bypass?: string, previewParam?: string): Promise<Hh69PublicPage> => {
  const now = Date.now();

  if (bypass && isAuthBypassEnabled()) {
    const cohort = hh69PublicSampleCohort(hh69PreviewVariant(previewParam), now);
    return {
      askedForCohort: false,
      availability: hh69PublicSampleAvailability(cohort, now),
      cohort,
      loadFailed: false,
      phase: hh69CohortPhase(cohort, now),
      preview: true,
      settings: hh69PublicSampleSettings,
    };
  }

  const empty: Hh69PublicPage = {
    askedForCohort: Boolean(cohortParam),
    availability: null,
    cohort: null,
    loadFailed: false,
    phase: null,
    preview: false,
    settings: defaultSettings,
  };
  if (!hasSupabasePublicConfig()) return { ...empty, loadFailed: true };

  try {
    const db = hh69Public();
    const settingsQuery = db.from("settings").select("page_title, contact_text").maybeSingle();

    let cohort: Hh69PublicCohort | null = null;
    let cohortFailed = false;
    if (cohortParam) {
      if (UUID.test(cohortParam)) {
        const { data, error } = await db.from("cohorts").select(HH69_PUBLIC_COHORT_COLUMNS).eq("id", cohortParam).eq("is_published", true).maybeSingle();
        if (error) console.error("[hh69] cohort failed:", error.code, error.message);
        cohortFailed = Boolean(error);
        cohort = (data as Hh69PublicCohort | null) ?? null;
      }
    } else {
      // Most recent published cohort that can still open; one that is open right now wins.
      const { data, error } = await db
        .from("cohorts")
        .select(HH69_PUBLIC_COHORT_COLUMNS)
        .eq("is_published", true)
        .neq("mode", "closed")
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) console.error("[hh69] cohorts failed:", error.code, error.message);
      cohortFailed = Boolean(error);
      const candidates = ((data ?? []) as Hh69PublicCohort[]).filter((row) => {
        const phase = hh69CohortPhase(row, now);
        return phase === "open" || phase === "before";
      });
      cohort = candidates.find((row) => hh69CohortPhase(row, now) === "open") ?? candidates[0] ?? null;
    }

    const { data: settingsRow, error: settingsError } = await settingsQuery;
    if (settingsError) console.error("[hh69] settings failed:", settingsError.code, settingsError.message);
    const settings = (settingsRow as Hh69Settings | null) ?? defaultSettings;

    if (cohortFailed) return { ...empty, loadFailed: true, settings };
    if (!cohort) return { ...empty, settings };

    const { data: availability, error: availabilityError } = await db.rpc("get_availability", { p_cohort_id: cohort.id });
    if (availabilityError) {
      console.error("[hh69] get_availability failed:", availabilityError.code, availabilityError.message);
      return { ...empty, cohort, loadFailed: true, settings };
    }
    if (!availability) return { ...empty, settings };

    const snapshot = availability as Hh69Availability;
    return {
      askedForCohort: Boolean(cohortParam),
      availability: snapshot,
      cohort,
      loadFailed: false,
      phase: hh69CohortPhase(cohort, Date.parse(snapshot.server_now) || now),
      preview: false,
      settings,
    };
  } catch (error) {
    console.error("[hh69] public page failed:", error instanceof Error ? error.message : error);
    return { ...empty, loadFailed: true };
  }
});
