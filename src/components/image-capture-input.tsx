"use client";

import { AlertTriangle, Camera, FileText, RotateCcw, Upload, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { requestDirectUpload } from "@/app/actions/uploads";
import { buttonClass, fieldHint, fieldLabel } from "@/components/ui/styles";
import {
  type DirectUploadTarget,
  INLINE_UPLOAD_MAX_BYTES,
  chooseUploadMode,
  directUploadField,
  directUploadTargets,
  fallbackAfterDirectFailure,
  uploadLimitBytes,
} from "@/lib/files/direct-upload";
import { sniffFileType } from "@/lib/files/sniff";
import { DirectUploadError, putToSignedUrl } from "@/lib/files/upload-xhr";
import { ImageCompressError, compressFailureMessages, compressImage } from "@/lib/images/compress";
import { readHead } from "@/lib/images/heic";
import { type ImagePresetKey, formatBytes } from "@/lib/images/presets";

/** Largest file sent inside the form (Vercel takes at most 4.5 MB per request). */
export const UNCOMPRESSED_MAX_BYTES = INLINE_UPLOAD_MAX_BYTES;

const imageAccept = "image/jpeg,image/png,image/webp,image/heic,image/heif";

type Picked = { kind: "image" | "pdf"; name: string; note: string; previewUrl: string | null; size: number };

/** A file that goes straight to storage (too big for the form). */
type Direct =
  | { status: "uploading"; progress: number }
  | { status: "done"; ticket: string }
  | { message: string; status: "failed"; file: File };

const invalidTypeMessage = "ไฟล์ต้องเป็นรูป JPG, PNG, WebP หรือ PDF";

function setInputFiles(input: HTMLInputElement | null, files: File[]) {
  if (!input) return false;
  try {
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    input.files = transfer.files;
    return true;
  } catch {
    return false;
  }
}

function isPdf(file: File) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

/** Shows the upload state while the surrounding form is being sent. */
function SendingBar({ label }: { label: string | null }) {
  const { pending } = useFormStatus();
  if (!pending || label === null) return null;
  return <ProgressBar label={label} />;
}

/** Indeterminate bar, or a filled one when `value` (0–1) is known. */
function ProgressBar({ label, value }: { label: string; value?: number }) {
  const percent = value === undefined ? null : Math.round(value * 100);
  return (
    <div className="mt-2" role="status">
      <p className="text-xs font-medium text-ink-muted tabular-nums">{label}</p>
      <div
        aria-label={label}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={percent ?? undefined}
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-brand-50"
        role="progressbar"
      >
        {percent === null ? (
          <div className="h-full w-1/3 animate-[upload-progress_1.2s_ease-in-out_infinite] rounded-full bg-brand-600 motion-reduce:w-full motion-reduce:animate-none" />
        ) : (
          <div className="h-full rounded-full bg-brand-600 transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${percent}%` }} />
        )}
      </div>
      {percent === null ? <style>{"@keyframes upload-progress{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}"}</style> : null}
    </div>
  );
}

export type ImageCaptureInputProps = {
  /** Keep PDFs as they are (slips from internet banking). */
  allowPdf?: boolean;
  /** Show a "ถ่ายรูป" button that opens the rear camera. Defaults to true for slips and scorecards. */
  camera?: boolean;
  /**
   * Send files over 1 MB straight to storage (signed upload URL) instead of inside the form, so
   * files up to 10 MB work. Defaults to "slip" / "scorecard" for those presets; `false` turns it
   * off. The server action must read the field with `readUploadSource(formData, name)`.
   */
  directUpload?: DirectUploadTarget | false;
  disabled?: boolean;
  hint?: string;
  label?: string;
  /** Form field name of the (compressed) file. A direct upload sends `${name}Upload` instead. */
  name: string;
  preset: ImagePresetKey;
  required?: boolean;
  /** eventPhoto preset: form field name for the 480px thumbnail copy. */
  thumbnailName?: string;
  /** Slips: the payment purpose, used as the storage folder of a direct upload. */
  uploadPurpose?: string;
};

/**
 * File picker that re-encodes photos on the phone before they are sent (size per preset, EXIF and
 * GPS removed, rotated upright; HEIC converted first when the browser cannot read it). The real
 * `<input type="file" name=…>` stays in the form, so it works inside any server-action form.
 * Files too big for a form request go straight to storage with a progress bar, and the form
 * carries a ticket instead. Shows a preview, progress while shrinking/uploading/sending, and holds
 * the file when the phone is offline so the member can press "ส่งอีกครั้ง" instead of picking again.
 */
export function ImageCaptureInput({
  allowPdf = false,
  camera,
  directUpload,
  disabled,
  hint,
  label = "รูปภาพ",
  name,
  preset,
  required,
  thumbnailName,
  uploadPurpose,
}: ImageCaptureInputProps) {
  const id = useId();
  const mainRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const thumbRef = useRef<HTMLInputElement>(null);
  const pickButtonRef = useRef<HTMLButtonElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [direct, setDirectState] = useState<Direct | null>(null);
  const busyRef = useRef(false);
  const directRef = useRef<Direct | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const previewRef = useRef<string | null>(null);
  const showCamera = camera ?? (preset === "slip" || preset === "scorecard");
  const target: DirectUploadTarget | null =
    directUpload === false ? null : (directUpload ?? (preset === "slip" ? "slip" : preset === "scorecard" ? "scorecard" : null));
  const ticket = direct?.status === "done" ? direct.ticket : null;

  const setDirect = useCallback((next: Direct | null) => {
    directRef.current = next;
    setDirectState(next);
  }, []);

  const showPreview = useCallback((next: Picked | null) => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = next?.previewUrl ?? null;
    setPicked(next);
  }, []);

  const cancelUpload = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setDirect(null);
  }, [setDirect]);

  const clear = useCallback(() => {
    cancelUpload();
    showPreview(null);
    if (mainRef.current) mainRef.current.value = "";
    if (cameraRef.current) cameraRef.current.value = "";
    if (thumbRef.current) thumbRef.current.value = "";
  }, [cancelUpload, showPreview]);

  /** Puts `file` into the form's file input (unless it is already the picked file there). */
  function placeInForm(file: File) {
    if (mainRef.current?.files?.[0] === file) return true;
    return setInputFiles(mainRef.current, [file]);
  }

  /** Sends `file` straight to storage; on failure falls back to the form when it fits. */
  async function uploadDirect(file: File) {
    if (!target) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError("");
    setDirect({ progress: 0, status: "uploading" });

    const fail = (message: string) => {
      if (fallbackAfterDirectFailure(file.size) === "inline" && placeInForm(file)) {
        setDirect(null);
        return;
      }
      setDirect({ file, message, status: "failed" });
    };

    try {
      // Real type from the first bytes, so the object path and its content agree.
      const sniffed = sniffFileType(await readHead(file, 16));
      if (!sniffed.ok || !directUploadTargets[target].allowed.includes(sniffed.type.kind)) {
        setDirect(null);
        setError(invalidTypeMessage);
        showPreview(null);
        return;
      }
      const grant = await requestDirectUpload({ contentType: sniffed.type.mime, purpose: uploadPurpose ?? null, size: file.size, target });
      if (controller.signal.aborted) return;
      if (!grant.ok) {
        fail(grant.reason === "too-large" ? "ไฟล์ใหญ่เกิน 10 MB" : "อัปโหลดไฟล์ใหญ่ไม่ได้ตอนนี้ ลองอีกครั้ง หรือเลือกไฟล์ที่เล็กกว่า 4 MB");
        return;
      }
      const typed = file.type === sniffed.type.mime ? file : new File([file], file.name, { type: sniffed.type.mime });
      await putToSignedUrl(grant.signedUrl, typed, {
        onProgress: (progress) => {
          if (!controller.signal.aborted) setDirect({ progress, status: "uploading" });
        },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setDirect({ status: "done", ticket: grant.ticket });
    } catch (caught) {
      if (controller.signal.aborted || (caught instanceof DirectUploadError && caught.aborted)) return;
      fail(
        typeof navigator !== "undefined" && navigator.onLine === false
          ? "ไม่มีสัญญาณอินเทอร์เน็ต ไฟล์ยังอยู่ ต่อเน็ตแล้วกดลองอีกครั้ง"
          : "อัปโหลดไม่สำเร็จ กดลองอีกครั้ง",
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  /** Sends the final file: inside the form when small, straight to storage when big. */
  function deliver(file: File, preview: Picked, thumbnail?: File | null) {
    const mode = chooseUploadMode(file.size, { direct: Boolean(target) });
    const dropPreview = () => {
      if (preview.previewUrl) URL.revokeObjectURL(preview.previewUrl);
    };
    if (mode === "too-large") {
      dropPreview();
      setError(
        target
          ? `ไฟล์ใหญ่เกิน ${formatBytes(uploadLimitBytes(true))}`
          : preview.kind === "pdf"
            ? "ไฟล์ PDF ใหญ่เกิน 4 MB ถ่ายภาพหน้าจอแล้วส่งเป็นรูปแทน"
            : `ไฟล์ใหญ่เกิน ${formatBytes(uploadLimitBytes(false))}`,
      );
      clear();
      return;
    }

    if (mode === "inline") {
      cancelUpload();
      if (!placeInForm(file)) {
        dropPreview();
        setError(compressFailureMessages.encode);
        clear();
        return;
      }
    } else {
      // The big file must not travel in the form body as well.
      if (mainRef.current) mainRef.current.value = "";
    }
    if (thumbnailName && thumbnail) setInputFiles(thumbRef.current, [thumbnail]);
    if (cameraRef.current) cameraRef.current.value = "";
    showPreview(preview);
    // Not awaited: the picker is free again while the bar shows the upload; the form waits for it.
    if (mode === "direct") void uploadDirect(file);
  }

  async function handlePick(source: HTMLInputElement) {
    const file = source.files?.[0];
    setError("");
    setOffline(false);
    if (!file) {
      if (source === mainRef.current) clear();
      return;
    }
    cancelUpload();

    if (isPdf(file)) {
      if (!allowPdf) {
        setError("เลือกได้เฉพาะรูปภาพ JPG, PNG หรือ WebP");
        clear();
        return;
      }
      deliver(file, { kind: "pdf", name: file.name, note: formatBytes(file.size), previewUrl: null, size: file.size });
      return;
    }

    busyRef.current = true;
    setBusy("กำลังย่อรูป…");
    try {
      const result = await compressImage(file, preset, { onConvert: () => setBusy("กำลังแปลงรูป HEIC…") });
      deliver(
        result.file,
        {
          kind: "image",
          name: result.file.name,
          note:
            result.file.size < file.size
              ? `${formatBytes(result.file.size)} · ย่อจาก ${formatBytes(file.size)}`
              : formatBytes(result.file.size),
          previewUrl: URL.createObjectURL(result.file),
          size: result.file.size,
        },
        result.thumbnail,
      );
    } catch (caught) {
      // Browsers that cannot decode the photo or re-encode at all: send the original when it is
      // a JPEG/PNG/WebP (straight to storage when big), otherwise ask for another file.
      const reason = caught instanceof ImageCompressError ? caught.reason : "encode";
      if (reason !== "heic" && /^image\/(jpeg|png|webp)$/.test(file.type)) {
        deliver(file, { kind: "image", name: file.name, note: formatBytes(file.size), previewUrl: URL.createObjectURL(file), size: file.size });
      } else {
        setError(compressFailureMessages[reason]);
        clear();
      }
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  // Guard the surrounding form: wait for the photo to finish shrinking or uploading, keep the
  // file when offline, and say what is missing instead of the browser bubble on a hidden input.
  useEffect(() => {
    const form = mainRef.current?.form;
    if (!form) return;

    /** Why the form cannot be sent yet, or null. */
    function waitingMessage() {
      if (busyRef.current) return "รอย่อรูปเสร็จก่อน แล้วกดส่งอีกครั้ง";
      if (directRef.current?.status === "uploading") return "รออัปโหลดไฟล์เสร็จก่อน แล้วกดส่งอีกครั้ง";
      if (directRef.current?.status === "failed") return "อัปโหลดไฟล์ไม่สำเร็จ กด “ลองอีกครั้ง” ก่อนส่ง";
      return null;
    }

    function onSubmit(event: SubmitEvent) {
      const waiting = waitingMessage();
      if (waiting) {
        event.preventDefault();
        setError(waiting);
        return;
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        event.preventDefault();
        setOffline(true);
      }
    }
    function onInvalid(event: Event) {
      if (event.target !== mainRef.current) return;
      event.preventDefault();
      setError(waitingMessage() ?? "กรุณาเลือกไฟล์");
      pickButtonRef.current?.focus();
    }
    function onReset() {
      clear();
      setOffline(false);
      setError("");
    }
    function onOnline() {
      setOffline(false);
    }

    form.addEventListener("submit", onSubmit);
    form.addEventListener("invalid", onInvalid, true);
    form.addEventListener("reset", onReset);
    window.addEventListener("online", onOnline);
    return () => {
      form.removeEventListener("submit", onSubmit);
      form.removeEventListener("invalid", onInvalid, true);
      form.removeEventListener("reset", onReset);
      window.removeEventListener("online", onOnline);
    };
  }, [clear]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  const accept = allowPdf ? `${imageAccept},application/pdf` : imageAccept;
  const describedBy = [error ? `${id}-error` : null, `${id}-hint`].filter(Boolean).join(" ");
  const uploading = direct?.status === "uploading";
  const pickedNote = picked ? (ticket ? `${picked.note} · อัปโหลดแล้ว` : picked.note) : "";

  return (
    <div aria-labelledby={`${id}-label`} className="min-w-0" role="group">
      <p className={fieldLabel} id={`${id}-label`}>
        {label}
        {required ? (
          <span aria-hidden="true" className="text-danger">
            {" "}*
          </span>
        ) : null}
      </p>

      <div className={`mt-1.5 rounded-lg border bg-white p-3 ${error ? "border-danger" : "border-line"}`}>
        {picked ? (
          <div className="mb-3 flex items-center gap-3">
            {picked.previewUrl ? (
              // A local object URL; next/image cannot optimise it.
              // eslint-disable-next-line @next/next/no-img-element
              <img alt="ตัวอย่างไฟล์ที่เลือก" className="size-16 shrink-0 rounded-md border border-line object-cover" src={picked.previewUrl} />
            ) : (
              <span className="flex size-16 shrink-0 items-center justify-center rounded-md border border-line bg-canvas">
                <FileText className="size-6 text-ink-subtle" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">{picked.name}</p>
              <p className="text-xs text-ink-subtle tabular-nums">{pickedNote}</p>
            </div>
            <button
              aria-label="เอาไฟล์นี้ออก"
              className={buttonClass("ghost", "sm")}
              disabled={disabled}
              onClick={() => {
                clear();
                setError("");
              }}
              type="button"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <button
            aria-describedby={describedBy}
            className={`${buttonClass("secondary", "md")} flex-1 sm:flex-none`}
            disabled={disabled || Boolean(busy)}
            onClick={() => mainRef.current?.click()}
            ref={pickButtonRef}
            type="button"
          >
            <Upload className="size-4" aria-hidden="true" />
            {picked ? "เปลี่ยนไฟล์" : allowPdf ? "เลือกรูปหรือ PDF" : "เลือกรูป"}
          </button>
          {showCamera ? (
            <button
              className={`${buttonClass("secondary", "md")} flex-1 sm:flex-none`}
              disabled={disabled || Boolean(busy)}
              onClick={() => cameraRef.current?.click()}
              type="button"
            >
              <Camera className="size-4" aria-hidden="true" />
              ถ่ายรูป
            </button>
          ) : null}
        </div>

        <input
          accept={accept}
          aria-hidden="true"
          className="sr-only"
          disabled={disabled}
          name={name}
          onChange={(event) => void handlePick(event.currentTarget)}
          ref={mainRef}
          required={required && !ticket}
          tabIndex={-1}
          type="file"
        />
        {ticket ? <input name={directUploadField(name)} type="hidden" value={ticket} /> : null}
        {showCamera ? (
          <input
            accept="image/*"
            aria-hidden="true"
            capture="environment"
            className="sr-only"
            disabled={disabled}
            onChange={(event) => void handlePick(event.currentTarget)}
            ref={cameraRef}
            tabIndex={-1}
            type="file"
          />
        ) : null}
        {thumbnailName ? <input aria-hidden="true" className="sr-only" name={thumbnailName} ref={thumbRef} tabIndex={-1} type="file" /> : null}

        {busy ? (
          <ProgressBar label={busy} />
        ) : uploading && picked ? (
          <ProgressBar
            label={`กำลังอัปโหลด ${Math.round(direct.progress * 100)}% จาก ${formatBytes(picked.size)}`}
            value={direct.progress}
          />
        ) : (
          <SendingBar label={ticket ? "กำลังบันทึก…" : picked ? `กำลังส่งไฟล์ ${formatBytes(picked.size)}…` : null} />
        )}
      </div>

      {direct?.status === "failed" ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-sm text-warning" role="alert">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 font-medium">{direct.message}</span>
          <button className={buttonClass("secondary", "sm")} disabled={disabled} onClick={() => void uploadDirect(direct.file)} type="button">
            <RotateCcw className="size-4" aria-hidden="true" />
            ลองอีกครั้ง
          </button>
        </div>
      ) : null}

      {offline ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-sm text-warning" role="alert">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 font-medium">ไม่มีสัญญาณอินเทอร์เน็ต ไฟล์ยังอยู่ ต่อเน็ตแล้วกดส่งอีกครั้ง</span>
          <button
            className={buttonClass("secondary", "sm")}
            onClick={() => {
              setOffline(false);
              mainRef.current?.form?.requestSubmit();
            }}
            type="button"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            ส่งอีกครั้ง
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-danger" id={`${id}-error`} role="alert">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : null}
      <span className={fieldHint} id={`${id}-hint`}>
        {hint ?? (allowPdf ? `รูปภาพ หรือ PDF ไม่เกิน ${formatBytes(uploadLimitBytes(Boolean(target)))}` : "รูปภาพ JPG, PNG หรือ WebP")}
      </span>
    </div>
  );
}
