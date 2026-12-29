import QRCode from "qrcode";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

import { crc16, promptPayPayload } from "../promptpay";

vi.mock("server-only", () => ({}));

const reader = await import("./slip-qr-reader");
/** Without the time limit, so a busy computer does not change the result. */
const readSlipQr = (file: Parameters<typeof reader.readSlipQr>[0]) => reader.readSlipQr(file, Infinity);

const field = (tag: string, value: string) => `${tag}${String(value.length).padStart(2, "0")}${value}`;

/** An invented transfer: the text a bank prints in the QR of its slip. */
function slipPayload(reference: string, bank = "014") {
  const body = `${field("00", field("00", "000001") + field("01", bank) + field("02", reference))}${field("51", "TH")}9104`;
  return `${body}${crc16(body)}`;
}

type Look = { blur?: number; code: string | null; height?: number; qr?: number; quality?: number; rotate?: number; tint?: string; width?: number };

/** A picture that looks like a slip: a coloured header, lines of "text" and the QR near the bottom. */
async function slipPicture({ blur, code, height = 1600, qr = 200, quality, rotate, tint = "#d1fae5", width = 720 }: Look) {
  const lines = Array.from({ length: 12 }, (_, index) => {
    const y = Math.round(height * 0.08) + Math.round(index * height * 0.055);
    return `<rect x="${Math.round(width * 0.08)}" y="${y}" width="${Math.round(width * (0.3 + ((index * 7) % 5) / 10))}" height="${Math.round(height * 0.016)}" rx="6" fill="#334155"/>`;
  }).join("");
  const paper = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="p" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${tint}"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#p)"/>${lines}</svg>`;
  const parts: Array<{ input: Buffer; left: number; top: number }> = [{ input: Buffer.from(paper), left: 0, top: 0 }];
  if (code) {
    parts.push({ input: await QRCode.toBuffer(code, { errorCorrectionLevel: "M", margin: 2, width: qr }), left: width - qr - 40, top: height - qr - 60 });
  }
  const flat = await sharp({ create: { background: "#ffffff", channels: 3, height, width } }).composite(parts).png().toBuffer();
  let picture = sharp(flat);
  if (rotate) picture = picture.rotate(rotate, { background: "#6b7280" });
  if (blur) picture = picture.blur(blur);
  return quality ? { bytes: new Uint8Array(await picture.jpeg({ quality }).toBuffer()), kind: "jpeg" as const } : { bytes: new Uint8Array(await picture.png().toBuffer()), kind: "png" as const };
}

describe("readSlipQr", () => {
  it("reads the reference from a screenshot of a slip", async () => {
    const payload = slipPayload("2026123000TEST0001");
    const read = await readSlipQr(await slipPicture({ code: payload }));
    expect(read).toEqual({ bankCode: "014", bankName: "ธนาคารไทยพาณิชย์", kind: "slip", payload, reference: "2026123000TEST0001" });
  }, 20_000);

  it("reads a small code in a compressed picture", async () => {
    const read = await readSlipQr(await slipPicture({ code: slipPayload("SMALLCODE0001"), qr: 120, quality: 70 }));
    expect(read).toMatchObject({ kind: "slip", reference: "SMALLCODE0001" });
  }, 20_000);

  it("reads a crooked, slightly blurred photo of a slip", async () => {
    const read = await readSlipQr(await slipPicture({ blur: 1.2, code: slipPayload("CROOKED0001"), height: 1600, qr: 260, quality: 80, rotate: 11, width: 1200 }));
    expect(read).toMatchObject({ kind: "slip", reference: "CROOKED0001" });
  }, 20_000);

  it("says so when the picture shows a QR to pay with instead of a slip", async () => {
    expect(await readSlipQr(await slipPicture({ code: promptPayPayload("0800000000", 500), qr: 300 }))).toEqual({ kind: "payment" });
  }, 20_000);

  it("says so when the QR is something else, or there is none", async () => {
    expect(await readSlipQr(await slipPicture({ code: "https://example.org/promo" }))).toEqual({ kind: "other" });
    expect(await readSlipQr(await slipPicture({ code: null }))).toEqual({ kind: "not-found" });
  }, 40_000);

  it("reports a tampered code instead of trusting it", async () => {
    const changed = slipPayload("TAMPER0001").replace("TAMPER0001", "TAMPER0002");
    expect(await readSlipQr(await slipPicture({ code: changed }))).toEqual({ kind: "damaged" });
  }, 20_000);

  it("reads a white-on-dark code, and tries every size without the decoder failing", async () => {
    const quiet = vi.spyOn(console, "warn").mockImplementation(() => {});
    const plain = await slipPicture({ code: slipPayload("INVERTED0001"), qr: 320 });
    const bytes = new Uint8Array(await sharp(plain.bytes).negate({ alpha: false }).png().toBuffer());
    expect(await readSlipQr({ bytes, kind: "png" })).toMatchObject({ kind: "slip", reference: "INVERTED0001" });
    expect(quiet).not.toHaveBeenCalled();
    quiet.mockRestore();
  }, 40_000);

  it("starts no new attempt when the time is up", async () => {
    expect(await reader.readSlipQr(await slipPicture({ code: slipPayload("TOOLATE0001") }), 0)).toEqual({ kind: "not-found" });
  }, 20_000);

  it("does not look into a PDF", async () => {
    expect(await readSlipQr({ bytes: new TextEncoder().encode("%PDF-1.7"), kind: "pdf" })).toEqual({ kind: "skipped", reason: "pdf" });
  });

  it("never throws on a broken picture", async () => {
    const quiet = vi.spyOn(console, "warn").mockImplementation(() => {});
    const whole = await slipPicture({ code: slipPayload("BROKEN0001"), quality: 80 });
    const broken = [new Uint8Array(), new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), new TextEncoder().encode("not a picture"), whole.bytes.slice(0, 900)];
    for (const bytes of broken) {
      const read = await readSlipQr({ bytes, kind: "jpeg" });
      expect(["not-found", "skipped"]).toContain(read.kind);
    }
    quiet.mockRestore();
  }, 40_000);
});
