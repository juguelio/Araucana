import { airportLocalDay } from "@/lib/airport/data-quality";
import { privateItinerarySchema, privateLegs } from "@/lib/airport/private-itinerary";
import { activeAirport, type PublicLink } from "./group";
import { diaCalendario, tramoDeVoucher, importeDelVoucher, type VoucherRow } from "@/lib/booking/voucher";
import {
  argentina, localDateTime, cobrosRecibidos, dateOnly, horaDeMinutos, legSchema, paymentSchema, pointsForLeg,
  statuses, tripContactLabel, tripPaymentTotals, type Leg, type PaymentInput
} from "./data";
import { leerNotasDelPedido } from "./pedido-web";
import { ultimoDia } from "./rango";

const zonas: Record<Leg["zone"], string> = {
  [argentina]: "Argentina", "America/Santiago": "Santiago", "America/Coyhaique": "Coyhaique",
  "America/Punta_Arenas": "Punta Arenas"
};
const emision = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: argentina });

type VoucherTrip = Parameters<typeof tripContactLabel>[0] & {
  serviceDate: Date;
  endDate: Date | null;
  startMinutes: number | null;
  client: string;
  passengers: number | null;
  status: string;
  notes: string | null;
  legs: unknown;
  destinationSearch: string;
  billingMode: string;
  currency: string;
  totalCents: number | null;
  payments: unknown;
};

function detalleDePago(payments: PaymentInput[]) {
  // Los cobros de la planilla pueden venir sin fecha o forma de pago.
  if (payments.length !== 1) return undefined;
  const [payment] = payments;
  const date = dateOnly(payment.date);
  return [payment.method, date && diaCalendario(date)].filter(Boolean).join(" · ") || undefined;
}

type RouteTrip = Pick<VoucherTrip, "serviceDate" | "endDate" | "startMinutes" | "legs" | "destinationSearch" | "passengers">;

function routeRows(trip: RouteTrip) {
  const firstDay = diaCalendario(trip.serviceDate);
  const lastDay = diaCalendario(ultimoDia(trip));
  const sameDay = firstDay === lastDay;
  const horaInicio = horaDeMinutos(trip.startMinutes);
  const legs = Array.isArray(trip.legs) ? trip.legs.flatMap(leg => legSchema.safeParse(leg).data ?? []) : [];
  const rows: VoucherRow[] = legs.map((leg, index) => {
    const [departureDate, departureTime] = (leg.departure || leg.departureDate || "").split("T");
    const [arrivalDate, arrivalTime] = leg.arrival.split("T");
    const fechaSalida = dateOnly(departureDate) ? diaCalendario(departureDate) : "";
    const fecha = fechaSalida || (index === 0 || sameDay ? firstDay : "—");
    const fechaLlegada = arrivalTime && dateOnly(arrivalDate) ? diaCalendario(arrivalDate) : "";
    const arrivalZone = leg.arrivalZone ?? leg.zone;
    const showZone = leg.country !== "AR" || leg.zone !== argentina || arrivalZone !== argentina;
    const departure = departureTime || leg.departure || (leg.departureDate ? "a definir" : "") || (index === 0 ? horaInicio : "");
    const arrival = arrivalTime || leg.arrival;
    const times = [
      departure && `Salida ${departure}${showZone ? ` (${zonas[leg.departure ? leg.zone : argentina]})` : ""}`,
      arrival && `${leg.legKind === "outing" ? "Regreso" : "Llegada"} ${fechaLlegada && fechaLlegada !== fecha ? `${fechaLlegada} · ` : ""}${arrival}${showZone ? ` (${zonas[arrivalZone]})` : ""}`
    ];
    const stops = pointsForLeg(leg).map(point => `${point.name}${point.date ? ` · ${diaCalendario(point.date)}` : ""}`);
    return {
      fecha,
      horario: times.filter(Boolean).join("\n") || "—",
      inicio: leg.origin || "—",
      fin: leg.legKind === "outing" ? leg.origin : leg.destination || "—",
      observaciones: [leg.legKind === "outing" && `Paseo a ${leg.destination} con regreso`, leg.description, stops.length ? `Paradas · ${stops.join(" · ")}` : ""].filter(Boolean).join("\n")
    };
  });
  if (!rows.length) rows.push({
    fecha: firstDay, horario: horaInicio || "—", inicio: "—", fin: "—", observaciones: trip.destinationSearch
  });

  return rows.map((row, i) => {
    const leg = legs[i];
    const when = leg?.departure && localDateTime(leg.departure, leg.zone);
    const fallback = (leg?.departureDate || trip.serviceDate.toISOString().slice(0, 10)) + "T" + (!i && horaInicio || "00:00");
    return { row, at: +(when || localDateTime(fallback, argentina) || trip.serviceDate), passengers: trip.passengers };
  });
}

export function buildSpecialTripVoucher(trip: VoucherTrip, now = new Date(), links: PublicLink[] = []) {
  const entries = routeRows(trip);
  const days = [trip.serviceDate, ultimoDia(trip)];
  for (const { child, airport } of links) {
    if (child && child.status !== "CANCELLED") {
      const childRows = routeRows(child);
      if (child.status === "PENDING") {
        for (const { row } of childRows) row.observaciones = ["Pendiente de confirmación", row.observaciones].filter(Boolean).join(" · ");
      }
      entries.push(...childRows);
      days.push(child.serviceDate, ultimoDia(child));
    }
    if (!airport || !activeAirport(airport)) continue;
    const passengers = airport.reservation.passengerCount;
    const { privateItinerary, ...transfer } = airport;
    const { row, instante, recorrida } = tramoDeVoucher({
      ...transfer, flightNumber: airport.flight?.number || airport.flightNumber
    }, true);
    const direction = airport.direction === "ARRIVAL" ? "IN" : "OUT";
    row.observaciones = direction + " · " + row.observaciones;
    if (airport.reservation.status !== "CONFIRMED") row.observaciones += " · Pago pendiente";
    days.push(instante ? dateOnly(airportLocalDay(instante))! : airport.serviceDate);
    if (recorrida) days.push(dateOnly(airportLocalDay(recorrida))!);
    entries.push({ row, passengers, at: +(recorrida ?? instante ?? airport.serviceDate) });
    const itinerary = privateItinerarySchema.safeParse(privateItinerary).data;
    if (itinerary?.length) {
      const legs = privateLegs(itinerary);
      for (const leg of legs) days.push(dateOnly(leg.departureDate || leg.departure.slice(0, 10))!);
      entries.push(...routeRows({ legs, passengers, serviceDate: airport.serviceDate, endDate: null, startMinutes: null, destinationSearch: "" }));
    }
  }
  const grouped = links.some(({ airport, child }) => airport ? activeAirport(airport) : child && child.status !== "CANCELLED");
  days.sort((a,b) => +a - +b);
  const firstDay = diaCalendario(days[0]);
  const lastDay = diaCalendario(days.at(-1)!);
  const sameDay = firstDay === lastDay;
  const horaInicio = !grouped && horaDeMinutos(trip.startMinutes);
  if (grouped) entries.sort((a,b) => a.at - b.at);
  const rows = entries.map(({row, passengers}) => grouped ? {
    ...row, observaciones: [passengers ? passengers + " pax" : "Pasajeros a confirmar", row.observaciones].filter(Boolean).join(" · ")
  } : row);
  const payments = Array.isArray(trip.payments) ? trip.payments.flatMap(payment => paymentSchema.safeParse(payment).data ?? []) : [];
  const deposits: PaymentInput[] = [];
  const otherPayments: PaymentInput[] = [];
  for (const payment of payments) {
    // Las señas del importador anterior no traen un tipo separado.
    if (payment.kind === "DEPOSIT" || (!payment.kind && payment.note === "Seña de planilla")) deposits.push(payment);
    else otherPayments.push(payment);
  }
  const { paid, balance } = tripPaymentTotals(trip.totalCents, payments);
  const money = (cents: number) => importeDelVoucher(cents, trip.currency);
  const received = (items: PaymentInput[]) => Array.from(cobrosRecibidos(trip.currency, items),
    ([currency, cents]) => importeDelVoucher(cents, currency)).join(" · ") || money(0);
  const values = trip.billingMode === "INCLUDED" ? "Incluido en otro servicio" : [
    { label: "Valor total", value: trip.totalCents === null
      ? (trip.billingMode === "ACCOUNT" ? "Cuenta corriente" : "Por confirmar")
      : money(trip.totalCents) },
    { label: "Seña", value: received(deposits), note: detalleDePago(deposits) },
    { label: "Pagos a cuenta", value: received(otherPayments), note: detalleDePago(otherPayments) },
    ...(payments.some(payment => payment.appliedAmount) ? [{ label: "Aplicado al saldo", value: money(paid) }] : []),
    { label: balance !== null && balance < 0 ? "Saldo a favor" : "Saldo pendiente",
      value: balance === null ? "Por determinar" : money(Math.abs(balance)), highlight: true }
  ];
  const pedido = leerNotasDelPedido(trip.notes);
  const observations = pedido ? [pedido.observaciones, pedido.resto].filter(Boolean).join("\n") : trip.notes;
  return {
    details: [
      { label: "Cliente o grupo", value: trip.client },
      { label: "Referente del grupo", value: tripContactLabel(trip) || "—" },
      { label: "Pasajeros", value: trip.passengers?.toString() ?? "Por confirmar" },
      { label: "Fecha del viaje", value: sameDay ? firstDay : `${firstDay} al ${lastDay}` },
      ...(horaInicio ? [{ label: "Inicio del recorrido", value: `${horaInicio} (hora argentina)` }] : []),
      { label: "Emitido", value: emision.format(now) },
      { label: "Estado", value: statuses[trip.status as keyof typeof statuses] ?? trip.status }
    ],
    rows,
    ...(grouped && { valuesLabel: "Valores del viaje principal" }),
    values,
    observations: observations?.trim() || undefined
  };
}
