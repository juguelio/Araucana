"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { readReviewScope } from "@/lib/traveler/review-scope";
import { necesitaSeguimiento } from "./seguimiento";
import { normalizeShortCode } from "@/lib/booking/codes";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { z } from "zod";
import { prepareApprovedArrivals } from "@/lib/traveler/arrival-batch";
import { prisma } from "@/lib/db/prisma";
import { campaignId, canConfirmArrival, eligible, expiry, inviteAfter, invitationByBooking, lookupInvitation, recent } from "@/lib/traveler/survey-invitations";

const base = "/admin/reservas/calificaciones";
function fail(reason: string): never { redirect(base + "?error=" + encodeURIComponent(reason)); }

export async function guardarCampana(form: FormData) {
  await getCurrentAdminOrRedirect();
  const percent = Number(form.get("percent"));
  const validDays = Number(form.get("dias"));
  if (!Number.isInteger(percent) || percent < 1 || percent > 99 || !Number.isInteger(validDays) || validDays < 1 || validDays > 365)
    fail("Ingresá un descuento entre 1 y 99% y una vigencia entre 1 y 365 días.");
  const version = String(form.get("version") ?? "");
  const arrivalWaitMinutes = Number(form.get("esperaLlegada") ?? 30);
  if (!Number.isInteger(arrivalWaitMinutes) || arrivalWaitMinutes < 0 || arrivalWaitMinutes > 240)
    fail("La espera después de llegar debe ser entre 0 y 240 minutos.");
  const settings = { percent, validDays, arrivalWaitMinutes };
  const result = version
    ? await prisma.surveyCampaign.updateMany({ where: campaignVersion(version), data: settings })
    : await prisma.surveyCampaign.createMany({ data: [{ id: campaignId, enabled: true, ...settings }], skipDuplicates: true });
  if (!result.count) fail("Otra persona modificó la campaña. Revisá los datos actuales.");
  volverACampana();
}

function campaignVersion(version: string) {
  const updatedAt = new Date(version);
  if (!Number.isFinite(+updatedAt)) fail("Volvé a abrir la configuración de la campaña.");
  return { id: campaignId, updatedAt };
}

function volverACampana(eliminada = false): never {
  revalidatePath(base);
  redirect(base + (eliminada ? "?vista=invitaciones&estado=eliminada" : "?vista=invitaciones"));
}

export async function cambiarEstadoCampana(form: FormData) {
  await getCurrentAdminOrRedirect();
  const where = campaignVersion(String(form.get("version") ?? ""));
  const action = form.get("accion");
  if (action !== "eliminar" && action !== "pausar" && action !== "reanudar") fail("Revisá la acción de campaña.");
  const result = action === "eliminar"
    ? await prisma.surveyCampaign.deleteMany({ where })
    : await prisma.surveyCampaign.updateMany({ where: { ...where, enabled: action === "pausar" }, data: { enabled: action === "reanudar" } });
  if (!result.count) fail("La campaña cambió. Revisá su estado actual.");
  volverACampana(action === "eliminar");
}

export async function confirmarLlegada(form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const id = String(form.get("reserva") ?? "");
  const now = new Date();
  const row = await invitationByBooking(id, "traslado");
  if (!row?.arrival || !canConfirmArrival(row, now) || row.arrival.updatedAt.toISOString() !== form.get("version"))
    fail("La llegada cambió. Revisá la reserva antes de confirmarla.");
  const result = await prisma.airportReservationDetails.updateMany({ where: {
    reservationId: id, direction: "ARRIVAL", arrivalCompletedAt: null, updatedAt: row.arrival.updatedAt,
    reservation: { status: "CONFIRMED", review: null, surveyOffer: null }
  }, data: { arrivalCompletedAt: now, arrivalCompletedById: actor.id } });
  if (!result.count) fail("La llegada ya fue actualizada.");
  revalidatePath("/mis-viajes");
  revalidatePath(base);
  redirect(base + "?vista=invitaciones&cola=llegadas&estado=llegada");
}

const seleccion = z.tuple([z.string().min(1), z.string(), z.string(), z.iso.datetime()]);

export async function autorizarLlegadas(form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const raw = form.getAll("llegada");
  if (!raw.length || raw.length > 15) fail("Marcá las llegadas que autorizaron la promoción en esta página.");
  const targets = raw.map(value => {
    try { return seleccion.parse(JSON.parse(String(value))); }
    catch { return fail("Revisá la selección de llegadas."); }
  });
  const now = new Date();
  await prisma.$transaction(async tx => {
    const camp = await tx.surveyCampaign.findUnique({ where: { id: campaignId } });
    if (!camp?.enabled || camp.updatedAt.toISOString() !== form.get("version")) fail("La campaña cambió. Revisá las condiciones.");
    for (const [id, phone, email, version] of targets) {
      const row = await invitationByBooking(id, "traslado", tx);
      if (!row?.arrival || row.offer || (!recent(row, now) && !canConfirmArrival(row, now)) ||
          row.phone !== phone || !phone || row.email !== email || !email || row.arrival.updatedAt.toISOString() !== version)
        fail("Cambió una reserva o su contacto. Revisá la tanda antes de autorizarla.");
      const { count } = await tx.airportReservationDetails.updateMany({
        where: { reservationId: id, updatedAt: row.arrival.updatedAt, direction: "ARRIVAL" },
        data: { surveyApprovedAt: now, surveyApprovedById: actor.id, surveyCampaignVersion: camp.updatedAt,
          surveyApprovedPhone: phone, surveyApprovedEmail: email }
      });
      if (!count) fail("La reserva cambió. Volvé a revisar la tanda.");
    }
  });
  await prepareApprovedArrivals();
  revalidatePath(base);
  redirect(base + "?vista=invitaciones&cola=preparadas&estado=autorizadas");
}

export async function retirarAutorizacion(form: FormData) {
  await getCurrentAdminOrRedirect();
  const version = new Date(String(form.get("version")));
  if (!Number.isFinite(+version)) fail("Volvé a abrir la llegada.");
  const { count } = await prisma.airportReservationDetails.updateMany({ where: {
    reservationId: String(form.get("reserva")), updatedAt: version, reservation: { surveyOffer: null }
  }, data: { surveyApprovedPhone: null, surveyApprovedEmail: null, surveyApprovedAt: null,
    surveyApprovedById: null, surveyCampaignVersion: null } });
  if (!count) fail("La invitación cambió. Revisá su estado en el historial.");
  volverACampana();
}

export async function prepararAutorizadas() {
  await getCurrentAdminOrRedirect();
  await prepareApprovedArrivals();
  revalidatePath(base);
  redirect(base + "?cola=preparadas");
}

export async function registrarEnvio(form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const id = String(form.get("invitacion") ?? "");
  await prisma.surveyOffer.updateMany({ where: { id, sentRecordedAt: null },
    data: { sentRecordedAt: new Date(), sentRecordedBy: actor.name?.trim() || actor.email } });
  revalidatePath(base);
  redirect(base + "?" + new URLSearchParams({ vista: "invitaciones", cola: "preparadas", invitacion: id }));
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
    if (!row.offer && row.roundTripId && await tx.reservation.count({ where: {
      roundTripId: row.roundTripId, id: { not: row.id }, surveyOffer: { isNot: null }
    } })) fail("Ya hay una invitación para este viaje de ida y vuelta.");
    let percent: number;
    let expiresAt: Date;
    if (auto) {
      const campaign = await tx.surveyCampaign.findUnique({ where: { id: campaignId } });
      if (!campaign?.enabled || campaign.updatedAt.toISOString() !== form.get("version"))
        fail("La campaña cambió. Revisá las condiciones vigentes.");
      if (inviteAfter(row, campaign.arrivalWaitMinutes) > +now)
        fail("La llegada está confirmada. Todavía falta la espera configurada para invitar.");
      percent = campaign.percent;
      expiresAt = expiry(now, campaign.validDays);
    } else {
      if (row.arrival && !row.offer) {
        const settings = await tx.surveyCampaign.findUnique({ where: { id: campaignId }, select: { arrivalWaitMinutes: true } });
        if (inviteAfter(row, settings?.arrivalWaitMinutes ?? 30) > +now)
          fail("La llegada está confirmada. Todavía falta la espera configurada para invitar.");
      }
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
  redirect(base + "?" + new URLSearchParams({ vista: "invitaciones", cola: "preparadas", invitacion: offer.id }));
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
