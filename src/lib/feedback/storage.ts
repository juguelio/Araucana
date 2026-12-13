import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { del, get, put } from "@vercel/blob";

const localPrefix = ".local-receipts/";

export const feedbackContentTypes = {
  webp: "image/webp",
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel"
} as const;

type FeedbackFileFormat = keyof typeof feedbackContentTypes;

export type PreparedFeedbackFile = {
  bytes: Uint8Array<ArrayBuffer>;
  fileName: string;
  format: FeedbackFileFormat;
};

export type StoredFeedbackFile = { fileName: string; contentType: string; storageKey: string };

export class FeedbackFileError extends Error {}

export function feedbackFileName(name: string, format: FeedbackFileFormat, fallback = "adjunto") {
  const stem = name.replace(/[\x00-\x1f\x7f/\\]/g, "_").replace(/\.[^.]*$/, "").trim();
  return `${Array.from(stem).slice(0, 115).join("") || fallback}.${format}`;
}

export async function storeFeedbackFiles(files: PreparedFeedbackFile[]) {
  const stored: StoredFeedbackFile[] = [];
  if (!files.length) return stored;
  const useBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
  if (!useBlob && process.env.VERCEL) throw new FeedbackFileError("El almacenamiento de adjuntos todavía no está configurado.");

  try {
    for (const file of files) {
      const key = `feedback/${randomUUID()}.${file.format}`;
      const storageKey = useBlob ? key : localPrefix + key;
      const contentType = feedbackContentTypes[file.format];
      stored.push({ storageKey, fileName: file.fileName, contentType });

      if (useBlob) {
        await put(storageKey, new Blob([file.bytes], { type: contentType }), {
          access: "private", contentType, addRandomSuffix: false
        });
      } else {
        const path = join(process.cwd(), storageKey);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, file.bytes, { flag: "wx" });
      }
    }
  } catch (error) {
    await removeFeedbackFiles(stored);
    throw error;
  }
  return stored;
}

export async function removeFeedbackFiles(files: { storageKey: string }[], keep: { storageKey: string }[] = []) {
  const kept = new Set(keep.map((file) => file.storageKey));
  const keys = files.map((file) => file.storageKey).filter((key) => !kept.has(key));
  await Promise.allSettled(keys.map((key) => key.startsWith(localPrefix) ? unlink(join(process.cwd(), key)) : del(key)));
}

async function readFeedbackFile(key: string) {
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

export const feedbackPrivateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function feedbackFileResponse(file: StoredFeedbackFile) {
  const body = await readFeedbackFile(file.storageKey);
  if (!body) return new Response(null, { status: 404, headers: feedbackPrivateHeaders });
  const name = encodeURIComponent(file.fileName).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
  const disposition = file.contentType === feedbackContentTypes.webp ? "inline" : "attachment";
  return new Response(body, {
    headers: {
      ...feedbackPrivateHeaders,
      "Content-Type": file.contentType,
      "Content-Disposition": `${disposition}; filename*=UTF-8''${name}`
    }
  });
}
