"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { currentTraveler } from "@/lib/traveler/session";
import { isPrivateReservationCode } from "@/lib/booking/codes";
import { validInvitation, surveyHistoryPath } from "@/lib/traveler/survey-link";
import { reviewFields, reviewSchema } from "@/lib/traveler/reviews";
import { canRate, customerTrips, passengerIds } from "@/lib/traveler/trips";

export async function ofertas(form: FormData) {
  const user = await currentTraveler();
  if (!user?.hostedEmail) redirect("/mis-viajes");
  const activar = form.get("ofertas") === "si";
  await prisma.travelerAccount.updateMany({
    where: { googleSub: user.googleSub, email: user.email },
    data: { offersEmail: activar ? user.email : null, offersSince: activar ? new Date() : null }
  });
  revalidatePath("/mis-viajes");
}

export async function calificar(form: FormData) {
  const user = await currentTraveler();
  if (!user) redirect("/mis-viajes");
  const kind = form.get("tipo");
  const id = String(form.get("viaje") ?? "");
  const review = reviewSchema.safeParse(Object.fromEntries(form));
  if ((kind !== "excursion" && kind !== "traslado") || !id || !review.success)
    redirect("/mis-viajes?vista=historial&error=calificacion");
  await prisma.$transaction(
    async (tx) => {
      const [trip] = await customerTrips(user, { kind, id }, tx);
      if (!trip || !canRate(trip, argentinaDateKey())) return;
      const booking = kind === "excursion" ? { excursionBookingId: id } : { reservationId: id };
      const previous = trip.review;
      if (!previous || previous.comment !== review.data.comment || reviewFields.some(({ key }) => previous[key] !== review.data[key])) {
        await tx.tripReview.upsert({ where: booking, create: { ...booking, ...review.data },
          update: { ...review.data, handledAt: null, handledBy: null } });
      }
      if (trip.offer && !trip.offer.coupon) {
        await tx.surveyOffer.updateMany({
          where: { ...booking, recipientEmail: user.email, coupon: null, expiresAt: { gt: new Date() } },
          data: { coupon: "EX-" + randomBytes(8).toString("hex").toUpperCase() }
        });
      }
    },
    { isolationLevel: "Serializable" }
  );
  revalidatePath("/mis-viajes");
  revalidatePath("/admin/reservas/calificaciones");
}

export async function vincular(form: FormData) {
  const user = await currentTraveler();
  if (!user) redirect("/mis-viajes");
  const invite = validInvitation(form.get("invitacion"));
  const returnTo = invite ? surveyHistoryPath(invite) : "/mis-viajes";
  const input = String(form.get("reserva") ?? "").trim();
  const code = input.split(/[?#]/)[0].replace(/\/$/, "").split("/").pop()?.toUpperCase() ?? "";
  const ids = await passengerIds(user.email);
  const row =
    isPrivateReservationCode(code) &&
    (await prisma.reservation.findFirst({
      where: { code, passengerId: { in: ids } },
      select: { id: true }
    }));
  if (!row) redirect(returnTo + (invite ? "&" : "?") + "error=reserva");
  await prisma.travelerClaim.upsert({
    where: { googleSub_reservationId: { googleSub: user.googleSub, reservationId: row.id } },
    create: { googleSub: user.googleSub, reservationId: row.id },
    update: {}
  });
  revalidatePath("/mis-viajes");
  redirect(returnTo);
}
