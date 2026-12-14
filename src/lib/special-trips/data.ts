import { z } from "zod";
import { collectionCurrency } from "@/lib/payments/currency";

export const statuses = { PENDING: "Pendiente", CONFIRMED: "Confirmado", COMPLETED: "Realizado", CANCELLED: "Cancelado" };
export const MAX_CANCELLATION_REASON = 1000;
export const billingModes = { FIXED: "Importe acordado", ACCOUNT: "Cuenta corriente", UNKNOWN: "Importe por confirmar", INCLUDED: "Incluido en otro servicio" };
export const argentina = "America/Argentina/Salta";
export const timezones = [argentina, "America/Santiago", "America/Coyhaique", "America/Punta_Arenas"] as const;

export function localInput(value: Date, timeZone = argentina) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
  }).format(value).replace(" ", "T");
}

export function dateOnly(raw: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const result = new Date(raw + "T00:00:00Z");
  return Number.isFinite(+result) && result.toISOString().startsWith(raw) ? result : null;
}

/**
 * La franja del recorrido cargado: la salida del primer tramo y la llegada del último. `null` si no hay
 * tramos, si falta una de las dos horas o si la llegada no es posterior a la salida (el selector de nave
 * vuelve entonces a su franja de siempre, 8 a 18).
 */
export function ventanaDelRecorrido(legs: unknown): { start: number; end: number } | null {
  const tramos = (Array.isArray(legs) ? legs : []).flatMap((leg) => legSchema.safeParse(leg).data ?? []);
  const first = tramos[0], last = tramos.at(-1);
  const departure = first ? localDateTime(first.departure, first.zone) : null;
  const arrival = last ? localDateTime(last.arrival, last.arrivalZone ?? last.zone) : null;
  return departure && arrival && +arrival > +departure ? { start: +departure, end: +arrival } : null;
}

export function localDateTime(raw: string, zone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw) || !dateOnly(raw.slice(0, 10))) return null;
  const reference = +new Date(raw + ":00Z");
  if (!Number.isFinite(reference)) return null;
  // Test both offsets around a DST transition, then round-trip the entered wall time.
  const offsets = new Set([-1, 0, 1].map((day) => {
    const sample = reference + day * 86_400_000;
    return +new Date(localInput(new Date(sample), zone) + ":00Z") - sample;
  }));
  const matches = [...offsets].map((offset) => new Date(reference - offset))
    .filter((candidate) => localInput(candidate, zone) === raw);
  return matches.length === 1 ? matches[0] : null;
}

export function parseMoney(raw: string, max = 2_147_483_647) {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(raw)) return null;
  const [whole, decimal = ""] = raw.split(/[.,]/);
  const cents = Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= max ? cents : null;
}

const line = z.string().trim().max(500);
const tripCoordinates = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);
export type TripCoordinates = z.infer<typeof tripCoordinates>;
export const MAX_TRIP_POINTS = 50;
/** Puntos intermedios que acepta un pedido desde la web. */
export const MAX_PUBLIC_TRIP_POINTS = 8;
/** Tramos que acepta un pedido desde la web: la ida, la vuelta y algunas escalas. */
export const MAX_TRAMOS_WEB = 6;
export const tripPointSchema = z.object({
  name: line.min(1),
  point: tripCoordinates.nullish(),
  date: z.string().refine((value) => value === "" || dateOnly(value) !== null),
  amount: z.string().trim().refine((value) => value === "" || parseMoney(value) !== null)
});
// El tramo es un JSON libre en la base y el cliente ya cargó datos que la app no conoce
// (`mapPoints`, las coordenadas del mapa). Sin `.passthrough()` zod las descarta al parsear y el
// próximo guardado desde el panel las borra sin aviso (#459).
export const itineraryFields = {
  legKind: z.enum(["transfer", "outing", "return"]).optional(),
  originMode: z.enum(["auto", "manual"]).optional(),
  // Solo cuando el día está confirmado y la hora sigue pendiente.
  departureDate: z.iso.date().optional()
};
const legBase = z.object({
  ...itineraryFields,
  origin: line, destination: line, country: z.enum(["AR", "CL", "AR_CL"]), stops: line,
  originPoint: tripCoordinates.nullish(), destinationPoint: tripCoordinates.nullish(),
  points: z.array(tripPointSchema).optional(),
  zone: z.enum(timezones), arrivalZone: z.enum(timezones).optional(), departure: line, arrival: line, included: z.boolean(), description: z.string().max(4000)
});
export const legSchema = legBase.passthrough();
export const assignmentSchema = z.object({ vehicleId: line.min(1), driverId: line, coDriverId: line.optional(), start: line, end: line });
export const paymentKinds = { DEPOSIT: "Seña", PAYMENT: "Pago" } as const;
export const paymentSchema = z.object({
  date: line, amount: line, note: line, method: z.string().trim().max(60).optional(),
  kind: z.enum(["DEPOSIT", "PAYMENT"]).optional(),
  id: z.string().uuid().optional(),
  currency: collectionCurrency.optional(),
  appliedAmount: line.optional()
});
export const MAX_TRIP_PAYMENTS = 100;
export type Leg = z.infer<typeof legBase>;
export type TripPoint = z.infer<typeof tripPointSchema>;

export function pointsForLeg(leg: Pick<Leg, "points" | "stops">): TripPoint[] {
  return leg.points ?? leg.stops.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    .map((name) => ({ name, date: "", amount: "" }));
}
export type AssignmentInput = z.infer<typeof assignmentSchema>;
export type PaymentInput = z.infer<typeof paymentSchema>;

export function tripPaymentAppliedCents(payment: PaymentInput) {
  return parseMoney(payment.appliedAmount ?? payment.amount);
}

export function cobrosRecibidos(currency: string, payments: readonly PaymentInput[]) {
  const totals = new Map<string, number>();
  for (const payment of payments) {
    const amount = parseMoney(payment.amount);
    if (!amount) continue;
    const moneda = payment.currency ?? currency;
    totals.set(moneda, (totals.get(moneda) ?? 0) + amount);
  }
  return totals;
}

export function tripPaymentTotals(totalCents: number | null, payments: readonly PaymentInput[]) {
  const paid = payments.reduce((sum, payment) => sum + (tripPaymentAppliedCents(payment) ?? 0), 0);
  return { paid, balance: totalCents === null ? null : totalCents - paid };
}

/**
 * El importe tal como lo escribe el operador («100.000», «100.000,50», «100000»). `parseMoney` sólo
 * acepta un separador decimal, así que un importe con puntos de miles se rechazaba con «Ingresá una
 * fecha y un importe válidos» aunque el número estuviera bien (7-dic). Se normaliza antes de parsear:
 * los puntos son miles y la coma es decimal, que es como se escribe la plata acá.
 */
export function normalizarImporteDeCobro(raw: string): string {
  const limpio = raw.trim();
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(limpio)) return limpio.replace(/\./g, "");
  return limpio;
}

/**
 * ¿Este viaje admite cobros? (7-dic) La única razón para no admitirlos es que el viaje no sea cobrable
 * —cancelado o incluido en otro servicio— o que ya tenga el máximo de cobros. El precio acordado y el
 * saldo **no** habilitan ni bloquean: un viaje «por confirmar» se cobra igual, porque el cobro llega
 * antes de que se acuerde el precio.
 */
export function sePuedeCobrar(viaje: {
  status: string;
  billingMode: string;
  payments: unknown;
}): boolean {
  if (viaje.status === "CANCELLED" || viaje.billingMode === "INCLUDED") return false;
  const guardados = z.array(paymentSchema).safeParse(viaje.payments);
  return (guardados.success ? guardados.data.length : 0) < MAX_TRIP_PAYMENTS;
}

/**
 * Cuánto se puede cobrar como máximo. Sólo hay tope cuando hay un precio acordado mayor a cero: sin
 * precio no hay contra qué comparar, y bloquearlo dejaba viajes sin poder cargar el cobro que ya
 * estaba en la mano. `excluyendoId` permite editar un cobro sin que se compare consigo mismo.
 */
export function topeDeCobro(
  totalCents: number | null,
  payments: readonly PaymentInput[],
  excluyendoId?: string
): number | null {
  if (totalCents === null || totalCents <= 0) return null;
  const otros = excluyendoId ? payments.filter((payment) => payment.id !== excluyendoId) : payments;
  return totalCents - otros.reduce((sum, payment) => sum + (tripPaymentAppliedCents(payment) ?? 0), 0);
}

/**
 * Saca un cobro cargado por error (importe, fecha o forma de pago equivocados). Trabaja por `id` del
 * cobro, no por posición: el JSON se ordena al insertar y una pestaña vieja no tiene por qué tener el
 * mismo orden. Si el id no está, devuelve la misma lista para que el llamador lo detecte por largo.
 */
export function sinElPago(payments: readonly PaymentInput[], paymentId: string): PaymentInput[] {
  return payments.filter((payment) => payment.id !== paymentId);
}

export function tripContactLabel(trip: { contact: string | null; contactName: string | null; contactPhone: string | null }) {
  return [trip.contactName, trip.contactPhone].filter(Boolean).join(" · ") || trip.contact;
}
export const emptyLeg: Leg = {
  origin: "", destination: "", country: "AR", stops: "", zone: argentina,
  departure: "", arrival: "", included: false, description: ""
};

/** «HH:MM» de la hora de inicio del recorrido → minutos desde medianoche. Vacío es válido. */
export function minutosDeHora(valor: string): number | null {
  const limpio = valor.trim();
  if (!limpio) return null;
  const partes = /^(\d{1,2}):(\d{2})$/.exec(limpio);
  if (!partes) return null;
  const horas = Number(partes[1]);
  const minutos = Number(partes[2]);
  if (horas > 23 || minutos > 59) return null;
  return horas * 60 + minutos;
}

/** Minutos desde medianoche → «HH:MM», para el input y la orden de servicio. */
export function horaDeMinutos(minutos: number | null | undefined): string {
  if (minutos == null || !Number.isInteger(minutos) || minutos < 0 || minutos > 1439) return "";
  return `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;
}
