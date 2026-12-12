import sharp from "sharp";

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_MULTIPART_REQUEST_BYTES = MAX_PHOTO_BYTES + 64 * 1024; // 2 MB + 64 KB multipart overhead
export const MAX_INPUT_PIXELS = 25_000_000; // 25 megapixels (anti decompression bomb)
export const MAX_OUTPUT_DIMENSION = 1200;

export const INVALID_IMAGE_MESSAGE =
  "File foto tidak valid atau rusak. Gunakan gambar JPEG, PNG, atau WebP yang sah.";

export const PAYLOAD_TOO_LARGE_MESSAGE =
  "Ukuran file foto melebihi batas maksimal 2 MB.";

export type DetectedImageFormat = "jpeg" | "png" | "webp";

export class PayloadTooLargeError extends Error {
  readonly status = 413;
  constructor(message: string = PAYLOAD_TOO_LARGE_MESSAGE) {
    super(message);
    this.name = "PayloadTooLargeError";
  }
}

export class InvalidImageError extends Error {
  readonly status = 400;
  constructor(message: string = INVALID_IMAGE_MESSAGE) {
    super(message);
    this.name = "InvalidImageError";
  }
}

/**
 * Validates raw file signature (magic bytes) strictly for JPEG, PNG, and WebP.
 * Never trusts file extensions or client MIME types; rejects SVG, HTML, PDF, and text.
 */
export function detectImageMagicBytes(buffer: Uint8Array): DetectedImageFormat | null {
  if (buffer.byteLength < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "webp";
  }

  return null;
}

/**
 * Reads a request body stream up to `maxBytes`, aborting immediately before
 * buffering oversized payloads into memory.
 */
export async function readBoundedRequestBuffer(
  request: Request,
  maxBytes: number = MAX_MULTIPART_REQUEST_BYTES
): Promise<Buffer> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      if (request.body) {
        await request.body.cancel().catch(() => undefined);
      }
      throw new PayloadTooLargeError();
    }
  }

  if (!request.body) {
    return Buffer.alloc(0);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new PayloadTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

export interface ProcessedAssetPhoto {
  data: Buffer;
  mimeType: "image/webp";
  width: number;
  height: number;
  sizeBytes: number;
}

/**
 * Strictly validates magic bytes, enforces size & pixel limits (25 MP anti-decompression-bomb),
 * strips all EXIF/GPS/XMP/IPTC metadata, resizes to max 1200px, and re-encodes as WebP.
 * Every invalid, disguised, SVG, corrupt, or oversized-dimension image throws the identical
 * InvalidImageError message.
 */
export async function validateAndProcessAssetPhoto(
  input: Buffer
): Promise<ProcessedAssetPhoto> {
  if (input.byteLength > MAX_PHOTO_BYTES) {
    throw new PayloadTooLargeError();
  }

  if (input.byteLength === 0) {
    throw new InvalidImageError();
  }

  const detected = detectImageMagicBytes(input);
  if (!detected) {
    throw new InvalidImageError();
  }

  try {
    const metadata = await sharp(input, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: "error",
    }).metadata();

    if (
      !metadata.format ||
      !["jpeg", "png", "webp"].includes(metadata.format) ||
      !metadata.width ||
      !metadata.height ||
      metadata.width * metadata.height > MAX_INPUT_PIXELS
    ) {
      throw new InvalidImageError();
    }

    // Re-encoding without `.withMetadata()` strips EXIF, GPS, XMP, and IPTC completely.
    // `.rotate()` applies EXIF orientation before stripping orientation tags.
    const { data, info } = await sharp(input, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: "error",
    })
      .rotate()
      .resize({
        width: MAX_OUTPUT_DIMENSION,
        height: MAX_OUTPUT_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });

    return {
      data,
      mimeType: "image/webp",
      width: info.width,
      height: info.height,
      sizeBytes: data.byteLength,
    };
  } catch (err) {
    if (err instanceof PayloadTooLargeError || err instanceof InvalidImageError) {
      throw err;
    }
    throw new InvalidImageError();
  }
}
