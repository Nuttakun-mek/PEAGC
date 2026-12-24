import "server-only";

import { headers } from "next/headers";

import { publicOrigin } from "@/lib/auth/recovery";
import { logDbError } from "@/lib/supabase/errors";

import { hh69SchemaMissing } from "./admin";
import type { Hh69Db } from "./admin-data";
import { classCheckInPath } from "./class-checkin";

/**
 * The address the class's QR holds, made while check-in is open (hh69.class_checkin_token checks
 * the caller and the time). Null when it cannot be made now.
 */
export async function loadClassQrUrl(db: Hh69Db, sessionId: string): Promise<string | null> {
  const { data, error } = await db.rpc("class_checkin_token", { target_session: sessionId });
  if (error) {
    if (!hh69SchemaMissing(error) && !/^(TOO_EARLY|TOO_LATE|SESSION_CLOSED)/.test(error.message)) logDbError("hh69.class_checkin_token", error);
    return null;
  }
  if (typeof data !== "string" || !data) return null;
  const requestHeaders = await headers();
  const origin = publicOrigin(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"), requestHeaders.get("x-forwarded-proto"));
  return `${origin}${classCheckInPath(data)}`;
}
