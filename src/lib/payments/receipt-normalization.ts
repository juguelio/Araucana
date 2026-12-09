import { ApiError } from "@/lib/api/responses";
import { decodeReceiptHeic, receiptImageSize, receiptImageTargetBytes, receiptJpeg, receiptMaxPixels } from "./receipt-image";
import { isHeicReceipt, receiptUploadConfig, validateReceiptContent, validateReceiptFile } from "./receipt-validation";

async function encodePhoto(file: File, resize: boolean) {
  const { default: sharp } = await import("sharp");
  const heic = isHeicReceipt(file) ? await decodeReceiptHeic(file) : null;
  const image = heic
    ? sharp(heic.data, { raw: { width: heic.width, height: heic.height, channels: 4 } })
    : sharp(await file.arrayBuffer(), { limitInputPixels: receiptMaxPixels }).autoOrient();
  if (resize) {
    const { width, height } = (await image.metadata()).autoOrient;
    image.resize({ ...receiptImageSize(width, height), fit: "inside", withoutEnlargement: true });
  }
  const bytes = await image.flatten({ background: "#fff" }).jpeg({ quality: resize ? 83 : 90 }).toBuffer();
  return receiptJpeg(file, new Uint8Array(bytes));
}

type ReceiptOptions = { disabilityDocument?: boolean; maxSizeBytes?: number };

/** Respaldo para la API, fotos de iPhone y navegadores que no pudieron comprimir antes del envío. */
export async function normalizeReceipt(file: File, options: ReceiptOptions = {}): Promise<File> {
  const { disabilityDocument = false, maxSizeBytes = receiptUploadConfig.maxSizeBytes } = options;
  const fileError = validateReceiptFile(file);
  if (fileError) throw new ApiError("VALIDATION_ERROR", fileError, 400);
  const error = await validateReceiptContent(file);
  const heic = isHeicReceipt(file);
  const heicError = "No pudimos leer la foto HEIC/HEIF. Volvé a elegirla o enviá el comprobante como JPG o PDF.";
  if (error) throw new ApiError("VALIDATION_ERROR", heic ? heicError : error, 400);
  if (file.type === "application/pdf") return file;

  // Los JPEG ya preparados en el navegador no necesitan una segunda conversión.
  if (heic || (!disabilityDocument && file.size > receiptImageTargetBytes)) {
    let jpeg: File;
    try {
      jpeg = await encodePhoto(file, !disabilityDocument);
    } catch {
      throw new ApiError("VALIDATION_ERROR", heic ? heicError : "No pudimos abrir la imagen. Mandá una captura, un JPG o un PDF.", 400);
    }
    if (heic && jpeg.size > maxSizeBytes) {
      throw new ApiError("VALIDATION_ERROR", "La foto convertida es demasiado grande. Elegí una imagen más chica o enviá el comprobante como PDF.", 400);
    }
    if (heic || jpeg.size < file.size) return jpeg;
  }
  // Safari puede entregar una foto ya convertida a JPEG conservando el nombre HEIC.
  return file.type === "image/jpeg" && /\.hei[cf]$/i.test(file.name) ? receiptJpeg(file, file) : file;
}
