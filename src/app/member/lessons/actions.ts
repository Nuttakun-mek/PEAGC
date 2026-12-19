"use server";

import { rpcErrorCode } from "@/lib/lessons/errors";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

// /member/lessons actions added in round 3. The RPC checks that the order is the caller's, still
// waits for payment and has no slip, and writes the audit row.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** cancel_lesson_package_order error code → /member/lessons?status= key. */
const cancelOrderStatus: Record<string, string> = {
  NOT_MEMBER: "member-not-approved",
  NOT_PENDING: "package-order-closed",
  NO_ENROLLMENT: "package-order-closed",
  PAYMENT_IN_REVIEW: "package-order-in-review",
  SLIP_UPLOADED: "package-order-has-slip",
};

/** "ยกเลิกคำสั่งซื้อ": a package order waiting for payment, no slip sent yet. */
export async function cancelLessonPackageOrder(formData: FormData) {
  const enrollmentId = String(formData.get("enrollmentId") ?? "").trim();
  if (!UUID.test(enrollmentId)) {
    redirect("/member/lessons?status=package-order-closed#credits");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login?next=/member/lessons");
  }

  const { error } = await supabase.rpc("cancel_lesson_package_order", { p_enrollment_id: enrollmentId });
  if (error) {
    const code = rpcErrorCode(error.message);
    const status =
      classifyDbError(error) === "schema-outdated" ? "package-unavailable" : (code && cancelOrderStatus[code]) || "package-order-cancel-failed";
    if (status === "package-order-cancel-failed") logDbError("member.cancelLessonPackageOrder", error);
    redirect(`/member/lessons?status=${status}${status === "package-order-cancel-failed" ? `&pay=${enrollmentId}#pay-${enrollmentId}` : "#credits"}`);
  }

  redirect("/member/lessons?status=package-order-cancelled#credits");
}
