import Link from "next/link";
import { headers } from "next/headers";
import { ArrowLeft } from "lucide-react";

import { type Hh69CopySource, Hh69CopyFromProject } from "@/components/hh69/admin-copy-from";
import { Hh69NewProjectForm } from "@/components/hh69/admin-new-project";
import { Hh69AdminNotices } from "@/components/hh69/admin-project";
import { hh69SectionTitle } from "@/components/hh69/admin-ui";
import { card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { publicOrigin } from "@/lib/auth/recovery";
import { hh69AdminHref, hh69CopySuggestion, hh69SchemaMissing } from "@/lib/hh69/admin";
import { hh69LoadCohorts, hh69LoadSettings, hh69LoadSlugs } from "@/lib/hh69/admin-data";
import { hh69SampleCohorts, hh69SampleSettings } from "@/lib/hh69/admin-sample";
import { hh69Session } from "@/lib/hh69/db";
import { HH69_ADMIN_PATH, type Hh69Cohort, type Hh69Settings } from "@/lib/hh69/types";

type Hh69NewProjectPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const FALLBACK_PAGE: Hh69Settings = {
  contact_text: "สอบถามเพิ่มเติม ติดต่อเลขานุการชมรมกอล์ฟ",
  page_title: "สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค",
};

/**
 * /admin/enroll/new — create a project. When there are projects already, copying one comes first
 * (the same "ทำสำเนา" as on a project's page); otherwise three steps on one form. The page text of a
 * new project starts from the latest project's.
 */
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
  let projects: Hh69Cohort[] = [];
  /** Link names in use in every club, so a suggested copy name is free (a taken one is still refused on save). */
  let takenSlugs: string[] = [];
  if (bypass) {
    pageDefaults = hh69SampleCohorts[0] ?? hh69SampleSettings;
    projects = hh69SampleCohorts;
    takenSlugs = projects.map((item) => item.slug);
  } else {
    const db = await hh69Session();
    const [cohorts, settings, slugs] = await Promise.all([hh69LoadCohorts(db, access.clubId), hh69LoadSettings(db), hh69LoadSlugs(db)]);
    projects = cohorts.data;
    takenSlugs = slugs.data;
    const latest = cohorts.data[0];
    pageDefaults = latest ? { contact_text: latest.contact_text, page_title: latest.page_title } : (settings.data ?? FALLBACK_PAGE);
    schemaMissing = hh69SchemaMissing(cohorts.error) || hh69SchemaMissing(settings.error);
  }

  const requestHeaders = await headers();
  const origin = publicOrigin(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"), requestHeaders.get("x-forwarded-proto"));
  const status = typeof params.status === "string" ? params.status : undefined;
  const returnTo = hh69AdminHref({ bypass, newCohort: true });
  // Test projects are for trying things out: a new project starts from a real one.
  const sources: Hh69CopySource[] = projects
    .filter((item) => !item.is_test)
    .map((item) => ({ id: item.id, suggestions: { copy: hh69CopySuggestion(item, takenSlugs, "copy"), test: hh69CopySuggestion(item, takenSlugs, "test") }, title: item.title }));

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

        {sources.length ? (
          <section aria-labelledby="copy-title" className={`mt-3 ${card} grid gap-3`}>
            <div>
              <h1 className={hh69SectionTitle} id="copy-title">
                สร้างโครงการใหม่
              </h1>
              <p className="mt-1 text-sm text-ink-muted">
                <strong className="font-semibold text-ink">ทำสำเนาจากโครงการเดิม</strong> เร็วที่สุด: ได้การตั้งค่าทั้งหมด (ข้อกำหนด ช่วงเปิดรับ ข้อความหน้าสมัคร) และกลุ่มเรียนพร้อมวันใหม่ ไม่คัดลอกรายชื่อผู้สมัคร
              </p>
            </div>
            <Hh69CopyFromProject disabled={bypass} returnTo={returnTo} sources={sources} />
          </section>
        ) : null}

        <section aria-labelledby="new-title" className={`mt-4 ${card}`}>
          {sources.length ? (
            <h2 className={hh69SectionTitle} id="new-title">
              หรือเริ่มใหม่ทั้งหมด
            </h2>
          ) : (
            <h1 className={hh69SectionTitle} id="new-title">
              สร้างโครงการใหม่
            </h1>
          )}
          <p className="mb-4 mt-1 text-sm text-ink-muted">
            3 ขั้นตอน ยังไม่เผยแพร่จนกว่าจะเปิด &quot;เผยแพร่&quot; · สร้างแล้วจะไปหน้าเพิ่มกลุ่มเรียนต่อ
          </p>
          <Hh69NewProjectForm disabled={bypass} origin={origin} pageDefaults={pageDefaults} returnTo={returnTo} />
        </section>
      </div>
    </main>
  );
}
