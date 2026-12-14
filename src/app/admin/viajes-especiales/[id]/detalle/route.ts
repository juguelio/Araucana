import { legRoute, pendingDeparture } from "@/lib/special-trips/itinerary";
import { z } from "zod";
import { plata } from "@/app/admin/clientes/corporativos/formato";
import { claveDeCobro, comprobantesDe } from "@/lib/accounting/attachments";
import { calendarEventResponse, fullDate, type CalendarEvent, type EventFact } from "@/lib/admin/calendar-event";
import { isAccountingRole, isOfficeRole, type AppRole } from "@/lib/auth/roles";
import { getClient } from "@/lib/clients/referral-clients";
import { prisma } from "@/lib/db/prisma";
import { listDepartureSheetsForSpecialTrip } from "@/lib/departure-sheets/repository";
import { departureSheetLabel } from "@/lib/departure-sheets/types";
import { tituloDeNave } from "@/lib/fleet/titulo-de-nave";
import {
  billingModes, cobrosRecibidos, horaDeMinutos, localInput, parseMoney, paymentKinds, paymentSchema,
  pointsForLeg, statuses, tripPaymentTotals
} from "@/lib/special-trips/data";
import { leerNotasDelPedido, paradasDelViaje } from "@/lib/special-trips/pedido-web";
import { cantidadDias, claveDe, esDeVariosDias, maxDiasViaje, ultimoDia } from "@/lib/special-trips/rango";
import { itineraryByDate, planForDay, readLegs } from "@/lib/special-trips/daily-plan";
import { asignacionesDelDia } from "@/lib/special-trips/dia";
import { sumarDias } from "@/lib/school-runs/week";
import { getTripRecord, horaTramo, shortDateTime } from "../trip-record";

const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");
const simpleDate = (date: string) => date.split("-").reverse().join("/");
const changeLabels = { PENDING: "Pendiente", SUPERSEDED: "Sustituido", APPLIED: "Aplicado", REJECTED: "Rechazado" };

async function tripEvent(id: string, role: AppRole, requestedDate: string | null): Promise<CalendarEvent | null> {
  const trip = await getTripRecord(id);
  if (!trip) return null;
  const payments = z.array(paymentSchema).safeParse(trip.payments).data ?? [];
  const [client, sheets, receipts] = await Promise.all([
    getClient(prisma, trip.client),
    listDepartureSheetsForSpecialTrip(id),
    isAccountingRole(role) ? comprobantesDe("TRIP_PAYMENT", payments.flatMap(p => p.id ? [claveDeCobro(id, p.id)] : [])) : null
  ]);

  const currency = new Intl.NumberFormat("es-AR", { style: "currency", currency: trip.currency });
  const money = (cents: number) => currency.format(cents / 100);
  const legs = readLegs(trip.legs);
  const start = claveDe(trip.serviceDate);
  const canAssign = trip.status === "CONFIRMED" || trip.status === "PENDING";
  const route = esDeVariosDias(trip) ? itineraryByDate(trip, legs) : undefined;
  let dailyPlan: CalendarEvent["dailyPlan"];
  if (route) {
    const days = Array.from({ length: Math.min(maxDiasViaje, cantidadDias(trip)) }, (_, i) => {
      const date = sumarDias(start, i);
      return { date, ...planForDay(route.get(date), asignacionesDelDia(trip.assignments, date)) };
    });
    dailyPlan = {
      days, selected: days.find(day => day.date === requestedDate)?.date ?? start,
      assignTripId: canAssign ? id : undefined
    };
  }
  const itinerary = legs.map((leg, index) => ({
    title: legRoute(leg) || "Tramo " + (index + 1),
    schedule: join(leg.departure ? "Sale " + horaTramo(leg.departure) : pendingDeparture(leg), leg.arrival && (leg.legKind === "outing" ? "Regresa " : "Llega ") + horaTramo(leg.arrival),
      leg.country === "AR_CL" ? "Argentina y Chile" : leg.country === "CL" && "Chile", leg.included && "Incluido"),
    stops: pointsForLeg(leg).map(point => {
      const amount = parseMoney(point.amount);
      return join(point.name, point.date && simpleDate(point.date), amount !== null && money(amount));
    }),
    description: leg.description
  }));
  if (!itinerary.length && trip.destinationSearch.trim()) {
    itinerary.push({ title: trip.destinationSearch.replaceAll("\n", " · "), schedule: "", stops: [], description: "" });
  }

  const sections: CalendarEvent["sections"] = [];
  function section(title: string, rows: EventFact[], collapsible = true) {
    const filled = rows.filter(row => row.value);
    if (filled.length) sections.push({ title, rows: filled, collapsible });
  }
  const { balance } = tripPaymentTotals(trip.totalCents, payments);
  const recibido = [...cobrosRecibidos(trip.currency, payments)].map(([moneda, importe]) => plata(importe, moneda)).join(" · ");
  section("Facturación", [
    { label: "Modalidad", value: billingModes[trip.billingMode as keyof typeof billingModes] ?? trip.billingMode },
    { label: "Total", value: trip.totalCents === null ? (trip.billingMode === "INCLUDED" ? "Incluido" : "Por confirmar") : money(trip.totalCents) },
    { label: "Cobrado", value: recibido || money(0) },
    { label: balance !== null && balance < 0 ? "Saldo a favor" : "Saldo pendiente", value: balance === null ? "Por determinar" : money(Math.abs(balance)) },
    { label: "Nota de pago", value: trip.paymentStatus ?? "" },
    { label: "Proveedor", value: trip.supplier ?? "" },
    { label: "Factura", value: join(trip.invoice, trip.invoiceDate && simpleDate(claveDe(trip.invoiceDate))) }
  ], false);
  section(receipts ? "Cobros y comprobantes" : "Cobros", payments.flatMap(p => {
    const amount = parseMoney(p.amount);
    const files = p.id ? receipts?.get(claveDeCobro(id, p.id)) : null;
    return [
      { label: join(paymentKinds[p.kind ?? "PAYMENT"], simpleDate(p.date)), value: join(amount === null ? p.amount : plata(amount, p.currency ?? trip.currency), p.method, p.note) },
      ...(files ?? []).map(file => ({ label: "Comprobante", value: file.fileName, href: "/admin/contabilidad/comprobante/" + file.id }))
    ];
  }));
  section("Planillas de salida", sheets.map(sheet => ({
    label: departureSheetLabel(sheet.kind), href: "/admin/planillas/" + sheet.id,
    value: join(sheet._count.passengers + (sheet._count.passengers === 1 ? " pasajero" : " pasajeros"), sheet.isOpen ? "Abierta" : "Cerrada")
  })));
  if (client) section("Datos del cliente", [
    { label: "Razón social", value: client.legalName || client.name },
    { label: "CUIT", value: client.cuit ?? "" }, { label: "Condición fiscal", value: client.taxCondition ?? "" },
    { label: "Domicilio fiscal", value: client.fiscalAddress ?? "" },
    { label: "Contacto", value: join(client.contactName, client.phone) }, { label: "Email", value: client.email ?? "" }
  ]);
  const pedido = leerNotasDelPedido(trip.notes);
  if (pedido) section("Pedido desde la web", [
    { label: "Pedido", value: join(pedido.codigo, pedido.recibido) }, { label: "Email", value: pedido.email },
    ...paradasDelViaje(legs).flatMap(p => p.punto ? [{
      label: p.nombre, value: "Ver en el mapa", href: "https://www.openstreetmap.org/?mlat=" + p.punto[0] + "&mlon=" + p.punto[1]
    }] : [])
  ]);
  const alerts: CalendarEvent["alerts"] = [];
  if (trip.status === "CANCELLED") alerts.push({ label: "Motivo de cancelación", text: trip.cancellationReason || "Sin motivo registrado" });
  const agency = trip.agencyLink;
  if (agency) {
    const pending = agency.changes.find(change => change.status === "PENDING");
    if (pending) alerts.push({ label: "Pedido de la agencia pendiente", text: pending.passengers + " pasajeros" });
    section("Pasajeros de la agencia", [
      { label: agency.integration.agencyName, value: "Referencia " + agency.reference },
      ...agency.changes.map(change => ({
        label: join(changeLabels[change.status], shortDateTime.format(change.resolvedAt ?? change.createdAt)),
        value: join(change.passengers + " pasajeros", change.resolvedBy)
      }))
    ]);
  }
  section("Planilla de origen", trip.sources.map(source => ({
    label: source.sheet + " · Fila " + source.row,
    value: join(Array.isArray(source.issues) && source.issues.join(" · "), Array.isArray(source.original) && source.original.join(" · ")) || "Sin observaciones"
  })));

  const first = trip.assignments[0] && localInput(trip.assignments[0].startsAt);
  return {
    title: trip.client, category: "Viaje especial", editLabel: "Editar viaje",
    status: statuses[trip.status as keyof typeof statuses] ?? trip.status, statusKey: trip.status,
    date: fullDate.formatRange(trip.serviceDate, ultimoDia(trip)),
    time: horaDeMinutos(trip.startMinutes) || route?.get(start)?.departure || (first?.startsWith(start) && first.slice(11)) || "Sin horario",
    passengers: trip.passengers, contact: trip.contactName || (!trip.contactPhone ? trip.contact : null), phone: trip.contactPhone,
    notes: pedido ? [pedido.observaciones, pedido.resto].filter(Boolean).join("\n") : trip.notes,
    itinerary, dailyPlan, alerts, sections,
    assignment: canAssign && (!trip.assignments.length || trip.assignments.some(a => !a.driverId)) ? {
        kind: "ESPECIAL", id, trigger: trip.assignments.length ? "Sin chofer asignado" : "Sin nave asignada"
      } : undefined,
    crew: trip.assignments.map(a => ({
      vehicle: tituloDeNave(a.vehicle), driver: a.driver?.name || a.driver?.email || "Sin chofer",
      coDriver: a.coDriver?.name || a.coDriver?.email, window: shortDateTime.format(a.startsAt) + " → " + shortDateTime.format(a.endsAt)
    }))
  };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const date = new URL(request.url).searchParams.get("fecha");
  return calendarEventResponse(request, isOfficeRole, role => tripEvent(id, role, date));
}
