import JSZip from "jszip";
import { validateReceiptContent } from "@/lib/payments/receipt-validation";
import { isFeedbackImage, prepareFeedbackImage } from "./images";
import { FeedbackFileError, feedbackContentTypes, feedbackFileName, type PreparedFeedbackFile } from "./storage";
import { feedbackFileSizeError } from "./tickets";

const compoundFileSignature = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

function documentFormat(file: File) {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext === "pdf" || ext === "xlsx" || ext === "xls") return ext;
  if (file.type === feedbackContentTypes.pdf) return "pdf";
  if (file.type === feedbackContentTypes.xlsx) return "xlsx";
  if (file.type === feedbackContentTypes.xls) return "xls";
}

async function prepareDocument(file: File, format: "pdf" | "xlsx" | "xls"): Promise<PreparedFeedbackFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const fileName = feedbackFileName(file.name, format);
  if (format === "pdf") {
    const pdf = new File([bytes], fileName, { type: feedbackContentTypes.pdf });
    if (await validateReceiptContent(pdf)) throw new FeedbackFileError("No pudimos abrir uno de los PDF. Elegí un archivo PDF válido.");
  } else if (format === "xlsx") {
    // Alcanza con leer el índice del paquete. El contenido de las hojas se entrega como archivo.
    const workbook = await JSZip.loadAsync(bytes).catch(() => null);
    if (!workbook?.file("[Content_Types].xml") || !workbook.file("xl/workbook.xml")) {
      throw new FeedbackFileError("No pudimos reconocer una de las planillas. Elegí un archivo de Excel válido.");
    }
  } else {
    const workbook = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const hasWorkbook = ["Workbook", "Book"].some((stream) => workbook.includes(Buffer.from(stream + "\0", "utf16le"), 512));
    if (!workbook.subarray(0, 8).equals(compoundFileSignature) || !hasWorkbook) {
      throw new FeedbackFileError("No pudimos reconocer una de las planillas. Elegí un archivo de Excel válido.");
    }
  }
  return { bytes, fileName, format };
}

export async function prepareFeedbackAttachments(files: File[]) {
  const sizeError = feedbackFileSizeError(files);
  if (sizeError) throw new FeedbackFileError(sizeError);

  const prepared: PreparedFeedbackFile[] = [];
  for (const file of files) {
    const format = documentFormat(file);
    if (format) prepared.push(await prepareDocument(file, format));
    else if (isFeedbackImage(file)) prepared.push(await prepareFeedbackImage(file));
    else throw new FeedbackFileError("Adjuntá una imagen, un PDF o un archivo de Excel (.xlsx o .xls).");
  }
  return prepared;
}
