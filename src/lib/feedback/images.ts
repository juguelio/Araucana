import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { del, get, put } from "@vercel/blob";
import sharp from "sharp";
import { decodeReceiptHeic, receiptImageSize, receiptMaxPixels } from "@/lib/payments/receipt-image";
import { isHeicReceipt, validateReceiptContent } from "@/lib/payments/receipt-validation";
import { feedbackImageSizeError } from "./tickets";

const localPrefix = ".local-receipts/";
const filePrefix = "feedback/";

export class FeedbackImageError extends Error {}

export async function prepareFeedbackImages(files: File[]) {
  const sizeError = feedbackImageSizeError(files);
  if (sizeError) throw new FeedbackImageError(sizeError);

  const prepared = [];
  for (const file of files) {
    const heic = isHeicReceipt(file);
    if (!heic && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      throw new FeedbackImageError("Adjuntá imágenes JPG, PNG, WEBP o HEIC/HEIF.");
    }
    try {
      if (await validateReceiptContent(file)) throw new Error("Formato inválido");
      const photo = heic ? await decodeReceiptHeic(file) : null;
      const image = photo
        ? sharp(photo.data, { raw: { width: photo.width, height: photo.height, channels: 4 } })
        : sharp(await file.arrayBuffer(), { limitInputPixels: receiptMaxPixels });
      const { width, height } = (await image.metadata()).autoOrient;
      const bytes = await image.autoOrient().resize({
        ...receiptImageSize(width, height), fit: "inside", withoutEnlargement: true
      }).webp({ quality: 90 }).toBuffer();
      const stem = file.name.replace(/[\x00-\x1f\x7f/\\]/g, "_").replace(/\.[^.]*$/, "").trim();
      const name = Array.from(stem).slice(0, 115).join("");
      prepared.push({ bytes: new Uint8Array(bytes), fileName: `${name || "imagen"}.webp` });
    } catch {
      throw new FeedbackImageError("No pudimos abrir una de las imágenes. Probá con otra captura o foto.");
    }
  }
  return prepared;
}

export function feedbackImageKey() {
  const key = `${filePrefix}${randomUUID()}.webp`;
  if (process.env.BLOB_READ_WRITE_TOKEN) return key;
  if (process.env.VERCEL) throw new FeedbackImageError("El almacenamiento de imágenes todavía no está configurado.");
  return localPrefix + key;
}

export async function storeFeedbackImage(key: string, bytes: Uint8Array<ArrayBuffer>) {
  if (key.startsWith(localPrefix)) {
    const path = join(process.cwd(), key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes, { flag: "wx" });
    return;
  }
  await put(key, new Blob([bytes], { type: "image/webp" }), {
    access: "private", contentType: "image/webp", addRandomSuffix: false
  });
}

export async function removeFeedbackImages(keys: string[]) {
  await Promise.allSettled(keys.map((key) => key.startsWith(localPrefix) ? unlink(join(process.cwd(), key)) : del(key)));
}

export async function readFeedbackImage(key: string) {
  if (key.startsWith(localPrefix)) {
    if (process.env.VERCEL) return null;
    try {
      return new Uint8Array(await readFile(join(process.cwd(), key)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  const blob = await get(key, { access: "private" });
  return blob?.stream ?? null;
}
