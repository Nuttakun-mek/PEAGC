/**
 * "ใบรับรองการเรียน": the learner's finished course as a picture, drawn in the browser on a canvas the
 * caller gives, the same way as the booking picture (done-image.ts): club colours, crest, Sarabun,
 * Thai lines wrapped at word boundaries. 1600 px wide (A4 landscape), taller only for a long title.
 */

import { formatThaiDateLong } from "@/lib/display";

import { hh69WrapText } from "./wrap";

export type CertificateInput = {
  clubName: string;
  /** came on time or late */
  came: number;
  coaches: string[];
  firstAt: string | null;
  /** when the picture is made */
  issuedAt: string;
  lastAt: string | null;
  name: string;
  /** a preview with sample data */
  preview?: boolean;
  project: string;
  required: number;
};

type Canvas = { getContext(kind: "2d"): CanvasRenderingContext2D | null; height: number; width: number };

export const CERTIFICATE_WIDTH = 1600;
const MIN_HEIGHT = 1130;
const PAD = 120;
const INNER = CERTIFICATE_WIDTH - PAD * 2;

// The canvas cannot read the CSS tokens: the same values as globals.css (brand-600, gold-500, ink…).
const COLOR = {
  brand: "#722257",
  brandSoft: "#f8eef4",
  gold: "#c69214",
  ink: "#1f2937",
  muted: "#475467",
  warning: "#b54708",
  white: "#ffffff",
};

/** "10 ธันวาคม 2569 ถึง 18 กุมภาพันธ์ 2570", one date when both are the same day. */
export function certificateDates(firstAt: string | null, lastAt: string | null) {
  const first = firstAt ? formatThaiDateLong(firstAt) : null;
  const last = lastAt ? formatThaiDateLong(lastAt) : null;
  if (first && last && first !== last) return `ระหว่างวันที่ ${first} ถึง ${last}`;
  return first || last ? `เมื่อวันที่ ${first ?? last}` : "";
}

/** The text on the certificate, top to bottom (also the picture's alt text). */
export function certificateLines(input: CertificateInput) {
  return [
    input.clubName,
    "ใบรับรองการเรียน",
    "ขอรับรองว่า",
    input.name,
    `ได้เข้าเรียน ${input.project}`,
    certificateDates(input.firstAt, input.lastAt),
    `เข้าเรียน ${input.came} จาก ${input.required} คาบ`,
    input.coaches.length ? `ผู้สอน ${input.coaches.join(", ")}` : "",
    `ออกให้เมื่อ ${formatThaiDateLong(input.issuedAt)}`,
  ].filter(Boolean);
}

export function paintCertificate(canvas: Canvas, input: CertificateInput, { crest, family }: { crest: CanvasImageSource | null; family: string }) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d is not available");
  const font = (weight: number, size: number) => `${weight} ${size}px ${family}`;
  type Line = { color: string; font: string; text: string; y: number };
  const drawn: Line[] = [];
  let y = 0;

  const text = (value: string, style: { color?: string; lead?: number; size: number; weight?: number }) => {
    ctx.font = font(style.weight ?? 400, style.size);
    const step = Math.round(style.size * (style.lead ?? 1.55));
    for (const line of hh69WrapText(value, INNER, (part) => ctx.measureText(part).width)) {
      // Thai needs room above the line for tone marks: the baseline sits a little below mid-line.
      drawn.push({ color: style.color ?? COLOR.ink, font: font(style.weight ?? 400, style.size), text: line, y: y + Math.round(step / 2 + style.size * 0.36) });
      y += step;
    }
  };

  const crestSize = 150;
  y = 90 + (crest ? crestSize + 24 : 0);
  text(input.clubName, { color: COLOR.brand, size: 40, weight: 600 });
  y += 16;
  text("ใบรับรองการเรียน", { color: COLOR.ink, lead: 1.35, size: 84, weight: 600 });
  if (input.preview) text("ตัวอย่างเท่านั้น", { color: COLOR.warning, size: 34, weight: 500 });
  y += 20;
  text("ขอรับรองว่า", { color: COLOR.muted, size: 36 });
  text(input.name, { color: COLOR.brand, lead: 1.4, size: 72, weight: 600 });
  y += 8;
  text(`ได้เข้าเรียน ${input.project}`, { size: 40, weight: 500 });
  const dates = certificateDates(input.firstAt, input.lastAt);
  if (dates) text(dates, { color: COLOR.muted, size: 36 });
  y += 24;
  const badgeTop = y;
  y += 22;
  text(`เข้าเรียน ${input.came} จาก ${input.required} คาบ`, { color: COLOR.brand, lead: 1.4, size: 52, weight: 600 });
  y += 22;
  const badgeHeight = y - badgeTop;
  y += 28;
  if (input.coaches.length) text(`ผู้สอน ${input.coaches.join(", ")}`, { color: COLOR.muted, size: 34 });
  text(`ออกให้เมื่อ ${formatThaiDateLong(input.issuedAt)}`, { color: COLOR.muted, size: 30 });
  y += 90;

  canvas.width = CERTIFICATE_WIDTH;
  canvas.height = Math.max(MIN_HEIGHT, Math.ceil(y));
  const shift = Math.round((canvas.height - y) / 2);
  // Resizing cleared the canvas: background, frame, then everything in order, centred.
  ctx.fillStyle = COLOR.white;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineWidth = 6;
  ctx.strokeStyle = COLOR.brand;
  ctx.strokeRect(36, 36, canvas.width - 72, canvas.height - 72);
  ctx.lineWidth = 2;
  ctx.strokeStyle = COLOR.gold;
  ctx.strokeRect(54, 54, canvas.width - 108, canvas.height - 108);
  if (crest) ctx.drawImage(crest, (CERTIFICATE_WIDTH - crestSize) / 2, 90 + shift, crestSize, crestSize);
  ctx.fillStyle = COLOR.brandSoft;
  const badgeWidth = 760;
  const badgeX = (CERTIFICATE_WIDTH - badgeWidth) / 2;
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeTop + shift, badgeWidth, badgeHeight, 24);
    ctx.fill();
  } else {
    ctx.fillRect(badgeX, badgeTop + shift, badgeWidth, badgeHeight);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const line of drawn) {
    ctx.font = line.font;
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, CERTIFICATE_WIDTH / 2, line.y + shift);
  }
}
