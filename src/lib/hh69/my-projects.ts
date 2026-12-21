import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";

import { type MyProjectWithBoard, sampleClassBoards, withBoards } from "./class-board";
import { loadMyClassBoards } from "./class-board-load";
import { type MyProjectLessonRow, myProjects } from "./project-flow";

/** The signed-in member's classes in sign-up projects (public.my_project_lessons) and what they may change; none when it cannot be read. */
export async function loadMyProjects(supabase: SupabaseClient): Promise<MyProjectWithBoard[]> {
  const [{ data, error }, { boards }] = await Promise.all([supabase.rpc("my_project_lessons"), loadMyClassBoards(supabase)]);
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("member.project_lessons", error);
    return [];
  }
  return withBoards(myProjects((data ?? []) as MyProjectLessonRow[], Date.now()), boards);
}

/** Preview data (bypass mode). */
export function sampleMyProjects(nowMs: number): MyProjectWithBoard[] {
  const day = 86_400_000;
  const start = Math.floor(nowMs / day) * day + 10 * 3_600_000;
  const rows: MyProjectLessonRow[] = [-7, -3, 1, 4, 8].map((offset, index) => ({
    booking_id: "sample",
    coach: "โปรสมชาย",
    ends_at: new Date(start + offset * day + 3_600_000).toISOString(),
    group_starts_at: new Date(start - 7 * day).toISOString(),
    kind: "regular",
    location: "สนามไดรฟ์กอล์ฟตัวอย่าง",
    project: "โครงการกอล์ฟตัวอย่าง",
    seat_id: `sample-${index}`,
    seat_status: offset < 0 ? "attended" : "booked",
    session_count: 5,
    session_index: index + 1,
    session_status: "scheduled",
    starts_at: new Date(start + offset * day).toISOString(),
  }));
  return withBoards(myProjects(rows, nowMs), sampleClassBoards(nowMs));
}
