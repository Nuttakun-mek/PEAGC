"use client";

import { Award } from "lucide-react";
import { useState } from "react";

import { buttonClass } from "@/components/ui/styles";
import { type CertificateInput, certificateLines, paintCertificate } from "@/lib/hh69/certificate-image";

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** The certificate as a PNG, drawn with the page's own font (Sarabun) once it is loaded. */
async function certificatePicture(input: CertificateInput) {
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  if (document.fonts) {
    await Promise.all([400, 500, 600].map((weight) => document.fonts.load(`${weight} 40px ${family}`, "ใบรับรองการเรียน").catch(() => [])));
  }
  const crest = await loadImage("/brand/peagc-crest-256.png");
  const canvas = document.createElement("canvas");
  paintCertificate(canvas, input, { crest, family });
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("toBlob failed"))), "image/png"));
}

function download(url: string, name: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

type Saving = "idle" | "working" | "shown" | "failed";

/**
 * "บันทึกใบรับรองการเรียน": draws the certificate when pressed. Phones get the share sheet (save to
 * photos, send in LINE); computers download it. The picture also shows below, to press and hold
 * where neither works (in-app browsers).
 */
export function CourseCertificateButton({ fileName, input }: { fileName: string; input: Omit<CertificateInput, "issuedAt"> }) {
  const [saving, setSaving] = useState<Saving>("idle");
  const [url, setUrl] = useState<string | null>(null);
  const [alt, setAlt] = useState("");

  async function save() {
    setSaving("working");
    try {
      const full = { ...input, issuedAt: new Date().toISOString() };
      const blob = await certificatePicture(full);
      const nextUrl = URL.createObjectURL(blob);
      if (url) URL.revokeObjectURL(url);
      setUrl(nextUrl);
      setAlt(certificateLines(full).join(" "));
      const file = new File([blob], fileName, { type: "image/png" });
      const phone = window.matchMedia?.("(pointer: coarse)").matches;
      if (phone && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: "ใบรับรองการเรียน" });
          setSaving("shown");
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            setSaving("idle");
            return;
          }
          // Share not allowed here: download instead.
        }
      }
      download(nextUrl, fileName);
      setSaving("shown");
    } catch {
      setSaving("failed");
    }
  }

  return (
    <div className="grid gap-2">
      <button className={`${buttonClass("primary", "lg")} w-full sm:w-fit`} disabled={saving === "working"} onClick={save} type="button">
        <Award className="size-4" aria-hidden="true" />
        {saving === "working" ? "กำลังสร้างใบรับรอง…" : "บันทึกใบรับรองการเรียน"}
      </button>
      <p aria-live="polite" className={`min-h-5 text-sm font-medium empty:hidden ${saving === "failed" ? "text-danger" : "text-success"}`}>
        {saving === "shown" ? "ถ้ายังไม่พบรูปในเครื่อง กดค้าง (หรือคลิกขวา) ที่รูปด้านล่างแล้วเลือกบันทึกรูปภาพ" : saving === "failed" ? "สร้างใบรับรองไม่สำเร็จ ลองอีกครั้ง" : ""}
      </p>
      {saving === "shown" && url ? (
        // A blob: URL drawn in this browser; next/image has nothing to optimise here.
        // eslint-disable-next-line @next/next/no-img-element
        <img alt={alt} className="w-full max-w-md rounded-lg border border-line shadow-card" src={url} />
      ) : null}
    </div>
  );
}
