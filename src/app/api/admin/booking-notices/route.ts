import { prisma } from "@/lib/db/prisma";
import { requireReservationsUser } from "@/lib/auth/service";
import { handleApiError, jsonError } from "@/lib/api/responses";
import type { BookingNotice, BookingNoticeFeed } from "@/lib/booking/notices";

const select = {
  id: true, createdAt: true, name: true, email: true, message: true,
  reservation: { select: {
    bookingMode: true, code: true, shortCode: true, passengerCount: true, dropoffStop: true,
    passenger: { select: { firstName: true, lastName: true } },
    route: { select: { from: true, to: true } }
  } }
} as const;

function list(userId: string, read: boolean) {
  return prisma.bookingNotice.findMany({
    where: { reads: read ? { some: { userId } } : { none: { userId } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20, select
  });
}

function present(row: Awaited<ReturnType<typeof list>>[number]): BookingNotice {
  const base = { id: row.id, createdAt: row.createdAt.toISOString() };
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
    const { id } = await requireReservationsUser(request);
    const [pending, recent, pendingCount] = await prisma.$transaction([
      list(id, false), list(id, true), prisma.bookingNotice.count({ where: { reads: { none: { userId: id } } } })
    ], { isolationLevel: "RepeatableRead" });
    const feed: BookingNoticeFeed = { userId: id, pending: pending.map(present), recent: recent.map(present), pendingCount };
    return Response.json(feed, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const { id: userId } = await requireReservationsUser(request);
    const payload = await request.json().catch(() => null);
    if (typeof payload?.noticeId !== "string" || payload.noticeId.length > 100) {
      return jsonError("INVALID_NOTICE", "Aviso inválido.", 422);
    }
    await prisma.bookingNoticeRead.createMany({ data: [{ userId, noticeId: payload.noticeId }], skipDuplicates: true });
    return new Response(null, { status: 204 });
  } catch (error) {
    return handleApiError(error);
  }
}
