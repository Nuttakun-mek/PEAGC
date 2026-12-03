import type { Metadata } from "next";

import { CLUB_NAME } from "@/components/brand";
import { Hh69ClosedPage } from "@/components/hh69/public-closed";
import { Hh69Wizard } from "@/components/hh69/public-wizard";
import { formatThaiDateTime } from "@/lib/display";
import { hh69LoadPublicPage } from "@/lib/hh69/public-server";
import { hh69TurnstileSiteKey } from "@/lib/hh69/turnstile";
import { HH69_PATH } from "@/lib/hh69/types";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function load(searchParams: PageProps["searchParams"]) {
  const query = await searchParams;
  return hh69LoadPublicPage(first(query.c), first(query.bypass), first(query.preview));
}

/** Thai title and description for the link preview in LINE groups. */
export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const page = await load(searchParams);
  const title = page.settings.page_title;
  const cohort = page.cohort;
  const description = !cohort
    ? "ขณะนี้ยังไม่เปิดรับสมัคร ติดตามประกาศรุ่นถัดไปจากชมรม"
    : page.phase === "before" && cohort.open_at
      ? `${cohort.title} · เปิดรับ ${formatThaiDateTime(cohort.open_at)} · ที่นั่งจำกัด ใครยืนยันก่อนได้ก่อน`
      : page.phase === "open"
        ? `${cohort.title} · เปิดรับสมัครแล้ว ที่นั่งจำกัด ใครยืนยันก่อนได้ก่อน`
        : `${cohort.title} · ปิดรับสมัครแล้ว`;
  const url = cohort && page.askedForCohort ? `${HH69_PATH}?c=${cohort.id}` : HH69_PATH;

  return {
    alternates: { canonical: url },
    description,
    openGraph: {
      description,
      images: [{ alt: "ตราชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค (PEA Golf Club)", height: 630, url: "/opengraph-image.png", width: 1200 }],
      locale: "th_TH",
      siteName: CLUB_NAME,
      title,
      type: "website",
      url,
    },
    robots: page.preview ? { follow: false, index: false } : undefined,
    title: { absolute: title },
    twitter: { card: "summary_large_image", description, title },
  };
}

/**
 * /half-half-69 — public golf-lesson sign-up (no login, first come first served). The page loads
 * the current cohort once; after that the wizard keeps the seat numbers fresh from
 * /api/half-half-69/availability. This path is excluded from proxy.ts (no session refresh).
 */
export default async function Hh69Page({ searchParams }: PageProps) {
  const page = await load(searchParams);
  const { cohort, availability, settings } = page;

  if (page.loadFailed && !(cohort && availability)) {
    return <Hh69ClosedPage contactText={settings.contact_text} pageTitle={settings.page_title} reason="failed" showCurrentLink={false} />;
  }
  if (!cohort || !availability || page.phase === "after" || page.phase === "closed") {
    return (
      <Hh69ClosedPage
        cohortTitle={cohort?.title}
        contactText={settings.contact_text}
        pageTitle={settings.page_title}
        reason={cohort ? "closed" : "none"}
        showCurrentLink={page.askedForCohort}
      />
    );
  }

  return (
    <Hh69Wizard
      cohort={cohort}
      contactText={settings.contact_text}
      initialAvailability={availability}
      key={cohort.id}
      pageTitle={settings.page_title}
      preview={page.preview}
      turnstileSiteKey={page.preview ? null : hh69TurnstileSiteKey()}
    />
  );
}
