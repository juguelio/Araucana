"use server";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { runImport } from "@/lib/accounting/referencias/product-import";
export async function simular(data: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  return runImport(prisma, actor.id, data, "preview");
}
export async function confirmar(data: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  return runImport(prisma, actor.id, data, "confirm");
}
