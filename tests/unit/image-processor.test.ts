import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import {
  INVALID_IMAGE_MESSAGE,
  MAX_INPUT_PIXELS,
  MAX_PHOTO_BYTES,
  detectImageMagicBytes,
  validateAndProcessAssetPhoto,
} from "@/infrastructure/media/image-processor";
import {
  deleteAssetPhoto,
  isValidPhotoStorageKey,
  readAssetPhoto,
  saveAssetPhoto,
} from "@/infrastructure/media/photo-storage";
import { generateSyntheticAssetPhotoWebp } from "@/infrastructure/media/synthetic-photo";

describe("Task 15 — Image Processor Security & Private Photo Storage (Unit)", () => {
  let tempUploadDir = "";

  beforeAll(() => {
    tempUploadDir = mkdtempSync(path.join(tmpdir(), "sim-aset-photo-unit-"));
  });

  afterAll(() => {
    if (tempUploadDir) {
      rmSync(tempUploadDir, { recursive: true, force: true });
    }
  });

  test("validates magic bytes strictly for JPEG, PNG, and WebP and rejects SVG/text/HTML/PDF", async () => {
    const jpegBuf = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 0, g: 107, b: 63 } },
    })
      .jpeg()
      .toBuffer();
    const pngBuf = await sharp({
      create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 107, b: 63, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const webpBuf = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 161, g: 98, b: 7 } },
    })
      .webp()
      .toBuffer();

    expect(detectImageMagicBytes(jpegBuf)).toBe("jpeg");
    expect(detectImageMagicBytes(pngBuf)).toBe("png");
    expect(detectImageMagicBytes(webpBuf)).toBe("webp");

    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const fakeJpgText = Buffer.from("not an image at all, disguised as photo.jpg");
    const pdfBuf = Buffer.from("%PDF-1.7 fake pdf");

    expect(detectImageMagicBytes(svgBuf)).toBeNull();
    expect(detectImageMagicBytes(fakeJpgText)).toBeNull();
    expect(detectImageMagicBytes(pdfBuf)).toBeNull();
  });

  test("strips EXIF/GPS metadata, resizes oversized images to <= 1200px, and outputs WebP", async () => {
    const jpegWithExif = await sharp({
      create: { width: 1800, height: 1200, channels: 3, background: { r: 15, g: 118, b: 110 } },
    })
      .withExif({
        IFD0: {
          Make: "SecretCameraCorp",
          Model: "GPS-Tracker-9000",
          ImageDescription: "CONFIDENTIAL_LOCATION_BANDA_ACEH",
        },
      })
      .jpeg({ quality: 90 })
      .toBuffer();

    const inputMeta = await sharp(jpegWithExif).metadata();
    expect(inputMeta.exif).toBeDefined();
    expect(jpegWithExif.toString("latin1")).toContain("SecretCameraCorp");

    const processed = await validateAndProcessAssetPhoto(jpegWithExif);
    expect(processed.mimeType).toBe("image/webp");
    expect(processed.width).toBeLessThanOrEqual(1200);
    expect(processed.height).toBeLessThanOrEqual(1200);

    const outMeta = await sharp(processed.data).metadata();
    expect(outMeta.format).toBe("webp");
    expect(outMeta.exif).toBeUndefined();
    expect(outMeta.xmp).toBeUndefined();
    expect(outMeta.iptc).toBeUndefined();
    expect(processed.data.toString("latin1")).not.toContain("SecretCameraCorp");
    expect(processed.data.toString("latin1")).not.toContain("CONFIDENTIAL_LOCATION");
  });

  test("rejects >2MB files, SVG, disguised non-image, corrupt image, and >25MP decompression bombs with uniform error message", async () => {
    expect(MAX_PHOTO_BYTES).toBe(2 * 1024 * 1024);
    expect(MAX_INPUT_PIXELS).toBe(25_000_000);

    // >2MB buffer
    const oversized = Buffer.alloc(MAX_PHOTO_BYTES + 1, 0xff);
    await expect(validateAndProcessAssetPhoto(oversized)).rejects.toThrow(/2 MB/i);

    // SVG, text disguised as jpg, corrupt truncated jpeg -> all produce identical INVALID_IMAGE_MESSAGE
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>');
    const textAsJpg = Buffer.from("Hello world pretending to be JPEG");
    const corruptJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);

    for (const bad of [svg, textAsJpg, corruptJpg]) {
      let msg = "";
      try {
        await validateAndProcessAssetPhoto(bad);
      } catch (e) {
        msg = e instanceof Error ? e.message : String(e);
      }
      expect(msg).toBe(INVALID_IMAGE_MESSAGE);
    }

    // Decompression bomb: solid-color 6000x6000 PNG (36 MP > 25 MP, tiny compressed size)
    const bombPng = await sharp({
      create: { width: 6000, height: 6000, channels: 3, background: { r: 255, g: 255, b: 255 } },
      limitInputPixels: false,
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bombPng.byteLength).toBeLessThan(MAX_PHOTO_BYTES);

    let bombMsg = "";
    try {
      await validateAndProcessAssetPhoto(bombPng);
    } catch (e) {
      bombMsg = e instanceof Error ? e.message : String(e);
    }
    expect(bombMsg).toBe(INVALID_IMAGE_MESSAGE);
  });

  test("enforces random storage key format, blocks path traversal, saves/reads/deletes cleanly, and generates synthetic dummy photo", async () => {
    for (const badKey of [
      "../.env",
      "..\\..\\windows\\win.ini",
      "sub/dir.webp",
      "a".repeat(32) + ".jpg",
      "not-hex-key.webp",
      "a".repeat(32) + ".webp\0.png",
      "",
    ]) {
      expect(isValidPhotoStorageKey(badKey)).toBe(false);
      expect(await readAssetPhoto(badKey, tempUploadDir)).toBeNull();
    }

    const synthetic = await generateSyntheticAssetPhotoWebp({
      code: "BAS-ELK-2026-0001",
      label: "Laptop Operasional",
      category: "ELK",
    });
    const meta = await sharp(synthetic).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();

    const key = await saveAssetPhoto(synthetic, tempUploadDir);
    expect(isValidPhotoStorageKey(key)).toBe(true);
    expect(existsSync(path.join(tempUploadDir, key))).toBe(true);

    const readBack = await readAssetPhoto(key, tempUploadDir);
    expect(readBack).not.toBeNull();
    expect(readBack!.equals(synthetic)).toBe(true);

    await deleteAssetPhoto(key, tempUploadDir);
    expect(existsSync(path.join(tempUploadDir, key))).toBe(false);
  });
});
