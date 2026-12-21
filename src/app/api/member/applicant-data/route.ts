import type { Hh69ApplicantDraft } from "@/lib/hh69/validation";
import { createClient } from "@/lib/supabase/server";

const HEADERS = { "Cache-Control": "private, no-store" };

/** The signed-in member's own data for the course application form (their row only, through their session); null when there is none. */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json(null, { headers: HEADERS });

  const { data, error } = await supabase
    .from("members")
    .select("first_name, last_name, nickname, employee_code, association_member_code, phone, line_id")
    .eq("user_id", user.id)
    .is("archived_at", null)
    .limit(1)
    .maybeSingle();
  if (error) console.error("[applicant-data] member lookup failed:", error.code, error.message);
  if (!data?.employee_code) return Response.json(null, { headers: HEADERS });

  const draft: Partial<Hh69ApplicantDraft> = {
    emp_id: data.employee_code,
    first_name: data.first_name ?? "",
    last_name: data.last_name ?? "",
    line_id: data.line_id ?? "",
    member_no: data.association_member_code ?? "",
    nickname: data.nickname ?? "",
    phone: data.phone ?? "",
  };
  return Response.json(draft, { headers: HEADERS });
}
