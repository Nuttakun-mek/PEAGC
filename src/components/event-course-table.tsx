import { EventCourseScorecard } from "@/components/event-course-scorecard";
import { card } from "@/components/ui/styles";
import { teesInUse } from "@/lib/scoring/courses";
import { createAdminClient } from "@/lib/supabase/admin";
import { logDbError } from "@/lib/supabase/errors";

type EventCourse = {
  course_tee_id: string | null;
  division_tees: Record<string, string> | null;
  entry_divisions: string[] | null;
  golf_courses: { golf_course_tees: { archived_at: string | null; id: string; name: string; par: number[]; stroke_index: number[]; yards: number[] | null }[]; name: string } | null;
};

/** The holes of the course for the public event page: par, difficulty and yards of every tee in use, and who plays it. */
export async function EventCourseTable({ eventId }: { eventId: string }) {
  const { data, error } = await createAdminClient()
    .from("events")
    .select("course_tee_id, division_tees, entry_divisions, golf_courses(name, golf_course_tees(id, name, par, stroke_index, yards, archived_at))")
    .eq("id", eventId)
    .maybeSingle();
  if (error) logDbError("public.course", error);
  const event = data as unknown as EventCourse | null;
  const used = teesInUse(event?.golf_courses?.golf_course_tees ?? [], {
    defaultTeeId: event?.course_tee_id ?? null,
    divisionTees: event?.division_tees ?? {},
    divisions: event?.entry_divisions ?? [],
  });
  if (!used.length) return null;

  return (
    <section aria-labelledby="course-title" className={card}>
      <h2 className="text-h2 font-semibold text-ink" id="course-title">พาร์และความยากของแต่ละหลุม</h2>
      <p className="mt-1 text-base text-ink-muted">{event!.golf_courses!.name} · SI คือลำดับความยาก เลข 1 ยากที่สุด</p>
      <div className={`mt-4 grid gap-6 ${used.length > 1 ? "sm:grid-cols-2" : ""}`}>
        {used.map(({ divisions, tee }) => (
          <div data-course-tee={tee.name} key={tee.id}>
            <h3 className="mb-2 text-h3 font-semibold text-ink">
              {tee.name}
              {divisions.length ? <span className="font-normal text-ink-muted"> สำหรับ{divisions.join(" ")}</span> : null}
            </h3>
            <EventCourseScorecard pars={tee.par} strokeIndex={tee.stroke_index} yards={tee.yards} />
          </div>
        ))}
      </div>
    </section>
  );
}
