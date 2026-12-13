import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { authorizedArrivals, campaignId, expiry } from "./survey-invitations";

/** Leen la misma tanda el panel y el cron. Cada reserva admite una sola invitación. */
export async function prepareApprovedArrivals(now = new Date(), preview = false) {
  const run = () => prisma.$transaction(async tx => {
    const campaign = await tx.surveyCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign?.enabled) return { ready: 0, prepared: 0 };
    const rows = await authorizedArrivals(now, campaign.updatedAt, campaign.arrivalWaitMinutes, tx);
    const offers: Prisma.SurveyOfferCreateManyInput[] = [];
    for (const row of rows) {
      if (!row.arrival?.surveyApprovedById || !row.phone || !row.email) continue;
      offers.push({ reservationId: row.id, recipientEmail: row.email, authorizedPhone: row.phone,
        createdById: row.arrival.surveyApprovedById, percent: campaign.percent, expiresAt: expiry(now, campaign.validDays) });
    }
    const prepared = offers.length && !preview ? (await tx.surveyOffer.createMany({ data: offers, skipDuplicates: true })).count : 0;
    return { ready: offers.length, prepared };
  }, { isolationLevel: "Serializable" });
  try { return await run(); }
  catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return run();
    throw error;
  }
}
