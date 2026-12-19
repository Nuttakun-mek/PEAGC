import { redirect } from "next/navigation";

import { HH69_PATH } from "@/lib/hh69/types";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * /half-half-69 — the first link that was shared (2569). Sign-up now lives at /enroll/<link name>,
 * so this forwards to /enroll, keeping ?c=<cohort id>, ?bypass and ?preview.
 */
export default async function Hh69LegacyPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const params = new URLSearchParams();
  for (const key of ["c", "bypass", "preview"]) {
    const value = query[key];
    const text = Array.isArray(value) ? value[0] : value;
    if (text) params.set(key, text);
  }
  const search = params.toString();
  redirect(`${HH69_PATH}${search ? `?${search}` : ""}`);
}
