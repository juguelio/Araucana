// Dejar margen para el resto del formulario dentro de los 4,5 MB de Vercel.
export const receiptTransportBytes = 4 * 1024 * 1024;
export const receiptImageTargetBytes = 768 * 1024;
export const receiptMaxPixels = 60_000_000;
export const receiptImageHelp = "Fotos de hasta 10 MB (JPG, PNG, WEBP o de iPhone). Se comprimen automáticamente. PDF de hasta 4 MB.";

// Limitar el área conserva más detalle en capturas largas que limitar sólo el alto.
export function receiptImageSize(width: number, height: number) {
  const scale = Math.min(1, Math.sqrt(3_200_000 / (width * height)), 8192 / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function receiptJpeg(file: File, bytes: BlobPart) {
  const stem = file.name.replace(/\.[^.]*$/, "") || "comprobante";
  return new File([bytes], `${stem}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
}

/** HEIC sin soporte nativo. Comprobar dimensiones antes de reservar los píxeles RGBA. */
export async function decodeReceiptHeic(file: File) {
  const { default: decode } = await import("heic-decode");
  const photos = await decode.all({ buffer: new Uint8Array(await file.arrayBuffer()) });
  try {
    const photo = photos[0];
    if (!photo || photo.width * photo.height > receiptMaxPixels) throw new Error("HEIC inválido o demasiado grande");
    return await photo.decode();
  } finally {
    photos.dispose();
  }
}
