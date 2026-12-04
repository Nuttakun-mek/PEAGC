import Link from "next/link";
import { headers } from "next/headers";
import { ArrowLeft } from "lucide-react";

import { Hh69AdminCohortForm } from "@/components/hh69/admin-cohort-form";
import { Hh69AdminNotices } from "@/components/hh69/admin-project";
import { hh69SectionTitle } from "@/components/hh69/admin-ui";
import { card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { publicOrigin } from "@/lib/auth/recovery";
import { hh69AdminHref, hh69SchemaMissing } from "@/lib/hh69/admin";
import { hh69LoadCohorts, hh69LoadSettings } from "@/lib/hh69/admin-data";
import { hh69SampleCohorts, hh69SampleSettings } from "@/lib/hh69/admin-sample";
import { hh69Session } from "@/lib/hh69/db";
import { HH69_ADMIN_PATH, type Hh69Settings } from "@/lib/hh69/types";

type Hh69NewProjectPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const FALLBACK_PAGE: Hh69Settings = {
  contact_text: "สอบถามเพิ่มเติม ติดต่อเลขานุการชมรมกอล์ฟ",
  page_title: "สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค",
};

/** /admin/enroll/new — create a project. The page text starts from the latest project's. */
export default async function Hh69NewProjectPage({ searchParams }: Hh69NewProjectPageProps) {
  const params = await searchParams;
  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: `${HH69_ADMIN_PATH}/new`,
    requiredRole: "admin",
    searchParams: { bypass: typeof params.bypass === "string" ? params.bypass : undefined },
  });
  await requireAdminArea("lessons", access);
  const bypass = access.isBypass;

  let pageDefaults = FALLBACK_PAGE;
  let schemaMissing = false;
  if (bypass) {
    pageDefaults = hh69SampleCohorts[0] ?? hh69SampleSettings;
  } else {
    const db = await hh69Session();
    const [cohorts, settings] = await Promise.all([hh69LoadCohorts(db, access.clubId), hh69LoadSettings(db)]);
    const latest = cohorts.data[0];
    pageDefaults = latest ? { contact_text: latest.contact_text, page_title: latest.page_title } : (settings.data ?? FALLBACK_PAGE);
    schemaMissing = hh69SchemaMissing(cohorts.error) || hh69SchemaMissing(settings.error);
  }

  const requestHeaders = await headers();
  const origin = publicOrigin(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"), requestHeaders.get("x-forwarded-proto"));
  const status = typeof params.status === "string" ? params.status : undefined;

  return (
    <main className="px-4 py-6 text-ink sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-7xl">
        <Link
          className="inline-flex h-10 items-center gap-1.5 text-sm font-medium text-ink-muted underline-offset-4 hover:text-brand-600 hover:underline"
          href={hh69AdminHref({ bypass })}
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          โครงการทั้งหมด
        </Link>

        <Hh69AdminNotices bypass={bypass} loadError={null} schemaMissing={schemaMissing} status={status} />

        <section className={`mt-3 ${card}`}>
          <h1 className={hh69SectionTitle}>สร้างโครงการใหม่</h1>
          <p className="mb-4 mt-1 text-sm text-ink-muted">
            โครงการใหม่มีลิงก์สมัคร ช่วงเปิดรับ ข้อกำหนด และข้อความบนหน้าสมัครของตัวเอง ยังไม่เผยแพร่จนกว่าจะเปิด &quot;เผยแพร่&quot; · สร้างแล้วจะไปหน้าเพิ่มกลุ่มเรียนต่อ
          </p>
          <Hh69AdminCohortForm cohort={null} disabled={bypass} origin={origin} pageDefaults={pageDefaults} returnTo={hh69AdminHref({ bypass, newCohort: true })} />
        </section>
      </div>
    </main>
  );
}
