import Link from "next/link";
import { redirect } from "next/navigation";

import { Hh69AdminNotices, Hh69AdminProjectCard } from "@/components/hh69/admin-project";
import { PageHeader } from "@/components/ui/page-header";
import { buttonPrimary, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { requireAdminArea } from "@/lib/auth/admin-area";
import { type Hh69ProjectTotals, hh69AdminCohortPhase, hh69AdminHref, hh69Now, hh69ProjectTotals, hh69SchemaMissing, isHh69Id } from "@/lib/hh69/admin";
import { hh69LoadCohorts, hh69LoadProjectRounds } from "@/lib/hh69/admin-data";
import { hh69AdminSample, hh69SampleCohorts } from "@/lib/hh69/admin-sample";
import { hh69Session } from "@/lib/hh69/db";
import { HH69_ADMIN_PATH, type Hh69Cohort } from "@/lib/hh69/types";
import { appIcons } from "@/lib/icons";
import { collectLoadErrors } from "@/lib/supabase/errors";

type Hh69ProjectsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Links from before projects had their own pages: ?c=<id>&tab=… opened a cohort, ?new=1 the new form. */
function legacyTarget(params: Record<string, string | string[] | undefined>) {
  const rest = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string" && key !== "c" && key !== "new") rest.set(key, key === "tab" && value === "cohort" ? "settings" : value);
  }
  const search = rest.toString() ? `?${rest.toString()}` : "";
  if (isHh69Id(params.c)) return `${HH69_ADMIN_PATH}/${params.c}${search}`;
  if (params.new === "1") {
    rest.delete("tab");
    return `${HH69_ADMIN_PATH}/new${rest.toString() ? `?${rest.toString()}` : ""}`;
  }
  return null;
}

/**
 * /admin/enroll — every sign-up project (โครงการ) of the club. Each card opens the project's own
 * page, where its groups, applicants, settings and PDPA clean-up live.
 */
export default async function Hh69ProjectsPage({ searchParams }: Hh69ProjectsPageProps) {
  const params = await searchParams;
  const legacy = legacyTarget(params);
  if (legacy) redirect(legacy);

  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: HH69_ADMIN_PATH,
    requiredRole: "admin",
    searchParams: { bypass: typeof params.bypass === "string" ? params.bypass : undefined },
  });
  await requireAdminArea("lessons", access);

  const bypass = access.isBypass;
  const now = hh69Now();
  let cohorts: Hh69Cohort[] = [];
  let totals = new Map<string, Hh69ProjectTotals>();
  let failed = false;
  let loadError: ReturnType<typeof collectLoadErrors> = null;
  let schemaMissing = false;

  if (bypass) {
    cohorts = hh69SampleCohorts;
    totals = hh69ProjectTotals(cohorts.flatMap((cohort) => hh69AdminSample(cohort.id).rounds));
  } else {
    const db = await hh69Session();
    const loaded = await hh69LoadCohorts(db, access.clubId);
    cohorts = loaded.data;
    const rounds = loaded.error ? null : await hh69LoadProjectRounds(db, cohorts.map((cohort) => cohort.id));
    if (rounds && !rounds.error) totals = hh69ProjectTotals(rounds.data);
    const issues = [
      { error: loaded.error, label: "โครงการ" },
      { error: rounds?.error ?? null, label: "กลุ่มเรียน" },
    ];
    failed = Boolean(loaded.error);
    schemaMissing = issues.some((issue) => hh69SchemaMissing(issue.error));
    loadError = schemaMissing ? null : collectLoadErrors("admin.enroll", issues);
  }

  const AddIcon = appIcons.add;
  const createHref = hh69AdminHref({ bypass, newCohort: true });
  const status = typeof params.status === "string" ? params.status : undefined;

  return (
    <main className="px-4 py-6 text-ink sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-7xl">
        <PageHeader
          actions={
            <Link className={buttonPrimary} href={createHref}>
              <AddIcon className="size-4" aria-hidden="true" />
              สร้างโครงการ
            </Link>
          }
          description="รับสมัครคอร์สเรียนกอล์ฟผ่านลิงก์สาธารณะ ไม่ต้องเข้าสู่ระบบ ใครยืนยันก่อนได้ก่อน · แต่ละโครงการมีลิงก์ กลุ่มเรียน ผู้สมัคร และการตั้งค่าของตัวเอง"
          title="รับสมัครเรียน"
        />

        <Hh69AdminNotices bypass={bypass} loadError={loadError} schemaMissing={schemaMissing} status={status} />

        {cohorts.length ? (
          <section aria-labelledby="hh69-projects" className="mt-6">
            <h2 className="sr-only" id="hh69-projects">
              โครงการทั้งหมด
            </h2>
            <p className="mb-3 text-sm text-ink-muted">โครงการทั้งหมด {cohorts.length} โครงการ · ล่าสุดอยู่บน · กดที่โครงการเพื่อจัดการ</p>
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {cohorts.map((cohort) => (
                <Hh69AdminProjectCard
                  cohort={cohort}
                  href={hh69AdminHref({ bypass, cohort: cohort.id })}
                  key={cohort.id}
                  phase={hh69AdminCohortPhase(cohort, now)}
                  totals={totals.get(cohort.id) ?? { booked: 0, capacity: 0, openRounds: 0, rounds: 0 }}
                />
              ))}
            </ul>
          </section>
        ) : !failed ? (
          <section className={`mt-6 ${card} grid justify-items-center gap-3 py-10 text-center`}>
            <h2 className="text-h3 font-semibold text-ink">ยังไม่มีโครงการ</h2>
            <p className="max-w-xl text-sm text-ink-muted">
              สร้างโครงการแรก ตั้งชื่อลิงก์สมัคร จำนวนครั้งที่เรียน และช่วงเปิดรับ แล้วเพิ่มกลุ่มเรียนในโครงการนั้น ปีถัดไปสร้างโครงการใหม่ได้ด้วยลิงก์ใหม่
            </p>
            <Link className={buttonPrimary} href={createHref}>
              <AddIcon className="size-4" aria-hidden="true" />
              สร้างโครงการ
            </Link>
          </section>
        ) : null}
      </div>
    </main>
  );
}
