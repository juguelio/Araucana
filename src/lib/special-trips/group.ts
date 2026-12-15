import type { Prisma } from "@prisma/client";
import { formatShortCode } from "@/lib/booking/codes";
import { flightLocalTime } from "@/lib/airport/private-itinerary";
import { horaDeMinutos, statuses } from "./data";

export const specialFields = {
  id: true, client: true, status: true, serviceDate: true, endDate: true,
  startMinutes: true, passengers: true, destinationSearch: true
} as const;

const reservationFields = { status: true, passengerCount: true, bookingMode: true } as const;
const transferFields = {
  isPrivate: true, flightNumber: true, serviceDate: true,
  direction: true, pickupAddress: true,
  flight: { select: { number: true, scheduledAt: true, estimatedAt: true, source: true,
    status: true, pickupStartInitialAt: true, pickupStartOverrideAt: true } },
} as const;

export const airportFields = {
  ...transferFields, id: true, referenceName: true,
  reservation: { select: { ...reservationFields, shortCode: true, code: true } }
} as const;

// El voucher compartido no necesita las claves de acceso ni el contacto de las reservas vinculadas.
export const publicGroupFields = {
  airport: { select: { ...transferFields, privateItinerary: true, reservation: { select: reservationFields } } },
  child: { select: { ...specialFields, client: false, id: false, legs: true } }
} as const;

export const groupFields = {
  airport: { select: airportFields }, child: { select: specialFields }
} as const;

export type PublicLink = Prisma.TripVoucherLinkGetPayload<{ select: typeof publicGroupFields }>;
export type GroupLink = Prisma.TripVoucherLinkGetPayload<{ select: typeof groupFields }>;
type Airport = NonNullable<GroupLink["airport"]>;
type Special = NonNullable<GroupLink["child"]>;
export type GroupItem = {
  key: string; reference?: string | null; kind: "IN" | "OUT" | "Especial"; day: string; time: string;
  label: string; route: string; passengers: number | null; href: string; active: boolean; status: string;
};

export const eligibleAirport = {
  isPrivate: true, reservation: { bookingMode: "AIRPORT", status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } },
  NOT: { flight: { is: { status: { in: ["CANCELLED", "DIVERTED"] } } } }
} satisfies Prisma.AirportReservationDetailsWhereInput;

export function activeAirport(a: Omit<NonNullable<PublicLink["airport"]>, "privateItinerary">) {
  return a.isPrivate && a.reservation.bookingMode === "AIRPORT" &&
    eligibleAirport.reservation.status.in.includes(a.reservation.status) &&
    !eligibleAirport.NOT.flight.is.status.in.includes(a.flight?.status ?? "");
}

export function airportItem(a: Airport): GroupItem {
  const r = a.reservation;
  const incoming = a.direction === "ARRIVAL";
  const when = a.flight ? flightLocalTime(a.flight) : a.serviceDate.toISOString().slice(0, 10);
  const place = a.pickupAddress || "Destino a confirmar";
  return {
    key: "a:" + a.id, reference: a.referenceName, kind: incoming ? "IN" : "OUT", day: when.slice(0, 10), time: when.slice(11),
    label: [a.flight?.number || a.flightNumber, a.referenceName, formatShortCode(r.shortCode)].filter(Boolean).join(" · "),
    route: incoming ? "CPC → " + place : place + " → CPC", passengers: r.passengerCount,
    href: "/admin/reservas/" + r.code, active: activeAirport(a),
    status: r.status === "CONFIRMED" ? "Confirmado" : "Pago pendiente"
  };
}

export function specialItem(t: Special): GroupItem {
  return {
    key: "t:" + t.id, kind: "Especial", day: t.serviceDate.toISOString().slice(0, 10),
    time: horaDeMinutos(t.startMinutes) || "", label: t.client, route: t.destinationSearch,
    passengers: t.passengers, href: "/admin/viajes-especiales/" + t.id,
    active: t.status !== "CANCELLED", status: statuses[t.status as keyof typeof statuses] ?? t.status
  };
}

export function groupItems(links: GroupLink[]) {
  return links.flatMap(({ airport, child }) => airport ? [airportItem(airport)] : child ? [specialItem(child)] : [])
    .sort((a,b) => (a.day + a.time).localeCompare(b.day + b.time));
}
