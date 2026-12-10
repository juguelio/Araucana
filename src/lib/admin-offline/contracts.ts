import { z } from "zod";
import { EXPENSE_CATEGORIES, EXPENSE_METHODS } from "@/lib/accounting/types";
import { airportPickupPointSchema } from "@/lib/airport/pickup-point-schema";
import { privateTransferSchema } from "@/lib/airport/private-transfer";
import { reservationPriceCents } from "@/lib/booking/admin-price";
import { adminPassengerSchema, passengerIdentitySchema } from "@/lib/booking/validation";
import { legSchema } from "@/lib/special-trips/data";

const key = z.string().min(1).max(100);
const money = reservationPriceCents;
const positiveMoney = money.min(1);
const currency = z.enum(["ARS", "USD"]);
const quantity = z.number().int().min(1).max(250);
const name = z.string().trim().min(1).max(200);
const paragraph = z.string().trim().max(500);
const counters = {
  halfFareCount: z.number().int().min(0).max(250),
  freeFareCount: z.number().int().min(0).max(250)
};
const passenger = {
  passenger: adminPassengerSchema,
  passengerCount: quantity,
  ...counters
};
const fareCountsFit = (value: { passengerCount: number; halfFareCount: number; freeFareCount: number }) =>
  value.halfFareCount + value.freeFareCount < value.passengerCount;

const localDateTime = z.iso.datetime({ local: true, precision: -1 }).refine(value => !value.endsWith("Z"));

const airportLeg = z.object({
  flightId: key, currency, totalCents: money, address: name, pickupPoint: airportPickupPointSchema.optional(),
  pickupPending: z.boolean(), privateTransfer: privateTransferSchema.pick({ stops: true }).optional()
}).refine(value => Boolean(value.pickupPoint || value.pickupPending || value.privateTransfer), "Indicá un punto de retiro o dejalo por verificar.");

export const offlineCommand = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("airport"), ...passenger, sportsLuggageCount: z.number().int().min(0).max(24),
    legs: z.array(airportLeg).min(1).max(2) }).refine(fareCountsFit, "Revisá las cantidades de pasajeros y menores."),
  z.object({
    kind: z.literal("reservation"), ...passenger, scheduleId: key, boardingStop: name.optional(), dropoffStop: name.optional(),
    totalCents: money, currency, additionalPassengers: z.array(passengerIdentitySchema).max(249)
  }).refine(value => fareCountsFit(value) && value.passengerCount === value.additionalPassengers.length + 1,
    "Completá los nombres de todos los pasajeros y revisá las cantidades."),
  z.object({
    kind: z.literal("special"), client: name, contactName: paragraph, contactPhone: z.string().trim().max(32),
    serviceDate: z.iso.date(), endDate: z.iso.date().optional(), passengers: quantity, notes: paragraph,
    totalCents: money, currency, legs: z.array(legSchema).min(1).max(50)
  }),
  z.object({
    kind: z.literal("payment"), reservationId: key.optional(), reservationOperationId: z.uuid().optional(),
    leg: z.number().int().min(0).max(1).default(0), amountCents: positiveMoney,
    currency, expectedCurrency: currency.optional(), expectedTotalCents: positiveMoney.optional(),
    occurredOn: z.iso.date(), method: z.enum(["CASH", "TRANSFER", "CARD", "OTHER"]), reference: paragraph
  }).refine(value => Boolean(value.reservationId) !== Boolean(value.reservationOperationId), "Elegí una reserva."),
  z.object({
    kind: z.literal("special-payment"), tripId: key.optional(), tripOperationId: z.uuid().optional(),
    amountCents: positiveMoney, currency, expectedCurrency: currency.optional(), appliedCents: positiveMoney.optional(),
    occurredOn: z.iso.date(), method: z.enum(EXPENSE_METHODS), paymentKind: z.enum(["DEPOSIT", "PAYMENT"])
  }).refine(value => Boolean(value.tripId) !== Boolean(value.tripOperationId), "Elegí un viaje."),
  z.object({
    kind: z.literal("expense"), category: z.enum(EXPENSE_CATEGORIES), amountCents: positiveMoney,
    occurredOn: z.iso.date(), method: z.enum(EXPENSE_METHODS), vendor: z.string().trim().max(120),
    notes: paragraph, vehicleId: key.optional()
  }),
  z.object({
    kind: z.literal("crew"), target: z.enum(["regular", "regular-unit", "airport", "special", "chapelco"]),
    targetId: key, version: key, vehicleId: key, driverId: key.nullable()
  }),
  z.object({
    kind: z.literal("regular-add-vehicle"), scheduleId: key, version: key, vehicleId: key, driverId: key.nullable()
  }),
  z.object({
    kind: z.literal("airport-add-vehicle"), flightId: key, version: key,
    vehicleId: key, driverId: key.nullable(), privateReservationId: key.optional()
  }),
  z.object({
    kind: z.literal("airport-flight-new"), direction: z.enum(["ARRIVAL", "DEPARTURE"]),
    number: z.string().trim().min(2).max(24), origin: name, scheduledAt: localDateTime, notes: paragraph
  }),
  z.object({
    kind: z.literal("airport-flight-edit"), flightId: key, version: key,
    status: z.enum(["SCHEDULED", "DELAYED", "EN_ROUTE", "CANCELLED", "DIVERTED", "LANDED"]),
    estimatedAt: localDateTime.nullable(), notes: paragraph
  }),
  z.object({
    kind: z.literal("airport-group"), flights: z.array(z.object({ id: key, version: key })).min(1).max(50),
    day: z.iso.date(), direction: z.enum(["ARRIVAL", "DEPARTURE"]), combine: z.boolean(),
    pickupAt: localDateTime.nullable()
  }),
  z.object({
    kind: z.literal("airport-order-passenger"), reservationId: key, version: key,
    assignmentId: key.nullable(), position: z.number().int().min(0).max(9999).nullable()
  }),
  z.object({
    kind: z.literal("airport-pickup"), reservationId: key, version: key,
    address: name, point: airportPickupPointSchema
  })
]);

export const offlineOperation = z.object({
  version: z.literal(1),
  id: z.uuid(),
  actorId: key,
  occurredAt: z.iso.datetime(),
  command: offlineCommand
});

export type OfflineCommand = z.input<typeof offlineCommand>;
export type OfflineOperation = z.input<typeof offlineOperation>;
export type ValidatedOfflineOperation = z.output<typeof offlineOperation>;

export type OfflineResult = {
  records?: Array<{ id: string; shortCode?: string; code?: string; review?: string }>;
  message?: string;
  attachmentTarget?: "ENTRY" | "TRIP_PAYMENT" | "RESERVATION";
  attachmentHash?: string;
};

export function freshOperation(actorId: string, command: OfflineCommand): OfflineOperation {
  return { version: 1, id: crypto.randomUUID(), actorId, occurredAt: new Date().toISOString(), command };
}

export function proofNumber(id: string, leg?: number) {
  const number = `LOC-${id.toUpperCase()}`;
  return leg === undefined ? number : `${number}-${leg + 1}`;
}
