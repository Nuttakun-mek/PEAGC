import { describe, expect, it, vi } from "vitest";

import { HeicConversionError, convertHeicToJpeg, decodeWithHeicFallback, isHeicFile, loadHeicConverter, looksLikeHeic } from "./heic";

const heicMock = vi.hoisted(() => ({ heicTo: vi.fn(async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" })) }));
vi.mock("heic-to/next", () => heicMock);

const text = (value: string) => Array.from(value, (char) => char.charCodeAt(0));
const heicBytes = new Uint8Array([0, 0, 0, 0x18, ...text("ftypheic"), 0, 0, 0, 0, ...text("mif1heic")]);
const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, ...text("JFIF"), 0, 1, 1, 0, 0xff, 0xd9]);

const heicFile = (name = "IMG_1234.HEIC", type = "image/heic") => new File([heicBytes], name, { type });

/** Fake decoder: fails for anything but JPEG bytes, like Chrome with a HEIC photo. */
async function decodeJpegOnly(file: File) {
  const head = new Uint8Array(await file.slice(0, 3).arrayBuffer());
  if (head[0] !== 0xff || head[1] !== 0xd8) throw new DOMException("The source image could not be decoded.", "InvalidStateError");
  return { height: 3024, width: 4032 };
}

const jpegConverter = () => vi.fn(async () => new Blob([jpegBytes], { type: "image/jpeg" }));

describe("looksLikeHeic / isHeicFile", () => {
  it("trusts the first bytes when it has them", () => {
    expect(looksLikeHeic({ name: "x.bin", type: "" }, heicBytes)).toBe(true);
    expect(looksLikeHeic({ name: "x", type: "" }, new Uint8Array([0, 0, 0, 0x1c, ...text("ftypmif1")]))).toBe(true);
    // A JPEG renamed to .heic is not HEIC
    expect(looksLikeHeic({ name: "photo.heic", type: "image/heic" }, jpegBytes)).toBe(false);
    // MP4 has an ftyp box too, with another brand
    expect(looksLikeHeic({ name: "clip.mp4", type: "" }, new Uint8Array([0, 0, 0, 0x18, ...text("ftypisom")]))).toBe(false);
  });

  it("falls back to MIME type or name (Android often sends no type)", () => {
    expect(looksLikeHeic({ name: "a", type: "image/heif" })).toBe(true);
    expect(looksLikeHeic({ name: "a", type: "image/heic-sequence" })).toBe(true);
    expect(looksLikeHeic({ name: "IMG_0001.HEIC", type: "" })).toBe(true);
    expect(looksLikeHeic({ name: "IMG_0001.jpg", type: "image/jpeg" })).toBe(false);
  });

  it("reads the head of a real file", async () => {
    expect(await isHeicFile(new File([heicBytes], "no-extension", { type: "" }))).toBe(true);
    expect(await isHeicFile(new File([jpegBytes], "IMG.heic", { type: "image/heic" }))).toBe(false);
  });
});

describe("decodeWithHeicFallback", () => {
  it("does not load the converter when the browser decodes the photo (Safari)", async () => {
    const loadConverter = vi.fn(async () => jpegConverter());
    const file = new File([jpegBytes], "a.jpg", { type: "image/jpeg" });
    const result = await decodeWithHeicFallback(file, decodeJpegOnly, { loadConverter });
    expect(result).toEqual({ decoded: { height: 3024, width: 4032 }, file });
    expect(loadConverter).not.toHaveBeenCalled();
  });

  it("converts a HEIC photo the browser cannot decode, then decodes the JPEG copy", async () => {
    const convert = jpegConverter();
    const loadConverter = vi.fn(async () => convert);
    const onConvert = vi.fn();
    const result = await decodeWithHeicFallback(heicFile(), decodeJpegOnly, { loadConverter, onConvert });
    expect(onConvert).toHaveBeenCalledTimes(1);
    expect(convert).toHaveBeenCalledTimes(1);
    expect(result.decoded).toEqual({ height: 3024, width: 4032 });
    expect(result.file.name).toBe("IMG_1234.jpg");
    expect(result.file.type).toBe("image/jpeg");
  });

  it("re-throws other decode failures without converting", async () => {
    const loadConverter = vi.fn(async () => jpegConverter());
    const gif = new File([new Uint8Array(text("GIF89a"))], "a.gif", { type: "image/gif" });
    await expect(decodeWithHeicFallback(gif, decodeJpegOnly, { loadConverter })).rejects.toBeInstanceOf(DOMException);
    expect(loadConverter).not.toHaveBeenCalled();
  });

  it("reports a failed conversion as HeicConversionError (last resort: the Thai message)", async () => {
    const broken = vi.fn(async () => vi.fn(async () => Promise.reject(new Error("ERR_LIBHEIF format not supported"))));
    await expect(decodeWithHeicFallback(heicFile(), decodeJpegOnly, { loadConverter: broken })).rejects.toBeInstanceOf(HeicConversionError);

    const unloadable = vi.fn(async () => Promise.reject(new Error("ChunkLoadError")));
    await expect(decodeWithHeicFallback(heicFile(), decodeJpegOnly, { loadConverter: unloadable })).rejects.toBeInstanceOf(HeicConversionError);

    const empty = vi.fn(async () => vi.fn(async () => new Blob([])));
    await expect(convertHeicToJpeg(heicFile(), empty)).rejects.toBeInstanceOf(HeicConversionError);

    // converted, but the copy still cannot be decoded
    const notJpeg = vi.fn(async () => vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" })));
    await expect(decodeWithHeicFallback(heicFile(), decodeJpegOnly, { loadConverter: notJpeg })).rejects.toBeInstanceOf(HeicConversionError);
  });
});

describe("loadHeicConverter", () => {
  it("loads heic-to on demand and asks for JPEG", async () => {
    const convert = await loadHeicConverter();
    const blob = heicFile();
    const out = await convert(blob);
    expect(out.type).toBe("image/jpeg");
    expect(heicMock.heicTo).toHaveBeenCalledWith({ blob, quality: 0.92, type: "image/jpeg" });
  });
});
