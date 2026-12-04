import type { Metadata } from "next";

import { CLUB_NAME } from "@/components/brand";
import { Hh69ClosedPage } from "@/components/hh69/public-closed";
import { Hh69Wizard } from "@/components/hh69/public-wizard";
import { formatThaiDateTime } from "@/lib/display";
import { hh69LoadPublicPage } from "@/lib/hh69/public-server";
import { hh69CohortPath } from "@/lib/hh69/types";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function load({ params, searchParams }: PageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  return { page: await hh69LoadPublicPage(decodeURIComponent(slug), first(query.bypass), first(query.preview)), slug };
}

/** Thai title and description for the link preview in LINE groups. */
export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const { page, slug } = await load(props);
  const title = page.settings.page_title;
  const cohort = page.cohort;
  const description = !cohort
    ? "ไม่พบหน้าสมัครนี้ ตรวจลิงก์จากประกาศของชมรมอีกครั้ง"
    : page.phase === "before" && cohort.open_at
      ? `${cohort.title} · เปิดรับ ${formatThaiDateTime(cohort.open_at)} · ที่นั่งจำกัด ใครยืนยันก่อนได้ก่อน`
      : page.phase === "open"
        ? `${cohort.title} · เปิดรับสมัครแล้ว ที่นั่งจำกัด ใครยืนยันก่อนได้ก่อน`
        : `${cohort.title} · ปิดรับสมัครแล้ว`;
  const url = hh69CohortPath(cohort?.slug ?? slug);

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
    robots: page.preview || !cohort || cohort.is_test ? { follow: false, index: false } : undefined,
    title: { absolute: title },
    twitter: { card: "summary_large_image", description, title },
  };
}

/**
 * /enroll/<slug> — public sign-up for one cohort (no login, first come first served). Each cohort
 * names its own link on its admin "ตั้งค่าโครงการ" tab (e.g. half-half-70). The page loads the cohort once;
 * after that the wizard keeps the seat numbers fresh from /api/half-half-69/availability. /enroll is
 * excluded from proxy.ts (no session refresh).
 */
export default async function Hh69CohortPage(props: PageProps) {
  const { page, slug } = await load(props);
  const { cohort, availability, settings } = page;
  const here = hh69CohortPath(cohort?.slug ?? slug);

  if (page.loadFailed && !(cohort && availability)) {
    return <Hh69ClosedPage contactText={settings.contact_text} pageTitle={settings.page_title} reason="failed" reloadHref={here} showCurrentLink={false} />;
  }
  if (!cohort || !availability) {
    return <Hh69ClosedPage contactText={settings.contact_text} pageTitle={settings.page_title} reason="missing" showCurrentLink />;
  }
  if (page.phase === "after" || page.phase === "closed") {
    return <Hh69ClosedPage cohortTitle={cohort.title} contactText={settings.contact_text} pageTitle={settings.page_title} reason="closed" showCurrentLink />;
  }

  return (
    <Hh69Wizard
      cohort={cohort}
      contactText={settings.contact_text}
      initialAvailability={availability}
      key={cohort.id}
      pageTitle={settings.page_title}
      preview={page.preview}
    />
  );
}
