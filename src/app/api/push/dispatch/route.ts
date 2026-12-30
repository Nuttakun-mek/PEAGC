import { NextResponse } from "next/server";
import { sendNotification } from "web-push";

import { pushConfig } from "@/lib/push/config";
import { dispatchId, pushDeviceGone, pushPayload } from "@/lib/push/payload";
import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";

export const maxDuration = 30;

type Claimed = { auth: string; body: string | null; endpoint: string; link?: string | null; notification_type: string; p256dh: string; subject: string | null };

/**
 * The database (pg_net, on every new member notification of someone with a device) posts
 * `{ "id": "<notification id>" }` here. No secret: claim_push_notification hands a notification
 * out once, and only while it is under 10 minutes old, so a repeated or forged call cannot send
 * anything new. The answer holds counts only: no names, addresses or devices.
 */
export async function POST(request: Request) {
  const config = pushConfig();
  if (!config) return NextResponse.json({ skipped: "not-configured" }, { status: 202 });

  let id: string | null = null;
  try {
    id = dispatchId(await request.json());
  } catch {
    id = null;
  }
  if (!id) return NextResponse.json({ error: "bad-request" }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("claim_push_notification", { p_id: id });
  if (error) {
    if (classifyDbError(error) === "schema-outdated") return NextResponse.json({ skipped: "migration-not-applied" }, { status: 202 });
    logDbError("push.claim", error);
    return NextResponse.json({ error: "claim-failed" }, { status: 500 });
  }
  const rows = (data ?? []) as Claimed[];
  if (!rows.length) return NextResponse.json({ sent: 0 });

  const payload = JSON.stringify(pushPayload(rows[0], id));
  const options = { TTL: 24 * 3600, urgency: "normal" as const, vapidDetails: { privateKey: config.privateKey, publicKey: config.publicKey, subject: config.subject } };
  let sent = 0;
  let gone = 0;
  let failed = 0;
  await Promise.all(
    rows.map(async (row) => {
      try {
        await sendNotification({ endpoint: row.endpoint, keys: { auth: row.auth, p256dh: row.p256dh } }, payload, options);
        sent += 1;
        await admin.rpc("push_delivery_result", { p_endpoint: row.endpoint, p_gone: false });
      } catch (sendError) {
        const statusCode = (sendError as { statusCode?: number }).statusCode;
        if (pushDeviceGone(statusCode)) {
          gone += 1;
          await admin.rpc("push_delivery_result", { p_endpoint: row.endpoint, p_gone: true });
        } else {
          failed += 1;
          console.error("[push] send failed", statusCode ?? "no-status");
        }
      }
    }),
  );
  return NextResponse.json({ failed, gone, sent });
}
