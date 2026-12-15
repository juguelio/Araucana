import { Prisma } from "@prisma/client";
import { feedbackScope, inbox, reminder } from "@/lib/feedback/tickets";
import { prisma } from "@/lib/db/prisma";
import { requireReservationsUser } from "@/lib/auth/service";
import { isSuperAdminRole, type AppRole } from "@/lib/auth/roles";
import { handleApiError, jsonError } from "@/lib/api/responses";
import { avisosDeTerceros, type BookingNotice, type BookingNoticeFeed } from "@/lib/booking/notices";

const select = {
  feedbackEvent: true, id: true, createdAt: true, name: true, email: true, message: true,
  feedbackTicket: { select: { id: true, authorName: true, title: true } },
  reservation: { select: {
    bookingMode: true, code: true, shortCode: true, passengerCount: true, dropoffStop: true,
    passenger: { select: { firstName: true, lastName: true } },
    route: { select: { from: true, to: true } }
  } }
} as const;

function noticeAudience(role: AppRole, userId: string): Prisma.BookingNoticeWhereInput[] {
  const audiencia: Prisma.BookingNoticeWhereInput = { OR: [
    { feedbackTicketId: null },
    { recipientId: userId, feedbackTicket: { is: feedbackScope({ id: userId, role }) } },
    ...(isSuperAdminRole(role) ? [{ recipientId: null }] : [])
  ] };
  return [audiencia, avisosDeTerceros(), { createdAt: { lte: new Date() } }];
}

function list(where: Prisma.BookingNoticeWhereInput) {
  return prisma.bookingNotice.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20, select
  });
}

function present(row: Awaited<ReturnType<typeof list>>[number]): BookingNotice {
  const base = { id: row.id, createdAt: row.createdAt.toISOString() };
  if (row.feedbackTicket) {
    const { id: ticketId, authorName: name, title } = row.feedbackTicket;
    return { ...base, kind: "feedback", ticketId, name, title, event: row.feedbackEvent };
  }
  const r = row.reservation;
  if (!r) return { ...base, kind: "inquiry", name: row.name!, email: row.email!, message: row.message! };
  return {
    ...base, kind: "reservation", name: [r.passenger.firstName, r.passenger.lastName].join(" "),
    bookingMode: r.bookingMode, code: r.code, shortCode: r.shortCode, passengers: r.passengerCount,
    route: r.route ? [r.route.from, r.dropoffStop ?? r.route.to].join(" → ") : ""
  };
}

export async function GET(request: Request) {
  try {
    const { id, role } = await requireReservationsUser(request);
    const audience: Prisma.BookingNoticeWhereInput = { AND: noticeAudience(role, id) };
    const unread = { ...audience, reads: { none: { userId: id } } };
    const [pending, recent, pendingCount, feedbackCount, nextReminder] = await prisma.$transaction([
      list(unread), list({ ...audience, reads: { some: { userId: id } } }), prisma.bookingNotice.count({ where: unread }),
      prisma.feedbackTicket.count({ where: inbox({ id, role }) }),
      prisma.bookingNotice.findFirst({
        where: { recipientId: id, feedbackEvent: reminder, createdAt: { gt: new Date() } },
        orderBy: { createdAt: "asc" }, select: { createdAt: true }
      })
    ], { isolationLevel: "RepeatableRead" });
    const feed: BookingNoticeFeed = { userId: id, pending: pending.map(present), recent: recent.map(present), pendingCount, feedbackCount, nextReminder: nextReminder?.createdAt.toISOString() };
    return Response.json(feed, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const { id: userId, role } = await requireReservationsUser(request);
    const payload = await request.json().catch(() => null);
    if (payload?.all === true) {
      // «Marcar todo como leído»: sólo los pendientes que este usuario ve en la bandeja.
      const pendientes = await prisma.bookingNotice.findMany({
        where: { AND: noticeAudience(role, userId), reads: { none: { userId } } },
        select: { id: true }
      });
      if (pendientes.length > 0) {
        await prisma.bookingNoticeRead.createMany({
          data: pendientes.map(({ id }) => ({ noticeId: id, userId })),
          skipDuplicates: true
        });
      }
      return new Response(null, { status: 204 });
    }
    const noticeId: unknown = payload?.noticeId;
    if (typeof noticeId !== "string" || noticeId.length > 100) {
      return jsonError("INVALID_NOTICE", "Aviso inválido.", 422);
    }
    await prisma.bookingNotice.update({
      where: { id: noticeId, AND: noticeAudience(role, userId) },
      data: { reads: { createMany: { data: [{ userId }], skipDuplicates: true } } },
      select: { id: true }
    });
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return jsonError("NOTICE_NOT_FOUND", "Aviso no encontrado.", 404);
    }
    return handleApiError(error);
  }
}
