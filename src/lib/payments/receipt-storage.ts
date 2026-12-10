import { put } from "@vercel/blob";
export { receiptUploadConfig, validateReceiptFile } from "./receipt-validation";

type StoredReceipt = {
  blobUrl: string;
  blobPathname: string;
  fileName: string;
  contentType: string;
  size: number;
  uploadedAt: Date;
};

function extensionForContentType(contentType: string) {
  const extensions: Record<string, string> = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp"
  };

  return extensions[contentType] ?? "bin";
}

function safeFileStem(fileName: string) {
  const stem = fileName.replace(/\.[^.]+$/, "");
  const normalized = stem
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  return normalized || "comprobante";
}

export async function storeManualPaymentReceipt(reservationCode: string, file: File, disabilityDocument = false, offlineKey?: string): Promise<StoredReceipt> {
  const uploadedAt = new Date();
  const extension = extensionForContentType(file.type);
  const folder = disabilityDocument ? "disability-documents" : "manual-payment-receipts";
  const stem = disabilityDocument ? "documentacion" : safeFileStem(file.name);
  const pathname = `${folder}/${reservationCode}/${offlineKey ?? `${uploadedAt.getTime()}-${stem}`}.${extension}`;
  const blob = await put(pathname, file, {
    access: "private",
    contentType: file.type,
    addRandomSuffix: offlineKey === undefined,
    ...(offlineKey && { allowOverwrite: true })
  });

  return {
    blobUrl: blob.url,
    blobPathname: blob.pathname,
    fileName: disabilityDocument ? `Documentación.${extension}` : file.name,
    contentType: blob.contentType || file.type,
    size: file.size,
    uploadedAt
  };
}
