/**
 * Comprobantes de contabilidad (7-dic): la factura del taller, el ticket del peaje, la foto de la
 * transferencia con la que pagó una agencia.
 *
 * Reglas que importan:
 *
 * - **Un egreso no deja de tener comprobante porque el mes esté cerrado.** Adjuntar documentación no
 *   cambia ningún número; lo que no se puede es borrarla de un mes cerrado. Si el contador ya firmó,
 *   la foto sigue ahí.
 * - Se guarda en el blob privado de Vercel (nunca público: son facturas con datos del cliente). Sin
 *   token, el desarrollo guarda los archivos fuera de la carpeta pública.
 * - El archivo se sirve por una ruta con control de acceso (`/admin/contabilidad/comprobante/<id>`),
 *   no por la URL del blob.
 */

import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { prisma } from "@/lib/db/prisma";
import { recordAudit, type AuditActor } from "@/lib/audit/record";
import { normalizeReceipt } from "@/lib/payments/receipt-normalization";
import { assertMesAbierto, mesDeFecha, nombreDelMes } from "./cierre";

export const ATTACHMENT_TARGETS = ["ENTRY", "TRIP_PAYMENT"] as const;
export type AttachmentTarget = (typeof ATTACHMENT_TARGETS)[number];

/** un comprobante por vez alcanza para el uso real; cinco deja lugar a la factura + el remito. */
export const MAX_ATTACHMENTS_PER_TARGET = 5;

const EXTENSION_POR_TIPO: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif"
};

/** `<tripId>:<paymentId>` → la clave con la que se guarda el comprobante de un cobro. */
export function claveDeCobro(tripId: string, paymentId: string) {
  return `${tripId}:${paymentId}`;
}

export function parseClaveDeCobro(clave: string) {
  const [tripId, paymentId, extra] = clave.split(":");
  if (!tripId || !paymentId || extra !== undefined) return null;
  return { tripId, paymentId };
}

/**
 * Nombre del archivo dentro del storage: estable, sin acentos, sin espacios y sin el nombre original
 * (el original puede traer el nombre del pasajero, y esta ruta no es adivinable pero tampoco hace
 * falta que lo sea).
 */
export function storageKeyDeComprobante(target: AttachmentTarget, targetId: string, fileName: string, contentType: string) {
  const carpeta = target === "ENTRY" ? "egresos" : "cobros";
  const limpio = targetId.replace(/[^\w-]+/g, "_").slice(0, 80);
  const extension = EXTENSION_POR_TIPO[contentType] ?? "bin";
  const sello = createHash("sha1").update(`${fileName}:${Date.now()}:${Math.random()}`).digest("hex").slice(0, 12);
  return `contabilidad/${carpeta}/${limpio}/${sello}.${extension}`;
}

/** Nada de lo que sube el admin tiene que poder ejecutarse ni servirse como HTML. */
export function esTipoPermitido(contentType: string) {
  return Boolean(EXTENSION_POR_TIPO[contentType]);
}

export type ComprobanteGuardado = {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  uploadedAt: Date;
  uploadedByName: string | null;
};

export async function guardarArchivoDeContabilidad(key: string, file: File, retry = false) {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { put } = await import("@vercel/blob");
    await put(key, file, { access: "private", contentType: file.type, addRandomSuffix: false, ...(retry && { allowOverwrite: true }) });
    return key;
  }

  if (process.env.VERCEL) throw new Error("Falta configurar el almacenamiento privado de comprobantes.");
  const keyLocal = `.local-receipts/${key}`;
  const destino = join(process.cwd(), keyLocal);
  await mkdir(dirname(destino), { recursive: true });
  await writeFile(destino, new Uint8Array(await file.arrayBuffer()));
  return keyLocal;
}

export async function prepararComprobante(target: AttachmentTarget, targetId: string, archivo: File) {
  const file = await normalizeReceipt(archivo);
  if (!esTipoPermitido(file.type)) throw new Error("Elegí un PDF o una imagen válida.");
  const storageKey = await guardarArchivoDeContabilidad(storageKeyDeComprobante(target, targetId, file.name, file.type), file);
  const fileName = file.name.replace(/[\r\n"\\]/g, "_").slice(0, 120) || "comprobante";
  return { target, targetId, storageKey, fileName, contentType: file.type, size: file.size };
}

export async function registrarComprobante(tx: Prisma.TransactionClient, archivo: Awaited<ReturnType<typeof prepararComprobante>>, actor?: AuditActor | null) {
  const { target, targetId } = archivo;
  if (target === "TRIP_PAYMENT") {
    const clave = parseClaveDeCobro(targetId);
    if (!clave) throw new Error("Elegí un cobro del viaje.");
    await tx.$queryRaw`SELECT id FROM "SpecialTrip" WHERE id = ${clave.tripId} FOR UPDATE`;
    const trip = await tx.specialTrip.findUnique({where: {id: clave.tripId}, select: {payments: true}});
    if (!Array.isArray(trip?.payments) || !trip.payments.some(p => p && typeof p === "object" && !Array.isArray(p) && p.id === clave.paymentId)) {
      throw new Error("Ese cobro ya no existe.");
    }
  } else {
    const filas = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "AccountingEntry" WHERE id = ${targetId} FOR UPDATE`;
    if (!filas.length) throw new Error("Ese egreso ya no existe.");
  }
  const cantidad = await tx.accountingAttachment.count({ where: { target, targetId } });
  if (cantidad >= MAX_ATTACHMENTS_PER_TARGET) throw new Error(`Este movimiento ya tiene ${MAX_ATTACHMENTS_PER_TARGET} comprobantes.`);
  const fila = await tx.accountingAttachment.create({
    data: { ...archivo, uploadedById: actor?.id ?? null, uploadedByName: actor?.name ?? actor?.email ?? null }
  });
  await recordAudit(tx, {
    actor, action: "CREATE", entity: "ACCOUNTING_ENTRY", entityId: targetId, entityLabel: "Comprobante",
    summary: `Comprobante adjuntado: ${fila.fileName}.`, changes: null
  });
  return fila;
}

export async function adjuntarComprobante(input: {
  target: AttachmentTarget; targetId: string; file: File; actor?: AuditActor | null;
}): Promise<ComprobanteGuardado> {
  const archivo = await prepararComprobante(input.target, input.targetId, input.file);
  try {
    return await prisma.$transaction(tx => registrarComprobante(tx, archivo, input.actor));
  } catch (error) {
    await borrarArchivo(archivo.storageKey);
    throw error;
  }
}

/**
 * Borra un comprobante. En un mes cerrado no se toca: si el contador ya lo vio, la evidencia queda.
 */
export async function borrarComprobante(id: string, actor?: AuditActor | null) {
  const fila = await prisma.accountingAttachment.findUnique({ where: { id } });
  if (!fila) return;

  if (fila.target === "ENTRY") {
    const egreso = await prisma.accountingEntry.findUnique({ where: { id: fila.targetId }, select: { occurredAt: true } });
    if (egreso) {
      try {
        await assertMesAbierto(egreso.occurredAt);
      } catch {
        throw new Error(`${nombreDelMes(mesDeFecha(egreso.occurredAt))} está cerrado: un comprobante de un mes cerrado no se borra.`);
      }
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.accountingAttachment.delete({ where: { id } });
    await recordAudit(tx, {
      actor,
      action: "DELETE",
      entity: "ACCOUNTING_ENTRY",
      entityId: fila.targetId,
      entityLabel: "Comprobante",
      summary: `Comprobante eliminado: ${fila.fileName}.`,
      changes: null
    });
  });

  await borrarArchivo(fila.storageKey);
}

function rutaLocal(key: string) {
  if (key.startsWith(".local-receipts/")) return join(process.cwd(), key);
  if (key.startsWith("local/")) return join(process.cwd(), "public", key);
}
export async function borrarArchivo(key: string) {
  const ruta = rutaLocal(key);
  if (ruta) {
    await unlink(ruta).catch(() => {});
    return;
  }
  const { del } = await import("@vercel/blob");
  await del(key).catch(() => {});
}

/** Los comprobantes de varios movimientos, agrupados por `target:targetId`. */
export async function comprobantesDe(target: AttachmentTarget, targetIds: string[]) {
  const mapa = new Map<string, ComprobanteGuardado[]>();
  if (!targetIds.length) return mapa;

  const filas = await prisma.accountingAttachment.findMany({
    where: { target, targetId: { in: targetIds } },
    orderBy: { uploadedAt: "asc" }
  });

  for (const fila of filas) {
    const lista = mapa.get(fila.targetId) ?? [];
    lista.push({
      id: fila.id,
      fileName: fila.fileName,
      contentType: fila.contentType,
      size: fila.size,
      uploadedAt: fila.uploadedAt,
      uploadedByName: fila.uploadedByName
    });
    mapa.set(fila.targetId, lista);
  }

  return mapa;
}

export type ArchivoDeComprobante = { bytes: ArrayBuffer; fileName: string; contentType: string };

/** Para la ruta que sirve el archivo. Devuelve `null` si el comprobante no existe. */
export async function leerComprobante(id: string, target?: AttachmentTarget): Promise<ArchivoDeComprobante | null> {
  const fila = await prisma.accountingAttachment.findFirst({ where: { id, target } });
  if (!fila) return null;

  const ruta = rutaLocal(fila.storageKey);
  if (ruta) {
    const buf = await readFile(ruta);
    const bytes = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    return { bytes, fileName: fila.fileName, contentType: fila.contentType };
  }

  const { get } = await import("@vercel/blob");
  const resultado = await get(fila.storageKey, { access: "private" });
  if (!resultado?.stream) return null;
  const bytes = await new Response(resultado.stream).arrayBuffer();
  return { bytes, fileName: fila.fileName, contentType: fila.contentType };
}
