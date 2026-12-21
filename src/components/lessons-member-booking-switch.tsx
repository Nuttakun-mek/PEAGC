import { setModuleEnabled } from "@/app/admin/settings/actions";
import { SettingsModuleSwitch } from "@/components/settings-module-switch";
import { StatusBadge } from "@/components/ui/status-badge";
import { card } from "@/components/ui/styles";
import { moduleCatalog } from "@/lib/modules";

/**
 * The members' switch for club courses, on the page where the courses are kept (the same switch as
 * on /admin/settings). Classes of a sign-up project do not depend on it.
 */
export function LessonsMemberBookingSwitch({ canManage, enabled, tab }: { canManage: boolean; enabled: boolean; tab: "courses" | "packages" }) {
  const label = moduleCatalog.find((item) => item.key === "lessons")?.label ?? "";
  return (
    <section aria-labelledby="member-booking-title" className={`${card} mt-6 flex items-start justify-between gap-4`} id="member-booking">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-h3 font-semibold text-ink" id="member-booking-title">
            ให้สมาชิกจองคอร์สเอง
          </h2>
          <StatusBadge kind="module" status={enabled ? "on" : "off"}>
            {enabled ? "เปิดอยู่" : "ปิดอยู่"}
          </StatusBadge>
        </div>
        <p className="mt-1 text-sm text-ink-muted">ใช้กับคอร์สของชมรมในหน้านี้เท่านั้น คาบของโครงการรับสมัคร เช่น กอล์ฟคนละครึ่ง สมาชิกเห็นและย้ายได้ตามกติกาของโครงการ แม้ปิดสวิตช์นี้</p>
        {canManage ? null : <p className="mt-1 text-sm text-ink-muted">เฉพาะผู้ดูแลชมรมที่เปิดหรือปิดได้</p>}
      </div>
      <form action={setModuleEnabled} className="shrink-0">
        <input name="module" type="hidden" value="lessons" />
        <input name="enabled" type="hidden" value={enabled ? "false" : "true"} />
        <input name="returnTo" type="hidden" value={`/admin/lessons?tab=${tab}`} />
        <SettingsModuleSwitch disabled={!canManage} enabled={enabled} label={label} />
      </form>
    </section>
  );
}
