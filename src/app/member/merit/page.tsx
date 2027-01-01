import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { MeritStandings, meritYears } from "@/components/merit-standings";
import { buttonClass, card } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { publicPlayerName } from "@/lib/events/public";
import { bangkokDate } from "@/lib/lessons/booking";
import { computeOrderOfMerit, formatMeritPoints, thaiYear } from "@/lib/scoring/merit";
import { loadMeritSeason, loadMeritSettings } from "@/lib/scoring/merit-load";
import { createAdminClient } from "@/lib/supabase/admin";
import { logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

type PageProps = { searchParams: Promise<{ bypass?: string; year?: string }> };

export const dynamic = "force-dynamic";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <div className="mx-auto w-full max-w-2xl">
        <Link className="inline-flex items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600" href="/member">
          <ArrowLeft className="size-4" aria-hidden="true" />
          หน้าสมาชิก
        </Link>
        <h1 className="mt-2 text-[1.625rem] font-semibold leading-[2.125rem] text-brand-600">อันดับสะสมประจำปี</h1>
        {children}
      </div>
    </main>
  );
}

/** "อันดับสะสมประจำปี" for members, once staff open it. Names are shortened like public pages. */
export default async function MemberMeritPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const access = await resolveAccess({ allowBypassRole: "member", nextPath: "/member/merit", requiredRole: "member", searchParams: query });

  if (access.isBypass || !access.userId) {
    return (
      <Shell>
        <p className={`${card} mt-4 text-base text-ink-muted`}>หน้านี้ต้องเข้าสู่ระบบด้วยบัญชีสมาชิกจริง</p>
      </Shell>
    );
  }

  const supabase = await createClient();
  const { data: member, error } = await supabase
    .from("members")
    .select("id, club_id")
    .eq("user_id", access.userId)
    .is("archived_at", null)
    .limit(1)
    .maybeSingle();
  if (error) logDbError("member.merit", error);
  const settings = member ? await loadMeritSettings(supabase, member.club_id) : null;

  if (!member || !settings?.membersVisible) {
    return (
      <Shell>
        <div className={`${card} mt-4`} data-merit-closed>
          <p className="text-base text-ink">ชมรมยังไม่เปิดอันดับสะสมให้สมาชิกดู</p>
          <p className="mt-1 text-sm text-ink-muted">เมื่อเจ้าหน้าที่เปิดแล้ว อันดับจะขึ้นที่หน้านี้</p>
        </div>
      </Shell>
    );
  }

  const currentYear = Number(bangkokDate().slice(0, 4));
  const year = /^\d{4}$/.test(query.year ?? "") ? Number(query.year) : currentYear;
  // Members cannot read other members' results under RLS; the page checked membership above.
  const season = await loadMeritSeason(createAdminClient(), member.club_id, year);
  const rows = computeOrderOfMerit(settings, season.events);
  const names = new Map([...season.members.values()].map((item) => [item.id, { name: publicPlayerName(item.fullName, item.nickname) }]));
  const mine = rows.find((row) => row.memberId === member.id);
  const counted = season.events.filter((event) => event.weight > 0).length;

  return (
    <Shell>
      <nav aria-label="เลือกปี" className="mt-4 flex flex-wrap gap-2">
        {meritYears(season.years, currentYear).map((item) => (
          <Link
            aria-current={item === year ? "page" : undefined}
            className={buttonClass(item === year ? "primary" : "secondary", "sm")}
            href={`/member/merit?year=${item}`}
            key={item}
          >
            ปี {thaiYear(item)}
          </Link>
        ))}
      </nav>

      <section aria-label="อันดับของคุณ" className={`${card} mt-4`} data-merit-mine>
        {mine ? (
          <dl className="grid grid-cols-3 gap-3 text-center">
            <div>
              <dt className="text-xs font-medium text-ink-subtle">อันดับของคุณ</dt>
              <dd className="text-kpi font-semibold tabular-nums text-brand-600">{mine.tied ? `ร่วม ${mine.rank}` : mine.rank}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-ink-subtle">คะแนนสะสม</dt>
              <dd className="text-kpi font-semibold tabular-nums text-ink">{formatMeritPoints(mine.total)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-ink-subtle">ลงแข่ง</dt>
              <dd className="text-kpi font-semibold tabular-nums text-ink">{mine.played} นัด</dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-ink-muted">ปี {thaiYear(year)} คุณยังไม่มีคะแนน ลงแข่งรายการของชมรมเพื่อเก็บคะแนน</p>
        )}
      </section>

      <section aria-labelledby="merit-title" className="mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-h2 font-semibold text-ink" id="merit-title">ตารางอันดับ ปี {thaiYear(year)}</h2>
          <p className="text-sm text-ink-muted">
            จาก {counted} นัดที่ประกาศผลแล้ว{settings.bestOf > 0 ? ` · นับ ${settings.bestOf} นัดที่ดีที่สุด` : ""}
          </p>
        </div>
        {rows.length ? (
          <div className="mt-3">
            <MeritStandings bestOf={settings.bestOf} events={season.events} meId={member.id} names={names} rows={rows} />
            <p className="mt-2 text-xs text-ink-subtle">
              อันดับ 1 ได้ {settings.points[0] ?? 0} คะแนน ลดลงตามอันดับ บวก {settings.participationPoints} คะแนนทุกนัดที่ลงแข่ง · แตะชื่อเพื่อดูคะแนนแต่ละนัด
            </p>
          </div>
        ) : (
          <p className={`${card} mt-3 text-sm text-ink-muted`} data-merit-empty>ยังไม่มีการแข่งที่ประกาศผลในปีนี้</p>
        )}
      </section>
    </Shell>
  );
}
