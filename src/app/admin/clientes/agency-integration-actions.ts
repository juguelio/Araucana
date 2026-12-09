"use server";

import { revalidatePath } from "next/cache";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { hashToken } from "@/lib/auth/service";
import { newAgencyToken } from "@/lib/agency-trips/access";
import { prisma } from "@/lib/db/prisma";

export type IntegrationResult = { message: string; token?: string };

export async function manageAgencyIntegration(agencyName: string, _previous: IntegrationResult, form: FormData): Promise<IntegrationResult> {
  await getCurrentAdminOrRedirect();
  const agency = await prisma.referralAgency.findUnique({ where: { name: agencyName }, select: { name: true } });
  if (!agency) return { message: "No se encontró la ficha de la agencia." };
  const action = form.get("accion");
  let result: IntegrationResult;
  if (action === "emitir") {
    const token = newAgencyToken();
    const credential = { tokenHash: hashToken(token), tokenIssuedAt: new Date() };
    await prisma.agencyIntegration.upsert({
      where: { agencyName }, create: { agencyName, ...credential }, update: credential
    });
    result = { message: "Token emitido. Copialo ahora y guardalo en el servidor de la agencia.", token };
  } else if (action === "revocar") {
    await prisma.agencyIntegration.updateMany({ where: { agencyName }, data: { tokenHash: null, tokenIssuedAt: null } });
    result = { message: "Token revocado." };
  } else {
    return { message: "Elegí una operación válida." };
  }
  revalidatePath("/admin/clientes");
  return result;
}
