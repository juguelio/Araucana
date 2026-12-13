"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { readReviewScope } from "@/lib/traveler/review-scope";
import { necesitaSeguimiento } from "./seguimiento";
import { normalizeShortCode } from "@/lib/booking/codes";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { siteOrigin } from "@/lib/site-origin";
import { campaignId, eligible, expiry, invitationByBooking, invitationMessage, lookupInvitation, recent } from "@/lib/traveler/survey-invitations";

const base = "/admin/reservas/calificaciones";
function fail(reason: string): never { redirect(base + "?error=" + encodeURIComponent(reason)); }

export async function guardarCampana(form: FormData) {
  await getCurrentAdminOrRedirect();
  const percent = Number(form.get("percent"));
  const validDays = Number(form.get("dias"));
  if (!Number.isInteger(percent) || percent < 1 || percent > 99 || !Number.isInteger(validDays) || validDays < 1 || validDays > 365)
    fail("Ingresá un descuento entre 1 y 99% y una vigencia entre 1 y 365 días.");
  const settings = { percent, validDays, enabled: form.get("activa") === "on" };
  await prisma.surveyCampaign.upsert({ where: { id: campaignId }, update: settings, create: { id: campaignId, ...settings } });
  revalidatePath(base);
  redirect(base + "?vista=invitaciones");
}

export async function prepararInvitacion(form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const shortCode = normalizeShortCode(String(form.get("reserva") ?? ""));
  const auto = form.get("modo") === "campana";
  if ((!auto && !/^[A-Z0-9]{8}$/.test(shortCode)) || form.get("consentimiento") !== "on")
    fail("Revisá el código y confirmá la autorización para WhatsApp.");
  const now = new Date();
  const offer = await prisma.$transaction(async tx => {
    const row = auto ? await invitationByBooking(String(form.get("viaje") ?? ""), form.get("tipo"), tx) : await lookupInvitation(shortCode, tx);
    if (!row || !eligible(row, now) || (auto && !recent(row, now))) fail("La reserva ya no está pendiente de encuesta.");
    if (!row.phone || !row.email) fail("Completá el email y el teléfono del titular en la reserva.");
    if (auto && (row.shortCode !== shortCode || row.phone !== form.get("telefono")))
      fail("Cambió el contacto de la reserva. Verificá el teléfono antes de abrir WhatsApp.");
    let percent: number;
    let expiresAt: Date;
    if (auto) {
      const campaign = await tx.surveyCampaign.findUnique({ where: { id: campaignId } });
      if (!campaign?.enabled || campaign.updatedAt.toISOString() !== form.get("version"))
        fail("La campaña cambió. Revisá las condiciones vigentes.");
      percent = campaign.percent;
      expiresAt = expiry(now, campaign.validDays);
    } else {
      percent = Number(form.get("percent"));
      const date = String(form.get("vence") ?? "");
      expiresAt = new Date(date + "T23:59:59.999-03:00");
      if (!Number.isInteger(percent) || percent < 1 || percent > 99 || !Number.isFinite(+expiresAt) ||
          argentinaDateKey(expiresAt) !== date || +expiresAt <= +now) fail("Revisá el descuento y el vencimiento.");
    }
    const saved = await tx.surveyOffer.upsert({ where: row.source, update: {},
      create: { ...row.source, percent, expiresAt, authorizedPhone: row.phone, recipientEmail: row.email, createdById: actor.id } });
    if (saved.recipientEmail !== row.email || saved.authorizedPhone !== row.phone || +saved.expiresAt <= +now || saved.coupon)
      fail("La invitación venció, ya fue respondida o cambiaron los datos de contacto.");
    return saved;
  });
  revalidatePath(base);
  if (auto) {
    const url = invitationMessage(offer, await siteOrigin(), shortCode);
    if (url) redirect(url);
  }
  redirect(base + "?invitacion=" + offer.id);
}

export async function atenderCalificacion(form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const id = String(form.get("id") ?? "");
  const version = new Date(String(form.get("version") ?? ""));
  if (!id || !Number.isFinite(+version)) fail("Volvé a abrir la respuesta para atenderla.");
  const { count } = await prisma.tripReview.updateMany({
    where: { id, updatedAt: version, handledAt: null, ...necesitaSeguimiento },
    // updatedAt identifica la versión escrita por el pasajero.
    data: { handledAt: new Date(), handledBy: actor.name || actor.email, updatedAt: version }
  });
  revalidatePath(base);
  redirect(base + "?vista=seguimiento&estado=" + (count ? "atendida" : "actualizada"));
}

export async function guardarEquipoExcursion(form: FormData) {
  await getCurrentAdminOrRedirect();
  const id = String(form.get("reserva") ?? "");
  const driver = String(form.get("chofer") ?? "") || null;
  const vehicle = String(form.get("nave") ?? "") || null;
  const params = new URLSearchParams({ vista: form.get("vista") === "seguimiento" ? "seguimiento" : "resultados" });
  const scope = readReviewScope(String(form.get("tipo") ?? ""), String(form.get("ficha") ?? ""));
  if (scope) {
    params.set("tipo", scope.kind);
    params.set("ficha", scope.id);
  }
  const search = String(form.get("buscar") ?? "").trim().slice(0, 100);
  if (search) params.set("buscar", search);
  if (form.get("atendidas") === "1") params.set("atendidas", "1");
  const page = Number(form.get("pagina"));
  if (Number.isSafeInteger(page) && page > 1) params.set("page", String(page));
  const result = await prisma.$transaction(async tx => {
    if (driver && !(await tx.user.findFirst({ where: { id: driver, role: "DRIVER" }, select: { id: true } }))) return "invalido";
    if (vehicle && !(await tx.vehicle.findUnique({ where: { id: vehicle }, select: { id: true } }))) return "invalido";
    const { count } = await tx.excursionBooking.updateMany({
      where: { id, review: { isNot: null }, operatingDriverId: String(form.get("choferAnterior") ?? "") || null,
        operatingVehicleId: String(form.get("naveAnterior") ?? "") || null },
      data: { operatingDriverId: driver, operatingVehicleId: vehicle }
    });
    return count ? "guardado" : "cambio";
  });
  revalidatePath(base);
  params.set("equipo", result);
  redirect(base + "?" + params);
}
