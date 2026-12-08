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
    result = { message: "Token emitido. Copialo ahora y entregalo al responsable del servidor por un canal privado.", token };
  } else if (action === "revocar") {
    await prisma.agencyIntegration.updateMany({ where: { agencyName }, data: { tokenHash: null, tokenIssuedAt: null } });
    result = { message: "Token revocado." };
  } else if (action === "autorizar") {
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const person = await prisma.user.findUnique({ where: { email }, select: { id: true, isActive: true } });
    if (!person?.isActive) return { message: "Ingresá el email de una cuenta activa de Araucana." };
    await prisma.$transaction(async tx => {
      const integration = await tx.agencyIntegration.upsert({
        where: { agencyName }, create: { agencyName }, update: { agencyName }, select: { id: true }
      });
      await tx.agencyWidgetMember.createMany({ data: [{ integrationId: integration.id, userId: person.id }], skipDuplicates: true });
    });
    result = { message: "Acceso personal habilitado." };
  } else if (action === "quitar") {
    await prisma.agencyWidgetMember.deleteMany({ where: { id: String(form.get("responsable")), integration: { agencyName } } });
    result = { message: "Acceso personal retirado." };
  } else {
    return { message: "Elegí una operación válida." };
  }
  revalidatePath("/admin/clientes");
  return result;
}
