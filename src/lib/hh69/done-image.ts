/**
 * The booking summary as a picture (step 5 "บันทึกรูปการจอง"): club crest, page and project title,
 * booking ref, applicant, each class group with every session date and the queue number, and
 * when it was confirmed. Drawn on a canvas the caller gives (a browser <canvas>, or a Node canvas
 * for previews), 1080 px wide and as tall as the content, in the club colours.
 */

import { formatThaiDateLong } from "@/lib/display";

import { hh69FormatConfirmedAt, hh69RoundTime } from "./public";
import { hh69RoundEvery, hh69SessionDateList } from "./series";
import { HH69_NBSP, hh69WrapText } from "./wrap";

/** One booked class group as step 5 keeps it. */
export type Hh69DoneImageItem = {
  capacity: number;
  coach: string;
  ends_at: string;
  location: string;
  queueNo: number;
  starts_at: string;
  /** Bangkok date of every session (absent in records saved before weekly courses). */
  sessions?: string[];
  /** Weekdays the group meets, 0 = Sunday (absent in records saved before groups had several days). */
  weekdays?: number[];
};

export type Hh69DoneImageInput = {
  contactText: string;
  pageTitle: string;
  record: { cohortTitle: string; confirmedAt: string; items: Hh69DoneImageItem[]; name: string; preview: boolean; ref: string; test?: boolean };
};

type Canvas = { getContext(kind: "2d"): CanvasRenderingContext2D | null; height: number; width: number };

export const HH69_DONE_IMAGE_WIDTH = 1080;
const PAD = 72;
const INNER = HH69_DONE_IMAGE_WIDTH - PAD * 2;

const COLOR = {
  brand: "#722257",
  canvas: "#f8fafc",
  gold: "#c69214",
  ink: "#1f2937",
  line: "#e2e8ef",
  muted: "#475467",
  success: "#067647",
  successBg: "#ecfdf3",
  warning: "#b54708",
  warningBg: "#fffaeb",
  white: "#ffffff",
};

type Op =
  | { align: CanvasTextAlign; color: string; font: string; kind: "text"; text: string; x: number; y: number }
  | { fill: string; h: number; kind: "box"; r: number; stroke?: string; w: number; x: number; y: number }
  | { image: CanvasImageSource; kind: "image"; size: number; x: number; y: number }
  | { cx: number; cy: number; kind: "check"; r: number };

/** "เรียน 10 ครั้ง: 10 ธ.ค. 69, 17 ธ.ค. 69, …" with each date kept on one line. */
function sessionsLine(dates: string[]) {
  const list = hh69SessionDateList(dates.map((date) => ({ date })))
    .split(", ")
    .map((date) => date.replace(/ /g, HH69_NBSP))
    .join(", ");
  return `เรียน ${dates.length} ครั้ง: ${list}`;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function paint(ctx: CanvasRenderingContext2D, op: Op) {
  if (op.kind === "text") {
    ctx.font = op.font;
    ctx.fillStyle = op.color;
    ctx.textAlign = op.align;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(op.text, op.x, op.y);
  } else if (op.kind === "box") {
    roundedRect(ctx, op.x, op.y, op.w, op.h, op.r);
    ctx.fillStyle = op.fill;
    ctx.fill();
    if (op.stroke) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = op.stroke;
      ctx.stroke();
    }
  } else if (op.kind === "image") {
    ctx.drawImage(op.image, op.x, op.y, op.size, op.size);
  } else {
    ctx.beginPath();
    ctx.arc(op.cx, op.cy, op.r, 0, Math.PI * 2);
    ctx.fillStyle = COLOR.successBg;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = COLOR.success;
    ctx.stroke();
    ctx.beginPath();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 9;
    ctx.moveTo(op.cx - op.r * 0.42, op.cy + op.r * 0.02);
    ctx.lineTo(op.cx - op.r * 0.1, op.cy + op.r * 0.33);
    ctx.lineTo(op.cx + op.r * 0.45, op.cy - op.r * 0.3);
    ctx.stroke();
  }
}

/**
 * Lays the summary out, sizes the canvas to fit and draws it. `family` is the CSS font family of
 * the page (Sarabun), already loaded in the weights 400 / 500 / 600; `crest` may be null.
 */
export function hh69PaintDoneImage(canvas: Canvas, input: Hh69DoneImageInput, { crest, family }: { crest: CanvasImageSource | null; family: string }) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d is not available");
  const { record } = input;
  const font = (weight: number, size: number) => `${weight} ${size}px ${family}`;
  const ops: Op[] = [];
  let y = 0;

  /** Wrapped lines of one style at the cursor; returns how tall they are without moving the cursor. */
  const lines = (value: string, style: { size: number; weight?: number }, width: number) => {
    ctx.font = font(style.weight ?? 400, style.size);
    return hh69WrapText(value, width, (text) => ctx.measureText(text).width);
  };
  const lineHeight = (size: number) => Math.round(size * 1.55);
  const text = (
    value: string,
    style: { align?: "center" | "left"; color?: string; lead?: number; size: number; weight?: number; width?: number; x?: number },
  ) => {
    const width = style.width ?? INNER;
    const x = style.x ?? PAD;
    const step = Math.round(style.size * (style.lead ?? 1.55));
    for (const line of lines(value, style, width)) {
      ops.push({
        align: style.align === "center" ? "center" : "left",
        color: style.color ?? COLOR.ink,
        font: font(style.weight ?? 400, style.size),
        kind: "text",
        text: line,
        x: style.align === "center" ? x + width / 2 : x,
        // Thai needs room above the line for tone marks: the baseline sits a little below mid-line.
        y: y + Math.round(step / 2 + style.size * 0.36),
      });
      y += step;
    }
  };

  // Club colour bar.
  ops.push({ fill: COLOR.brand, h: 16, kind: "box", r: 0, w: HH69_DONE_IMAGE_WIDTH, x: 0, y: 0 });
  ops.push({ fill: COLOR.gold, h: 4, kind: "box", r: 0, w: HH69_DONE_IMAGE_WIDTH, x: 0, y: 16 });
  y = 20 + 52;

  // Crest + page title and project name.
  const crestSize = 112;
  const titleX = PAD + (crest ? crestSize + 28 : 0);
  const titleWidth = HH69_DONE_IMAGE_WIDTH - PAD - titleX;
  const titleLines = lines(input.pageTitle, { size: 36, weight: 600 }, titleWidth).length;
  const projectLines = lines(record.cohortTitle, { size: 32 }, titleWidth).length;
  const blockHeight = titleLines * lineHeight(36) + projectLines * lineHeight(32);
  const headerTop = y;
  const headerHeight = Math.max(crest ? crestSize : 0, blockHeight);
  if (crest) ops.push({ image: crest, kind: "image", size: crestSize, x: PAD, y: headerTop + (headerHeight - crestSize) / 2 });
  y = headerTop + (headerHeight - blockHeight) / 2;
  text(input.pageTitle, { color: COLOR.brand, size: 36, weight: 600, width: titleWidth, x: titleX });
  text(record.cohortTitle, { color: COLOR.muted, size: 32, width: titleWidth, x: titleX });
  y = headerTop + headerHeight + 44;
  ops.push({ fill: COLOR.line, h: 2, kind: "box", r: 0, w: INNER, x: PAD, y });
  y += 2 + 52;

  // Confirmed: check mark, booking ref, applicant.
  ops.push({ cx: HH69_DONE_IMAGE_WIDTH / 2, cy: y + 48, kind: "check", r: 48 });
  y += 96 + 20;
  text("สมัครสำเร็จ", { align: "center", color: COLOR.success, lead: 1.4, size: 52, weight: 600 });
  if (record.preview) text("ตัวอย่างเท่านั้น ยังไม่ได้บันทึกการสมัครจริง", { align: "center", color: COLOR.warning, size: 30, weight: 500 });
  if (record.test) text("โครงการทดสอบ ไม่ใช่การสมัครเรียนจริง", { align: "center", color: COLOR.warning, size: 30, weight: 500 });
  y += 12;
  text("เลขที่การจอง", { align: "center", color: COLOR.muted, size: 30, weight: 500 });
  text(record.ref, { align: "center", color: COLOR.brand, lead: 1.25, size: 104, weight: 600 });
  text(record.name, { align: "center", size: 40, weight: 500 });
  y += 36;

  // Each class group in a framed box.
  record.items.forEach((item, index) => {
    const boxAt = ops.length;
    const top = y;
    const x = PAD + 40;
    const width = INNER - 80;
    const dates = Array.isArray(item.sessions) && item.sessions.length ? item.sessions : null;
    y += 32;
    if (record.items.length > 1) text(`กลุ่มที่ ${index + 1}`, { color: COLOR.muted, size: 28, weight: 500, width, x });
    text(dates ? hh69RoundEvery(item) : formatThaiDateLong(item.starts_at), { size: 36, weight: 600, width, x });
    text(hh69RoundTime(item), { lead: 1.35, size: 60, weight: 600, width, x });
    y += 6;
    if (dates) {
      text(sessionsLine(dates), { size: 30, width, x });
      y += 8;
    }
    text(`ผู้สอน  ${item.coach}`, { color: COLOR.muted, size: 30, width, x });
    if (item.location) text(`สถานที่  ${item.location}`, { color: COLOR.muted, size: 30, width, x });
    y += 6;
    text(`ผู้สมัครลำดับที่ ${item.queueNo} จาก ${item.capacity}`, { color: COLOR.brand, size: 34, weight: 600, width, x });
    y += 24;
    ops.splice(boxAt, 0, { fill: COLOR.white, h: y - top, kind: "box", r: 24, stroke: COLOR.line, w: INNER, x: PAD, y: top });
    y += 24;
  });

  y += 8;
  text(`ยืนยันเมื่อ ${hh69FormatConfirmedAt(record.confirmedAt)}`, { align: "center", color: COLOR.muted, size: 30 });
  y += 28;

  // What to do with the picture.
  const noteAt = ops.length;
  const noteTop = y;
  y += 28;
  text(`แสดงภาพนี้หรือแจ้งเลขที่การจอง ${record.ref} เมื่อต้องการสอบถามหรือยกเลิกการสมัคร`, {
    color: COLOR.warning,
    size: 30,
    weight: 500,
    width: INNER - 64,
    x: PAD + 32,
  });
  y += 20;
  ops.splice(noteAt, 0, { fill: COLOR.warningBg, h: y - noteTop, kind: "box", r: 20, w: INNER, x: PAD, y: noteTop });
  y += 28;
  if (input.contactText.trim()) text(input.contactText.trim(), { align: "center", color: COLOR.muted, size: 28 });
  y += PAD - 16;

  canvas.width = HH69_DONE_IMAGE_WIDTH;
  canvas.height = Math.ceil(y);
  // Resizing cleared the canvas and its state: background first, then everything in order.
  ctx.fillStyle = COLOR.white;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const op of ops) paint(ctx, op);
}
