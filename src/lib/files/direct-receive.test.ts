import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { issueDirectUpload, purgeAbandonedUploads, receiveUpload } from "./direct-receive";
import { deriveUploadTicketKey, signUploadTicket, verifyUploadTicket } from "./upload-ticket";

vi.mock("server-only", () => ({}));

const SECRET = "test-service-secret";
beforeAll(() => {
  process.env.SUPABASE_SECRET_KEY = SECRET;
});

const text = (value: string) => Array.from(value, (char) => char.charCodeAt(0));
const pdf = new Uint8Array(text("%PDF-1.7\n1 0 obj\n"));
const png = new Uint8Array([0x89, ...text("PNG"), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...text("IHDR"), 0, 0, 0, 2, 0, 0, 0, 3]);
const clubId = "6f9a1c2e-1111-4222-8333-944455566677";
const uuid = (n: number) => `${String(n).padStart(8, "0")}-2f43-4b8a-9d2e-5a6b7c8d9e0f`;

type FileRow = { bucket: string; id?: string; object_path: string };
type StoredObject = { bytes: Uint8Array; created_at: string };

/** Just enough of the Supabase client for these helpers: `files`/`clubs` queries and storage. */
function fakeSupabase({ clubs = [], files = [], objects = {} }: { clubs?: string[]; files?: FileRow[]; objects?: Record<string, StoredObject> } = {}) {
  const store = new Map(Object.entries(objects));
  const rows: FileRow[] = files.map((row, index) => ({ id: `f${index}`, ...row }));
  const removed: string[] = [];

  class Query {
    private filters: Array<[kind: "eq" | "in", column: string, value: unknown]> = [];
    private insertRow: Record<string, unknown> | null = null;
    constructor(private table: string) {}
    select() {
      return this;
    }
    eq(column: string, value: unknown) {
      this.filters.push(["eq", column, value]);
      return this;
    }
    in(column: string, value: unknown[]) {
      this.filters.push(["in", column, value]);
      return this;
    }
    limit() {
      return this;
    }
    single() {
      return this;
    }
    insert(row: Record<string, unknown>) {
      this.insertRow = row;
      return this;
    }
    private run() {
      if (this.table === "clubs") return { data: clubs.map((id) => ({ id })), error: null };
      if (this.insertRow) {
        const row = this.insertRow as FileRow;
        if (rows.some((item) => item.bucket === row.bucket && item.object_path === row.object_path)) {
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
        }
        const id = `f${rows.length}`;
        rows.push({ ...row, id });
        return { data: { id }, error: null };
      }
      const data = rows.filter((row) =>
        this.filters.every(([kind, column, value]) => {
          const cell = (row as Record<string, unknown>)[column];
          return kind === "eq" ? cell === value : (value as unknown[]).includes(cell);
        }),
      );
      return { data, error: null };
    }
    // Awaiting the builder runs the query, like supabase-js.
    then(resolve: (value: { data: unknown; error: unknown }) => unknown, reject?: (reason: unknown) => unknown) {
      return Promise.resolve(this.run()).then(resolve, reject);
    }
  }

  const storage = {
    from: (bucket: string) => ({
      createSignedUploadUrl: async (path: string) => ({
        data: { path, signedUrl: `https://example.supabase.co/storage/v1/object/upload/sign/${bucket}/${path}?token=tok`, token: "tok" },
        error: null,
      }),
      download: async (path: string) => {
        const object = store.get(`${bucket}/${path}`);
        return object ? { data: new Blob([object.bytes as BlobPart]), error: null } : { data: null, error: { message: "Object not found" } };
      },
      list: async (folder: string, { limit, offset }: { limit: number; offset: number }) => ({
        data: [...store.entries()]
          .filter(([key]) => key.startsWith(`${bucket}/${folder}/`) && !key.slice(`${bucket}/${folder}/`.length).includes("/"))
          .map(([key, object]) => ({ created_at: object.created_at, id: key, name: key.slice(`${bucket}/${folder}/`.length) }))
          .slice(offset, offset + limit),
        error: null,
      }),
      remove: async (paths: string[]) => {
        for (const path of paths) {
          removed.push(`${bucket}/${path}`);
          store.delete(`${bucket}/${path}`);
        }
        return { data: [], error: null };
      },
      upload: async (path: string, bytes: Uint8Array) => {
        store.set(`${bucket}/${path}`, { bytes, created_at: new Date().toISOString() });
        return { data: { path }, error: null };
      },
    }),
  };

  return { admin: { from: (table: string) => new Query(table), storage } as unknown as SupabaseClient, removed, rows, store };
}

function ticketFor(path: string, { target = "slip", userId = "user-1" }: { target?: "slip" | "scorecard"; userId?: string } = {}) {
  return signUploadTicket({ expiresAt: Date.now() + 60_000, path, target, userId }, deriveUploadTicketKey(SECRET));
}

describe("issueDirectUpload", () => {
  it("signs an upload URL for a new {category}/{yyyy}/{mm}/{uuid}.{ext} object and a ticket for the caller", async () => {
    const { admin } = fakeSupabase();
    const grant = await issueDirectUpload(admin, { category: "event", kind: "pdf", now: Date.parse("2026-11-26T03:00:00Z"), size: 6_000_000, target: "slip", userId: "user-1" });
    expect(grant.ok).toBe(true);
    if (!grant.ok) return;
    expect(grant.path).toMatch(/^event\/2026\/11\/[0-9a-f-]{36}\.pdf$/);
    expect(grant.signedUrl).toContain(`/object/upload/sign/payment-proofs/${grant.path}`);
    const check = verifyUploadTicket(grant.ticket, { key: deriveUploadTicketKey(SECRET), now: Date.parse("2026-11-26T08:00:00Z"), target: "slip", userId: "user-1" });
    expect(check).toMatchObject({ claims: { path: grant.path }, ok: true });
  });

  it("refuses files over 10 MB and types the target does not take", async () => {
    const { admin } = fakeSupabase();
    const base = { category: "event", target: "slip" as const, userId: "u" };
    expect(await issueDirectUpload(admin, { ...base, kind: "pdf", size: 10 * 1024 * 1024 + 1 })).toEqual({ ok: false, reason: "too-large" });
    expect(await issueDirectUpload(admin, { ...base, kind: null, size: 5_000_000 })).toEqual({ ok: false, reason: "unsupported" });
    expect(await issueDirectUpload(admin, { category: clubId, kind: "pdf", size: 5_000_000, target: "scorecard", userId: "u" })).toEqual({
      ok: false,
      reason: "unsupported",
    });
  });
});

describe("receiveUpload (direct)", () => {
  const path = `event/2026/11/${uuid(1)}.pdf`;
  const uploaded = () => ({ [`payment-proofs/${path}`]: { bytes: pdf, created_at: "2026-11-26T02:00:00Z" } });

  it("downloads, inspects and records the caller's upload", async () => {
    const fake = fakeSupabase({ objects: uploaded() });
    const result = await receiveUpload(fake.admin, { directTicket: ticketFor(path) }, { target: "slip", userId: "user-1" });
    expect(result).toMatchObject({ direct: true, file: { ext: "pdf", mime: "application/pdf", size: pdf.length }, ok: true });
    if (!result.ok) return;
    const stored = await result.store({ category: "payment_proof", clubId, pathCategory: "event", userId: "user-1" });
    expect(stored).toEqual({ ok: true, stored: { fileId: "f0", objectPath: path } });
    expect(fake.rows[0]).toMatchObject({ bucket: "payment-proofs", checksum: result.file.sha256, object_path: path, size_bytes: pdf.length });
    await result.discard();
    expect(fake.removed).toEqual([]);
  });

  it("never touches an object named by someone else's or an invalid ticket", async () => {
    const fake = fakeSupabase({ objects: uploaded() });
    expect(await receiveUpload(fake.admin, { directTicket: ticketFor(path, { userId: "user-2" }) }, { target: "slip", userId: "user-1" })).toMatchObject({
      ok: false,
      problem: "upload-missing",
    });
    expect(await receiveUpload(fake.admin, { directTicket: "v1.bogus.ticket" }, { target: "slip", userId: "user-1" })).toMatchObject({ ok: false });
    expect(fake.removed).toEqual([]);
  });

  it("takes no ticket when nobody is signed in, but still takes a file inside the form", async () => {
    const fake = fakeSupabase({ objects: uploaded() });
    expect(await receiveUpload(fake.admin, { directTicket: ticketFor(path) }, { target: "slip", userId: null })).toMatchObject({ ok: false, problem: "upload-missing" });
    expect(fake.removed).toEqual([]);
    expect(await receiveUpload(fake.admin, new File([pdf as BlobPart], "slip.pdf"), { target: "slip", userId: null })).toMatchObject({ direct: false, ok: true });
  });

  it("deletes an object whose bytes do not match (PNG sent as .pdf) and refuses it", async () => {
    const fake = fakeSupabase({ objects: { [`payment-proofs/${path}`]: { bytes: png, created_at: "2026-11-26T02:00:00Z" } } });
    const result = await receiveUpload(fake.admin, { directTicket: ticketFor(path) }, { target: "slip", userId: "user-1" });
    expect(result).toMatchObject({ ok: false, problem: "unsupported" });
    expect(fake.removed).toEqual([`payment-proofs/${path}`]);
  });

  it("refuses a second finalize of the same object without deleting it", async () => {
    const fake = fakeSupabase({ files: [{ bucket: "payment-proofs", object_path: path }], objects: uploaded() });
    expect(await receiveUpload(fake.admin, { directTicket: ticketFor(path) }, { target: "slip", userId: "user-1" })).toMatchObject({
      ok: false,
      problem: "upload-missing",
    });
    expect(fake.removed).toEqual([]);
  });

  it("keeps the object when a concurrent request recorded it first (unique bucket + path)", async () => {
    const fake = fakeSupabase({ objects: uploaded() });
    const result = await receiveUpload(fake.admin, { directTicket: ticketFor(path) }, { target: "slip", userId: "user-1" });
    if (!result.ok) throw new Error("expected ok");
    fake.rows.push({ bucket: "payment-proofs", id: "other", object_path: path });
    expect(await result.store({ category: "payment_proof", clubId, userId: "user-1" })).toEqual({ error: "upload-failed", ok: false });
    await result.discard();
    expect(fake.removed).toEqual([]);
  });

  it("deletes an unused upload on discard (payment refused before it was recorded)", async () => {
    const fake = fakeSupabase({ objects: uploaded() });
    const result = await receiveUpload(fake.admin, { directTicket: ticketFor(path) }, { target: "slip", userId: "user-1" });
    if (!result.ok) throw new Error("expected ok");
    await result.discard();
    expect(fake.removed).toEqual([`payment-proofs/${path}`]);
  });

  it("reports a missing object", async () => {
    const fake = fakeSupabase();
    expect(await receiveUpload(fake.admin, { directTicket: ticketFor(path) }, { target: "slip", userId: "user-1" })).toMatchObject({
      ok: false,
      problem: "upload-missing",
    });
  });

  it("scopes scorecards to the scorer's club folder", async () => {
    const scorecardPath = `${clubId}/2026/11/${uuid(2)}.png`;
    const fake = fakeSupabase({ objects: { [`scorecards/${scorecardPath}`]: { bytes: png, created_at: "2026-11-26T02:00:00Z" } } });
    const ticket = { directTicket: ticketFor(scorecardPath, { target: "scorecard", userId: "staff" }) };
    expect(await receiveUpload(fake.admin, ticket, { clubId: "7a8b9c0d-1111-4222-8333-944455566677", target: "scorecard", userId: "staff" })).toMatchObject({
      ok: false,
    });
    expect(await receiveUpload(fake.admin, ticket, { clubId, target: "scorecard", userId: "staff" })).toMatchObject({ file: { kind: "png" }, ok: true });
  });
});

describe("receiveUpload (in the form)", () => {
  it("inspects the file and uploads it on store", async () => {
    const fake = fakeSupabase();
    const result = await receiveUpload(fake.admin, new File([pdf as BlobPart], "slip.pdf", { type: "application/pdf" }), { target: "slip", userId: "u" });
    if (!result.ok) throw new Error("expected ok");
    expect(result.direct).toBe(false);
    const stored = await result.store({ category: "payment_proof", clubId, pathCategory: "membership_fee", userId: "u" });
    expect(stored).toMatchObject({ ok: true, stored: { objectPath: expect.stringMatching(/^membership_fee\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.pdf$/) } });
    expect(await receiveUpload(fake.admin, new File([pdf as BlobPart], "x.pdf"), { target: "scorecard", userId: "u" })).toMatchObject({
      ok: false,
      problem: "unsupported",
    });
  });
});

describe("purgeAbandonedUploads", () => {
  it("deletes only stale objects that no files row points at", async () => {
    const now = new Date("2026-11-26T03:00:00Z");
    const old = "2026-11-24T00:00:00Z";
    const fake = fakeSupabase({
      clubs: [clubId],
      files: [{ bucket: "payment-proofs", object_path: `event/2026/11/${uuid(2)}.jpg` }],
      objects: {
        [`payment-proofs/event/2026/11/${uuid(1)}.pdf`]: { bytes: pdf, created_at: old }, // abandoned
        [`payment-proofs/event/2026/11/${uuid(2)}.jpg`]: { bytes: png, created_at: old }, // recorded
        [`payment-proofs/lesson_package/2026/10/${uuid(3)}.pdf`]: { bytes: pdf, created_at: "2026-10-30T00:00:00Z" }, // abandoned last month
        [`payment-proofs/other/2026/11/${uuid(4)}.pdf`]: { bytes: pdf, created_at: "2026-11-26T01:00:00Z" }, // still being filled in
        [`payment-proofs/${clubId}/member-1/${uuid(5)}.jpg`]: { bytes: png, created_at: old }, // legacy layout, not scanned
        [`scorecards/${clubId}/2026/11/${uuid(6)}.jpg`]: { bytes: png, created_at: old }, // abandoned scorecard
      },
    });
    const result = await purgeAbandonedUploads(fake.admin, now);
    expect(fake.removed.sort()).toEqual(
      [
        `payment-proofs/event/2026/11/${uuid(1)}.pdf`,
        `payment-proofs/lesson_package/2026/10/${uuid(3)}.pdf`,
        `scorecards/${clubId}/2026/11/${uuid(6)}.jpg`,
      ].sort(),
    );
    expect(result).toEqual({ checked: 4, failed: 0, removed: 3 });
  });
});
