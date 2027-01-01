"use server";

import { revalidatePath } from "next/cache";

import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

// The learner's own tools (migration 20261223110000): a new calendar link, and stars for a class.
// Both answer the form in place (useActionState) instead of moving the page.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CalendarLinkState = { status: "idle" } | { status: "done"; token: string } | { message: string; status: "error" };

/** "สร้างลิงก์ใหม่": a new secret calendar link; the old one stops working. */
export async function newCalendarLink(): Promise<CalendarLinkState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { message: "เข้าสู่ระบบใหม่อีกครั้ง", status: "error" };
  const { data, error } = await supabase.rpc("new_calendar_token");
  if (error || typeof data !== "string") {
    if (error && classifyDbError(error) !== "schema-outdated") logDbError("member.newCalendarLink", error);
    return { message: error ? "สร้างลิงก์ไม่สำเร็จ ลองอีกครั้ง" : "สร้างลิงก์ได้เมื่อผู้ดูแลอนุมัติสมาชิกแล้ว", status: "error" };
  }
  revalidatePath("/member/lessons");
  return { status: "done", token: data };
}

export type RateClassState = { status: "idle" } | { stars: number; status: "done" } | { message: string; status: "error" };

/** rate_class answer → what the learner reads. */
const rateMessages: Record<string, string> = {
  "bad-stars": "เลือกจำนวนดาว 1 ถึง 5 ดวง",
  "comment-too-long": "ความเห็นยาวได้ไม่เกิน 300 ตัวอักษร",
  "not-found": "ไม่พบคาบนี้",
  "not-rateable": "ให้คะแนนได้เฉพาะคาบที่มาเรียนแล้ว",
  "too-early": "ให้คะแนนได้เมื่อคาบเรียนจบแล้ว",
  "too-late": "เลย 7 วันหลังคาบเรียนแล้ว ให้คะแนนไม่ได้",
};

/** "ส่งคะแนน": 1–5 stars and an optional comment for a class the learner came to. */
export async function rateClass(_previous: RateClassState, formData: FormData): Promise<RateClassState> {
  const seat = String(formData.get("seat") ?? "");
  const stars = Number(formData.get("stars"));
  const comment = String(formData.get("comment") ?? "").trim();
  if (!UUID.test(seat)) return { message: rateMessages["not-found"], status: "error" };
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return { message: rateMessages["bad-stars"], status: "error" };
  if (comment.length > 300) return { message: rateMessages["comment-too-long"], status: "error" };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { message: "เข้าสู่ระบบใหม่อีกครั้ง", status: "error" };
  const { data, error } = await supabase.rpc("rate_class", { given_comment: comment || null, given_stars: stars, target_seat: seat });
  if (error) {
    if (classifyDbError(error) !== "schema-outdated") logDbError("member.rateClass", error);
    return { message: "บันทึกคะแนนไม่สำเร็จ ลองอีกครั้ง", status: "error" };
  }
  if (data !== "rated") return { message: rateMessages[String(data)] ?? "บันทึกคะแนนไม่สำเร็จ ลองอีกครั้ง", status: "error" };
  // No page refresh: the form keeps its thank-you in place; the next visit reads the rating.
  return { stars, status: "done" };
}
