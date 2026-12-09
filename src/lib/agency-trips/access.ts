import { randomBytes } from "node:crypto";
import { ApiError } from "@/lib/api/responses";
import { hashToken } from "@/lib/auth/service";
import { extractBearerToken } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { activationMinutes, widgetMinutes } from "./contract";

const apiPrefix = "ara_ag_";
const ticketPrefix = "ara_inicio_";
const widgetPrefix = "ara_widget_";
export type AgencyAccess = { id: string; agencyName: string };

function tokenWithPrefix(prefix: string) {
  return prefix + randomBytes(32).toString("base64url");
}

export function newAgencyToken() {
  return tokenWithPrefix(apiPrefix);
}

function invalidCredential() {
  return new ApiError("CREDENCIAL_INVALIDA", "La credencial de la agencia venció o fue revocada.", 401);
}

function bearer(request: Request, prefix: string) {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token || token.length !== prefix.length + 43 || !token.startsWith(prefix)) throw invalidCredential();
  return hashToken(token);
}

async function privateAccess(request: Request) {
  const tokenHash = bearer(request, apiPrefix);
  const agency = await prisma.agencyIntegration.findUnique({ where: { tokenHash }, select: { id: true, agencyName: true } });
  if (!agency) throw invalidCredential();
  return { agency, tokenHash };
}

export async function requireAgencyAccess(request: Request): Promise<AgencyAccess> {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token?.startsWith(widgetPrefix)) return (await privateAccess(request)).agency;
  const session = await prisma.agencyWidgetSession.findFirst({
    where: { tokenHash: bearer(request, widgetPrefix), expiresAt: { gt: new Date() } },
    select: { apiTokenHash: true, integration: { select: { id: true, agencyName: true, tokenHash: true } } }
  });
  if (!session || session.apiTokenHash !== session.integration.tokenHash) throw invalidCredential();
  return { id: session.integration.id, agencyName: session.integration.agencyName };
}

/** Sólo el token privado puede emitir un enlace. El valor de apertura se usa una única vez. */
export async function issueWidgetLink(request: Request) {
  const { agency, tokenHash: apiTokenHash } = await privateAccess(request);
  const ticket = tokenWithPrefix(ticketPrefix);
  const now = new Date();
  const expiresAt = new Date(+now + activationMinutes * 60_000);
  await prisma.$transaction([
    prisma.agencyWidgetSession.deleteMany({ where: { integrationId: agency.id, expiresAt: { lte: now } } }),
    prisma.agencyWidgetSession.create({ data: { tokenHash: hashToken(ticket), integrationId: agency.id, apiTokenHash, expiresAt } })
  ]);
  return { integrationId: agency.id, ticket, expiresAt };
}

export async function activateWidget(request: Request, integrationId: string) {
  const tokenHash = bearer(request, ticketPrefix);
  const agency = await prisma.agencyIntegration.findUnique({ where: { id: integrationId }, select: { tokenHash: true } });
  if (!agency?.tokenHash) throw invalidCredential();
  const grant = tokenWithPrefix(widgetPrefix);
  const now = new Date();
  const expiresAt = new Date(+now + widgetMinutes * 60_000);
  // Consumir y reemplazar el enlace en una sola escritura evita dos aperturas simultáneas.
  const saved = await prisma.agencyWidgetSession.updateMany({
    where: { tokenHash, integrationId, apiTokenHash: agency.tokenHash, expiresAt: { gt: now } },
    data: { tokenHash: hashToken(grant), expiresAt }
  });
  if (!saved.count) throw invalidCredential();
  return { grant, expiresAt };
}
