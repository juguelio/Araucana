import { decodeReceiptHeic, receiptImageSize, receiptImageTargetBytes, receiptJpeg, receiptTransportBytes } from "./receipt-image";
import { isHeicReceipt, validateReceiptContent, validateReceiptFile } from "./receipt-validation";

export class ReceiptPreparationError extends Error {}

async function decodePhoto(file: File) {
  try {
    // El navegador aplica la orientación EXIF de las fotos del celular.
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (error) {
    if (!isHeicReceipt(file)) throw error;
    // Sólo se descarga el decodificador en navegadores sin soporte HEIC nativo.
    const { data, width, height } = await decodeReceiptHeic(file);
    return createImageBitmap(new ImageData(data, width, height));
  }
}

function encode(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob?.size && blob.type === "image/jpeg" ? resolve(blob) : reject(new Error()),
      "image/jpeg", quality);
  });
}

async function compressPhoto(file: File) {
  const photo = await decodePhoto(file);
  const canvas = document.createElement("canvas");
  try {
    const { width, height } = receiptImageSize(photo.width, photo.height);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(photo, 0, 0, width, height);
    let jpeg = await encode(canvas, 0.86);
    if (jpeg.size > receiptImageTargetBytes) jpeg = await encode(canvas, 0.76);
    return jpeg.size < file.size ? receiptJpeg(file, jpeg) : file;
  } finally {
    photo.close();
    canvas.width = canvas.height = 0;
  }
}

export async function prepareReceiptFile(file: File, disabilityDocument = false): Promise<File> {
  const keepOriginal = disabilityDocument || file.type === "application/pdf";
  if (keepOriginal && file.size > receiptTransportBytes) {
    throw new ReceiptPreparationError("El archivo supera los 4 MB. Elegí un PDF o una foto más liviana.");
  }
  const error = validateReceiptFile(file);
  if (error) throw new ReceiptPreparationError(error);
  if (keepOriginal || file.size <= 256 * 1024) return file;
  const invalid = await validateReceiptContent(file);
  if (invalid) throw new ReceiptPreparationError(invalid);
  // Si el navegador no puede procesarla, el servidor todavía puede hacerlo si entra en el envío.
  const prepared = await compressPhoto(file).catch(() => file);
  if (prepared.size > receiptTransportBytes) {
    throw new ReceiptPreparationError("No pudimos reducir la foto a 4 MB. Mandá una captura o elegí un JPG o PDF más liviano.");
  }
  return prepared;
}
