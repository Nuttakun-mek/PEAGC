import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseSecretKey } from "@/lib/supabase/env";
import { logDbError } from "@/lib/supabase/errors";

import {
  DIRECT_UPLOAD_TICKET_TTL_MS,
  type DirectUploadTarget,
  type UploadSource,
  abandonedUploadFolders,
  directUploadTargets,
  extByKind,
  isDirectUploadRef,
  parseUploadPath,
  pickStaleUploads,
  slipPathCategories,
} from "./direct-upload";
import { type InspectedFile, type UploadProblem, buildObjectPath, inspectBytes, inspectUpload, uploadProblemMessages } from "./inspect";
import type { FileKind } from "./sniff";
import { type StoredFile, recordUploadedObject, storeInspectedFile } from "./store";
import { deriveUploadTicketKey, signUploadTicket, verifyUploadTicket } from "./upload-ticket";

function uploadTicketKey() {
  try {
    return deriveUploadTicketKey(getSupabaseSecretKey());
  } catch {
    return null;
  }
}

// ---------- 1. hand out a signed upload URL ----------

export type DirectUploadGrant =
  | { ok: true; expiresAt: number; path: string; signedUrl: string; ticket: string }
  | { ok: false; reason: "unavailable" | "not-allowed" | "too-large" | "unsupported" };

/**
 * Signed upload URL (Supabase Storage, valid 2 hours, no overwrite) for a new object at
 * `{category}/{yyyy}/{mm}/{uuid}.{ext}` in the target's private bucket, plus the ticket the form
 * sends back. The caller has already checked who is asking and chosen the category.
 */
export async function issueDirectUpload(
  admin: SupabaseClient,
  { category, kind, now = Date.now(), size, target, userId }: { category: string; kind: FileKind | null; now?: number; size: number; target: DirectUploadTarget; userId: string },
): Promise<DirectUploadGrant> {
  const rule = directUploadTargets[target];
  if (!(size > 0) || size > rule.maxBytes) return { ok: false, reason: "too-large" };
  if (!kind || !rule.allowed.includes(kind)) return { ok: false, reason: "unsupported" };
  const key = uploadTicketKey();
  if (!key) return { ok: false, reason: "unavailable" };

  const path = buildObjectPath(category, extByKind[kind], { now: new Date(now) });
  const { data, error } = await admin.storage.from(rule.bucket).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) {
    console.error(`[files] signed upload url ${rule.bucket}:`, error?.message ?? "no url");
    return { ok: false, reason: "unavailable" };
  }
  const expiresAt = now + DIRECT_UPLOAD_TICKET_TTL_MS;
  return { expiresAt, ok: true, path, signedUrl: data.signedUrl, ticket: signUploadTicket({ expiresAt, path, target, userId }, key) };
}

// ---------- 2. take the file of a submitted form (in the form, or already in storage) ----------

type StoreMeta = { category: string; clubId: string; pathCategory?: string; userId: string | null };
type StoreResult = { ok: true; stored: StoredFile } | { ok: false; error: "upload-failed" | "db-failed" };

export type ReceivedUpload = {
  ok: true;
  /** True when the browser uploaded the file straight to storage. */
  direct: boolean;
  file: InspectedFile;
  /** Deletes a direct upload that will not be recorded (nothing to do for a file sent in the form). */
  discard(): Promise<void>;
  /** Uploads the form's file, or records the object already in storage, in `files`. */
  store(meta: StoreMeta): Promise<StoreResult>;
};

export type ReceiveProblem = UploadProblem | "upload-missing";

export type ReceiveResult = ReceivedUpload | { ok: false; message: string; problem: ReceiveProblem };

const missingMessage = "ไม่พบไฟล์ที่อัปโหลด เลือกไฟล์แล้วส่งอีกครั้ง";

/**
 * Checks the file of a form for `target` (magic bytes, size, sha256). A direct upload must carry
 * a valid ticket issued to `userId` (and for scorecards a path in `clubId`'s folder), must not be
 * recorded already, and is downloaded and inspected like a form upload. An object that fails the
 * checks is deleted; tickets that are not the caller's never delete anything.
 * `userId` null = nobody is signed in (an entrant without an account): only a file inside the
 * form is taken, a ticket never is.
 */
export async function receiveUpload(
  admin: SupabaseClient,
  source: UploadSource,
  { clubId, target, userId }: { clubId?: string | null; target: DirectUploadTarget; userId: string | null },
): Promise<ReceiveResult> {
  const rule = directUploadTargets[target];

  if (!isDirectUploadRef(source)) {
    const inspected = await inspectUpload(source, { allowed: rule.allowed, maxBytes: rule.maxBytes });
    if (!inspected.ok) return inspected;
    return {
      direct: false,
      discard: async () => {},
      file: inspected.file,
      ok: true,
      store: (meta) => storeInspectedFile(admin, inspected.file, { ...meta, bucket: rule.bucket }),
    };
  }

  const missing = (): ReceiveResult => ({ message: missingMessage, ok: false, problem: "upload-missing" });
  if (!userId) return missing();
  const key = uploadTicketKey();
  const check = key ? verifyUploadTicket(source.directTicket, { clubId, key, target, userId }) : null;
  if (!check?.ok) {
    console.warn(`[files] direct upload ticket refused (${target}):`, check?.reason ?? "no key");
    return missing();
  }
  const path = check.claims.path;
  const bucket = admin.storage.from(rule.bucket);

  // Sent twice (double tap, back button): the first request recorded it and owns the object.
  const { data: taken, error: takenError } = await admin.from("files").select("id").eq("bucket", rule.bucket).eq("object_path", path).limit(1);
  if (takenError) {
    logDbError("files.direct_upload_taken", takenError);
    return missing();
  }
  if (taken?.length) return missing();

  const remove = async () => {
    const { error } = await bucket.remove([path]);
    if (error) console.error(`[files] remove refused upload ${rule.bucket}:`, error.message);
  };
  const reject = async (problem: UploadProblem): Promise<ReceiveResult> => {
    await remove();
    return { message: uploadProblemMessages[problem], ok: false, problem };
  };

  const { data: blob, error: downloadError } = await bucket.download(path);
  if (downloadError || !blob) return missing();
  if (blob.size > rule.maxBytes) return reject("too-large");
  const inspected = inspectBytes(new Uint8Array(await blob.arrayBuffer()), {
    allowed: rule.allowed,
    expectedExt: parseUploadPath(path)?.ext ?? "",
    maxBytes: rule.maxBytes,
  });
  if (!inspected.ok) return reject(inspected.problem);

  // After store() the object is recorded, already removed, or owned by a concurrent request that
  // recorded it first: discard() must leave it alone from then on.
  let settled = false;
  return {
    direct: true,
    discard: async () => {
      if (!settled) await remove();
    },
    file: inspected.file,
    ok: true,
    store: async ({ category, clubId: rowClubId, userId: rowUserId }) => {
      settled = true;
      return recordUploadedObject(admin, inspected.file, path, { bucket: rule.bucket, category, clubId: rowClubId, userId: rowUserId });
    },
  };
}

// ---------- 3. daily cleanup (cron) ----------

const LIST_PAGE = 1000;
const MAX_PAGES = 10;
// Keeps each `files` lookup URL short (paths are ~60 characters).
const BATCH = 50;

/**
 * Deletes direct uploads nobody finalized: objects older than a day under the upload folders of
 * this month and last month that no `files` row points at (the form was never sent, or the
 * server refused it and could not delete it). Objects with a `files` row are never touched.
 */
export async function purgeAbandonedUploads(admin: SupabaseClient, now = new Date()) {
  let checked = 0;
  let removed = 0;
  let failed = 0;

  const { data: clubs, error: clubsError } = await admin.from("clubs").select("id");
  if (clubsError) logDbError("cron.uploads clubs", clubsError);
  const scans = [
    { bucket: directUploadTargets.slip.bucket, folders: abandonedUploadFolders(slipPathCategories, now) },
    {
      bucket: directUploadTargets.scorecard.bucket,
      folders: abandonedUploadFolders(((clubs ?? []) as Array<{ id: string }>).map((club) => club.id.toLowerCase()), now),
    },
  ];

  for (const { bucket, folders } of scans) {
    const stale: string[] = [];
    for (const folder of folders) {
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const { data, error } = await admin.storage.from(bucket).list(folder, { limit: LIST_PAGE, offset: page * LIST_PAGE, sortBy: { column: "name", order: "asc" } });
        if (error) {
          console.error(`[cron.uploads] list ${bucket}/${folder}:`, error.message);
          break;
        }
        stale.push(...pickStaleUploads(folder, data ?? [], now));
        if ((data ?? []).length < LIST_PAGE) break;
      }
    }
    checked += stale.length;

    for (let start = 0; start < stale.length; start += BATCH) {
      const batch = stale.slice(start, start + BATCH);
      const { data: rows, error } = await admin.from("files").select("object_path").eq("bucket", bucket).in("object_path", batch);
      if (error) {
        logDbError("cron.uploads files lookup", error);
        failed += batch.length;
        continue;
      }
      const known = new Set(((rows ?? []) as Array<{ object_path: string }>).map((row) => row.object_path));
      const orphans = batch.filter((path) => !known.has(path));
      if (!orphans.length) continue;
      const { error: removeError } = await admin.storage.from(bucket).remove(orphans);
      if (removeError) {
        console.error(`[cron.uploads] remove ${bucket}:`, removeError.message);
        failed += orphans.length;
        continue;
      }
      removed += orphans.length;
    }
  }

  return { checked, failed, removed };
}
