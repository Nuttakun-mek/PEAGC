import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Hh69ClosedPage } from "@/components/hh69/public-closed";
import { hh69FindCurrentSlug, hh69LoadPublicSettings } from "@/lib/hh69/public-server";
import { hh69CohortPath } from "@/lib/hh69/types";
import { isAuthBypassEnabled } from "@/lib/supabase/env";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export const metadata: Metadata = {
  description: "สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค",
  robots: { follow: false, index: false },
};

/**
 * /enroll — opens the cohort that is taking sign-ups now (or the next one), at its own link
 * /enroll/<slug>. `?c=<cohort id>` (from the first links that were shared) opens that cohort.
 */
export default async function Hh69CurrentPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const bypass = first(query.bypass);
  if (bypass && isAuthBypassEnabled()) {
    const preview = first(query.preview);
    redirect(`${hh69CohortPath("sample")}?bypass=${encodeURIComponent(bypass)}${preview ? `&preview=${encodeURIComponent(preview)}` : ""}`);
  }

  const slug = await hh69FindCurrentSlug(first(query.c));
  if (slug) redirect(hh69CohortPath(slug));

  const settings = await hh69LoadPublicSettings();
  return <Hh69ClosedPage contactText={settings.contact_text} pageTitle={settings.page_title} reason="none" showCurrentLink={false} />;
}
