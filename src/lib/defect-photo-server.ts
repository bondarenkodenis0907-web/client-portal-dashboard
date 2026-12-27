import sharp from "sharp";
import {
  photoInputLimit,
  photoStoredLimit,
  photoMaxSide,
} from "./defect-photo";

export async function boundedPhotoBody(request: Request) {
  const sizeHeader = request.headers.get("content-length");
  if (
    sizeHeader !== null &&
    (!/^\d+$/.test(sizeHeader) || Number(sizeHeader) > photoInputLimit)
  )
    throw new Error("Photo too large");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing photo");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > photoInputLimit) {
        await reader.cancel();
        throw new Error("Photo too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

export async function normalizeDefectPhoto(input: Buffer) {
  if (!input.length || input.length > photoInputLimit)
    throw new Error("Invalid photo size");
  const image = sharp(input, {
    limitInputPixels: 16_000_000,
    failOn: "warning",
  });
  if ((await image.metadata()).format !== "jpeg")
    throw new Error("JPEG required");
  // Rotate according to the source orientation and remove ALL metadata.
  // Baseline sRGB JPEG without APP segments matches the database envelope.
  const source = image
    .rotate()
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb");
  for (const [side, quality] of [
    [photoMaxSide, 82],
    [photoMaxSide, 65],
    [1200, 60],
    [900, 50],
  ]) {
    const bytes = await source
      .clone()
      .resize(side, side, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality, progressive: false, chromaSubsampling: "4:2:0" })
      .toBuffer();
    if (bytes.length <= photoStoredLimit) return bytes;
  }
  throw new Error("Photo could not be compressed");
}
