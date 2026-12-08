import { randomBytes } from "node:crypto";
import { ApiError } from "@/lib/api/responses";
import { hashToken } from "@/lib/auth/service";
import { extractBearerToken } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

const apiPrefix = "ara_ag_";
const widgetPrefix = "ara_wg_";
export type AgencyAccess = { id: string; agencyName: string; userId: string | null };

export function newAgencyToken() {
  return apiPrefix + randomBytes(32).toString("base64url");
}

export async function requireAgencyAccess(request: Request): Promise<AgencyAccess> {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (token?.length === apiPrefix.length + 43 && token.startsWith(apiPrefix)) {
    const agency = await prisma.agencyIntegration.findUnique({
      where: { tokenHash: hashToken(token) }, select: { id: true, agencyName: true }
    });
    if (agency) return { ...agency, userId: null };
  }
  if (token?.length === widgetPrefix.length + 43 && token.startsWith(widgetPrefix)) {
    const now = new Date();
    const grant = await prisma.agencyWidgetGrant.findFirst({
      where: { tokenHash: hashToken(token), expiresAt: { gt: now }, session: { expiresAt: { gt: now } }, member: { user: { isActive: true } } },
      select: { member: { select: { userId: true, integration: { select: { id: true, agencyName: true } } } } }
    });
    if (grant) return { ...grant.member.integration, userId: grant.member.userId };
  }
  throw new ApiError("CREDENCIAL_INVALIDA", "La credencial de la agencia venció o fue revocada.", 401);
}

/** Se invoca en una ventana de Araucana con la sesión personal verificada. El iframe recibe sólo este permiso. */
export async function issueWidgetGrant(integrationId: string, userId: string, sessionToken: string) {
  const now = new Date();
  return prisma.$transaction(async tx => {
    const member = await tx.agencyWidgetMember.findFirst({
      where: { integrationId, userId, user: { isActive: true } }, select: { id: true }
    });
    const session = await tx.session.findFirst({
      where: { userId, tokenHash: hashToken(sessionToken), expiresAt: { gt: now } }, select: { id: true, expiresAt: true }
    });
    if (!member || !session) throw new ApiError("ACCESO_DENEGADO", "Tu cuenta necesita acceso al widget de esta agencia.", 403);
    const token = widgetPrefix + randomBytes(32).toString("base64url");
    const expiresAt = new Date(Math.min(now.getTime() + 60 * 60 * 1000, +session.expiresAt));
    await tx.agencyWidgetGrant.deleteMany({ where: { memberId: member.id, expiresAt: { lte: now } } });
    await tx.agencyWidgetGrant.create({ data: { tokenHash: hashToken(token), memberId: member.id, sessionId: session.id, expiresAt } });
    return token;
  });
}
