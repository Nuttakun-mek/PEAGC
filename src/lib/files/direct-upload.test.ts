import { describe, expect, it } from "vitest";

import {
  DIRECT_UPLOAD_MAX_BYTES,
  INLINE_UPLOAD_MAX_BYTES,
  abandonedUploadFolders,
  chooseUploadMode,
  directUploadCategory,
  directUploadField,
  fallbackAfterDirectFailure,
  isPathAllowedFor,
  kindFromMime,
  parseUploadPath,
  pickStaleUploads,
  readUploadSource,
  uploadLimitBytes,
} from "./direct-upload";
import { inspectBytes } from "./inspect";
import { deriveUploadTicketKey, signUploadTicket, verifyUploadTicket } from "./upload-ticket";

const id = "0b0c6f1e-2f43-4b8a-9d2e-5a6b7c8d9e0f";
const clubId = "6f9a1c2e-1111-4222-8333-944455566677";
const otherClub = "7a8b9c0d-1111-4222-8333-944455566677";
const MB = 1024 * 1024;
const text = (value: string) => Array.from(value, (char) => char.charCodeAt(0));

describe("upload paths and scope", () => {
  it("parses {category}/{yyyy}/{mm}/{uuid}.{ext} only", () => {
    expect(parseUploadPath(`event/2026/11/${id}.jpg`)).toEqual({ category: "event", ext: "jpg", id, month: "11", year: "2026" });
    expect(parseUploadPath(`${clubId}/2026/01/${id}.webp`)).toMatchObject({ category: clubId, month: "01" });
    for (const bad of [
      `../event/2026/11/${id}.jpg`,
      `event/2026/11/../${id}.jpg`,
      `event/2026/13/${id}.jpg`,
      `event/2026/11/${id}.JPG`,
      `event/2026/11/${id}.heic`,
      `event/2026/11/x/${id}.jpg`,
      `Event/2026/11/${id}.jpg`,
      `event/2026/11/not-a-uuid.jpg`,
      "",
    ]) {
      expect(parseUploadPath(bad), bad).toBeNull();
    }
  });

  it("lets slips use the payment purposes and scorecards only the caller's club folder", () => {
    expect(isPathAllowedFor("slip", `lesson_package/2026/11/${id}.pdf`)).toBe(true);
    expect(isPathAllowedFor("slip", `membership_fee/2026/11/${id}.png`)).toBe(true);
    expect(isPathAllowedFor("slip", `scorecard/2026/11/${id}.jpg`)).toBe(false);
    expect(isPathAllowedFor("slip", `${clubId}/2026/11/${id}.jpg`)).toBe(false);

    expect(isPathAllowedFor("scorecard", `${clubId}/2026/11/${id}.jpg`, { clubId })).toBe(true);
    expect(isPathAllowedFor("scorecard", `${clubId}/2026/11/${id}.jpg`, { clubId: otherClub })).toBe(false);
    expect(isPathAllowedFor("scorecard", `${clubId}/2026/11/${id}.jpg`)).toBe(false);
    // scorecards are photos only
    expect(isPathAllowedFor("scorecard", `${clubId}/2026/11/${id}.pdf`, { clubId })).toBe(false);
  });

  it("picks the folder of a new upload", () => {
    expect(directUploadCategory("slip", { purpose: "event" })).toBe("event");
    expect(directUploadCategory("slip", { purpose: "../../x" })).toBe("other");
    expect(directUploadCategory("slip", {})).toBe("other");
    expect(directUploadCategory("scorecard", { clubId: clubId.toUpperCase() })).toBe(clubId);
    expect(directUploadCategory("scorecard", { clubId: "scorecard" })).toBeNull();
    expect(directUploadCategory("scorecard", {})).toBeNull();
  });

  it("maps the announced MIME type to an allowed kind", () => {
    expect(kindFromMime("application/pdf")).toBe("pdf");
    expect(kindFromMime("IMAGE/JPEG")).toBe("jpeg");
    expect(kindFromMime("image/heic")).toBeNull();
    expect(kindFromMime("")).toBeNull();
  });
});

describe("size rules and the fallback decision", () => {
  it("keeps small files in the form and sends big ones straight to storage", () => {
    expect(chooseUploadMode(200 * 1024, { direct: true })).toBe("inline");
    expect(chooseUploadMode(1 * MB, { direct: true })).toBe("inline");
    expect(chooseUploadMode(1 * MB + 1, { direct: true })).toBe("direct");
    expect(chooseUploadMode(9.5 * MB, { direct: true })).toBe("direct");
    expect(chooseUploadMode(DIRECT_UPLOAD_MAX_BYTES, { direct: true })).toBe("direct");
    expect(chooseUploadMode(DIRECT_UPLOAD_MAX_BYTES + 1, { direct: true })).toBe("too-large");
  });

  it("without direct upload only files that fit a Vercel request (4 MB) can be sent", () => {
    expect(chooseUploadMode(3 * MB, { direct: false })).toBe("inline");
    expect(chooseUploadMode(INLINE_UPLOAD_MAX_BYTES, { direct: false })).toBe("inline");
    expect(chooseUploadMode(INLINE_UPLOAD_MAX_BYTES + 1, { direct: false })).toBe("too-large");
    expect(uploadLimitBytes(false)).toBe(4 * MB);
    expect(uploadLimitBytes(true)).toBe(10 * MB);
  });

  it("falls back to the form when the signed URL or the upload fails, if the file fits", () => {
    expect(fallbackAfterDirectFailure(2 * MB)).toBe("inline");
    expect(fallbackAfterDirectFailure(INLINE_UPLOAD_MAX_BYTES)).toBe("inline");
    expect(fallbackAfterDirectFailure(6 * MB)).toBe("failed");
  });
});

describe("readUploadSource", () => {
  it("prefers the file in the form, else the ticket, else nothing", () => {
    const withFile = new FormData();
    withFile.set("slip", new File([new Uint8Array([1, 2, 3])], "a.jpg", { type: "image/jpeg" }));
    withFile.set(directUploadField("slip"), "v1.x.y");
    expect(readUploadSource(withFile, "slip")).toBeInstanceOf(File);

    const withTicket = new FormData();
    withTicket.set("slip", new File([], "", { type: "application/octet-stream" }));
    withTicket.set("slipUpload", " v1.abc.def ");
    expect(readUploadSource(withTicket, "slip")).toEqual({ directTicket: "v1.abc.def" });

    const empty = new FormData();
    empty.set("slip", new File([], ""));
    empty.set("slipUpload", "");
    expect(readUploadSource(empty, "slip")).toBeNull();
    expect(readUploadSource(new FormData(), "slip")).toBeNull();

    const huge = new FormData();
    huge.set("slipUpload", "x".repeat(5000));
    expect(readUploadSource(huge, "slip")).toBeNull();
  });
});

describe("upload tickets", () => {
  const key = deriveUploadTicketKey("test-secret");
  const now = Date.parse("2026-11-26T03:00:00Z");
  const path = `event/2026/11/${id}.pdf`;
  const ticket = signUploadTicket({ expiresAt: now + 60_000, path, target: "slip", userId: "user-1" }, key);

  it("finalizes only for the user and target it was issued to, before it expires", () => {
    expect(verifyUploadTicket(ticket, { key, now, target: "slip", userId: "user-1" })).toEqual({
      claims: { expiresAt: now + 60_000, path, target: "slip", userId: "user-1" },
      ok: true,
    });
    expect(verifyUploadTicket(ticket, { key, now, target: "slip", userId: "user-2" })).toEqual({ ok: false, reason: "wrong-user" });
    expect(verifyUploadTicket(ticket, { clubId, key, now, target: "scorecard", userId: "user-1" })).toEqual({ ok: false, reason: "wrong-target" });
    expect(verifyUploadTicket(ticket, { key, now: now + 60_000, target: "slip", userId: "user-1" })).toEqual({ ok: false, reason: "expired" });
  });

  it("refuses edited, foreign-key and malformed tickets", () => {
    const [version, body, signature] = ticket.split(".");
    const forged = Buffer.from(JSON.stringify({ p: `event/2026/11/${id}.jpg`, t: "slip", u: "user-1", x: now + 60_000 })).toString("base64url");
    expect(verifyUploadTicket(`${version}.${forged}.${signature}`, { key, now, target: "slip", userId: "user-1" })).toEqual({ ok: false, reason: "bad-signature" });
    expect(verifyUploadTicket(`${version}.${body}.${signature.slice(0, -2)}AA`, { key, now, target: "slip", userId: "user-1" })).toMatchObject({ ok: false });
    expect(verifyUploadTicket(ticket, { key: deriveUploadTicketKey("other"), now, target: "slip", userId: "user-1" })).toEqual({ ok: false, reason: "bad-signature" });
    for (const bad of ["", "v1", "v2.a.b", `v1..${signature}`, "v1.a.b.c"]) {
      expect(verifyUploadTicket(bad, { key, now, target: "slip", userId: "user-1" }), bad).toEqual({ ok: false, reason: expect.any(String) });
    }
  });

  it("binds a scorecard ticket to the scorer's club folder", () => {
    const scorecard = signUploadTicket({ expiresAt: now + 60_000, path: `${clubId}/2026/11/${id}.jpg`, target: "scorecard", userId: "staff" }, key);
    expect(verifyUploadTicket(scorecard, { clubId, key, now, target: "scorecard", userId: "staff" })).toMatchObject({ ok: true });
    expect(verifyUploadTicket(scorecard, { clubId: otherClub, key, now, target: "scorecard", userId: "staff" })).toEqual({ ok: false, reason: "bad-path" });
    const traversal = signUploadTicket({ expiresAt: now + 60_000, path: `../${clubId}/2026/11/${id}.jpg`, target: "slip", userId: "u" }, key);
    expect(verifyUploadTicket(traversal, { key, now, target: "slip", userId: "u" })).toEqual({ ok: false, reason: "bad-path" });
  });
});

describe("checking a downloaded upload", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, ...text("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  const png = new Uint8Array([0x89, ...text("PNG"), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...text("IHDR"), 0, 0, 0, 1, 0, 0, 0, 1]);
  const pdf = new Uint8Array(text("%PDF-1.7\n%âãÏÓ\n"));

  it("accepts bytes whose real type matches the path extension", () => {
    expect(inspectBytes(pdf, { expectedExt: "pdf" })).toMatchObject({ file: { ext: "pdf", mime: "application/pdf" }, ok: true });
    expect(inspectBytes(jpeg, { allowed: ["jpeg", "png", "webp"], expectedExt: "jpg" })).toMatchObject({ ok: true });
  });

  it("refuses a file announced as another type, HEIC, empty or oversized objects", () => {
    expect(inspectBytes(png, { expectedExt: "pdf" })).toMatchObject({ ok: false, problem: "unsupported" });
    expect(inspectBytes(new Uint8Array(text("<html><script>")), { expectedExt: "pdf" })).toMatchObject({ ok: false, problem: "unsupported" });
    expect(inspectBytes(new Uint8Array([0, 0, 0, 0x18, ...text("ftypheic"), 0, 0, 0, 0]), { expectedExt: "jpg" })).toMatchObject({ ok: false, problem: "heic" });
    expect(inspectBytes(new Uint8Array(), { expectedExt: "jpg" })).toMatchObject({ ok: false, problem: "empty" });
    const big = new Uint8Array(DIRECT_UPLOAD_MAX_BYTES + 1);
    big.set(pdf);
    expect(inspectBytes(big, { expectedExt: "pdf", maxBytes: DIRECT_UPLOAD_MAX_BYTES })).toMatchObject({ ok: false, problem: "too-large" });
    // a scorecard may not be a PDF even with a matching extension
    expect(inspectBytes(pdf, { allowed: ["jpeg", "png", "webp"], expectedExt: "pdf" })).toMatchObject({ ok: false, problem: "unsupported" });
  });
});

describe("abandoned upload cleanup", () => {
  it("lists this month and last month on the Bangkok calendar", () => {
    expect(abandonedUploadFolders(["event", "other"], new Date("2026-11-26T03:00:00Z"))).toEqual([
      "event/2026/11",
      "event/2026/10",
      "other/2026/11",
      "other/2026/10",
    ]);
    // 31 Dec 20:00 UTC is already January in Bangkok
    expect(abandonedUploadFolders(["x"], new Date("2026-12-31T20:00:00Z"))).toEqual(["x/2027/01", "x/2026/12"]);
  });

  it("picks upload objects older than a day, never folders or other names", () => {
    const now = new Date("2026-11-26T03:00:00Z");
    const objects = [
      { created_at: "2026-11-24T00:00:00Z", id: "1", name: `${id}.jpg` },
      { created_at: "2026-11-26T01:00:00Z", id: "2", name: "1b0c6f1e-2f43-4b8a-9d2e-5a6b7c8d9e0f.pdf" },
      { created_at: null, id: null, name: "subfolder" },
      { created_at: "2026-11-01T00:00:00Z", id: "3", name: "keep-me.txt" },
      { created_at: "2026-11-25T03:00:00Z", id: "4", name: "2b0c6f1e-2f43-4b8a-9d2e-5a6b7c8d9e0f.png" },
    ];
    expect(pickStaleUploads("event/2026/11", objects, now)).toEqual([`event/2026/11/${id}.jpg`, "event/2026/11/2b0c6f1e-2f43-4b8a-9d2e-5a6b7c8d9e0f.png"]);
  });
});
