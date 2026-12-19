"use server";

import { getSessionUser } from "@/lib/auth/session";
import { getStaffClub } from "@/lib/auth/staff";
import { type DirectUploadGrant, issueDirectUpload } from "@/lib/files/direct-receive";
import { type DirectUploadTarget, directUploadCategory, isDirectUploadTarget, kindFromMime } from "@/lib/files/direct-upload";
import { scoringRoles } from "@/lib/scoring/data";
import { createAdminClient } from "@/lib/supabase/admin";
import { logDbError } from "@/lib/supabase/errors";

export type DirectUploadRequest = {
  /** Real type of the file (sniffed in the browser); the server checks the bytes again later. */
  contentType: string;
  /** Slips: the payment purpose, used as the path category. */
  purpose?: string | null;
  size: number;
  target: DirectUploadTarget;
};

/**
 * Signed upload URL for a file too big to send inside a form (Vercel's 4.5 MB request limit).
 * Slips: any signed-in member. Scorecards: scoring staff, in their club's folder. The returned
 * ticket is bound to the caller; the form sends it back and the server finalizes the object.
 * Any failure returns `ok: false` and the browser falls back to sending the file in the form.
 */
export async function requestDirectUpload(request: DirectUploadRequest): Promise<DirectUploadGrant> {
  if (!request || !isDirectUploadTarget(request.target) || typeof request.size !== "number") {
    return { ok: false, reason: "unavailable" };
  }

  try {
    const admin = createAdminClient();
    let userId: string;
    let category: string | null;

    if (request.target === "scorecard") {
      const staff = await getStaffClub(scoringRoles);
      if (staff.status !== "ok") return { ok: false, reason: "not-allowed" };
      userId = staff.userId;
      category = directUploadCategory("scorecard", { clubId: staff.clubId });
    } else {
      const user = await getSessionUser();
      if (!user) return { ok: false, reason: "not-allowed" };
      const { data: member, error } = await admin.from("members").select("id").eq("user_id", user.id).is("archived_at", null).limit(1).maybeSingle();
      if (error) logDbError("uploads.request member", error);
      if (!member) return { ok: false, reason: "not-allowed" };
      userId = user.id;
      category = directUploadCategory("slip", { purpose: request.purpose });
    }
    if (!category) return { ok: false, reason: "not-allowed" };

    return await issueDirectUpload(admin, { category, kind: kindFromMime(request.contentType), size: request.size, target: request.target, userId });
  } catch (error) {
    console.error("[uploads] direct upload request:", error instanceof Error ? error.message : String(error));
    return { ok: false, reason: "unavailable" };
  }
}
