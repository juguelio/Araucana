import sharp from "sharp";
import { decodeReceiptHeic, receiptImageSize, receiptMaxPixels } from "@/lib/payments/receipt-image";
import { isHeicReceipt, validateReceiptContent } from "@/lib/payments/receipt-validation";
import { FeedbackFileError, feedbackFileName, type PreparedFeedbackFile } from "./storage";
import { feedbackFileSizeError } from "./tickets";

export function isFeedbackImage(file: File) {
  return isHeicReceipt(file) || ["image/jpeg", "image/png", "image/webp"].includes(file.type);
}

export async function prepareFeedbackImage(file: File): Promise<PreparedFeedbackFile> {
  if (!isFeedbackImage(file)) throw new FeedbackFileError("Adjuntá imágenes JPG, PNG, WEBP o HEIC/HEIF.");
  try {
    if (await validateReceiptContent(file)) throw new Error("Formato inválido");
    const photo = isHeicReceipt(file) ? await decodeReceiptHeic(file) : null;
    const image = photo
      ? sharp(photo.data, { raw: { width: photo.width, height: photo.height, channels: 4 } })
      : sharp(await file.arrayBuffer(), { limitInputPixels: receiptMaxPixels });
    const { width, height } = (await image.metadata()).autoOrient;
    const bytes = await image.autoOrient().resize({
      ...receiptImageSize(width, height), fit: "inside", withoutEnlargement: true
    }).webp({ quality: 90 }).toBuffer();
    return { bytes: new Uint8Array(bytes), fileName: feedbackFileName(file.name, "webp", "imagen"), format: "webp" };
  } catch {
    throw new FeedbackFileError("No pudimos abrir una de las imágenes. Probá con otra captura o foto.");
  }
}

export async function prepareFeedbackImages(files: File[]) {
  const sizeError = feedbackFileSizeError(files);
  if (sizeError) throw new FeedbackFileError(sizeError);

  const prepared: PreparedFeedbackFile[] = [];
  for (const file of files) prepared.push(await prepareFeedbackImage(file));
  return prepared;
}
