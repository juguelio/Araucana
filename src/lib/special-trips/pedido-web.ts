import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { MAX_STORED_PASSENGERS } from "@/lib/booking/passenger-fares";
import { argentina, dateOnly, emptyLeg, localDateTime, localInput, MAX_PUBLIC_TRIP_POINTS, type Leg } from "./data";
import { leerRango } from "./rango";

/**
 * Pedido de viaje especial (combi privada) que el pasajero deja desde la web, en la pestaña
 * «Viaje especial» de `/rutas`. No es una reserva: entra como viaje especial **Pendiente**, con el
 * importe «por confirmar», y la oficina lo cotiza y lo confirma desde el panel como cualquier otro.
 *
 * Bloqueos:
 * - sólo se acepta con `PUBLIC_SPECIAL_REQUESTS_ENABLED=true` (apagado por defecto);
 * - cupo por IP (`cuposDePedidoEspecial`), campo trampa para robots y clave de idempotencia;
 * - no asigna naves ni choferes, no carga precio ni cobros.
 */
export function pedidosEspecialesHabilitados(env: Record<string, string | undefined> = process.env) {
  return env.PUBLIC_SPECIAL_REQUESTS_ENABLED === "true";
}

/** Marca con la que arrancan las observaciones del viaje: así se lo reconoce en el panel. */
export const MARCA_PEDIDO_WEB = "Pedido web";

/** Hasta cuánto adelante se puede pedir: un año y medio. */
const MAX_DIAS_DE_ANTICIPACION = 548;

const coordenadas = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);
const texto = (max: number) => z.string().trim().max(max);

export const pedidoEspecialSchema = z.object({
  /** Clave del alta que manda el navegador: el mismo pedido enviado dos veces queda una sola vez. */
  creationId: z.string().uuid(),
  origin: texto(300).min(2, "Indicá desde dónde sale el viaje."),
  originPoint: coordenadas.nullable(),
  destination: texto(300).min(2, "Indicá hacia dónde va el viaje."),
  destinationPoint: coordenadas.nullable(),
  /** Salida en hora argentina, «YYYY-MM-DDTHH:mm». */
  departure: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Elegí el día y la hora de salida."),
  /** Día de vuelta para los viajes de varios días; vacío = viaje de un día. */
  endDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Revisá la fecha de fin."),
  points: z.array(z.object({
    name: texto(300).min(1, "Cada punto intermedio necesita un lugar."),
    point: coordenadas.nullish(),
    date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Revisá la fecha del punto intermedio.")
  })).max(MAX_PUBLIC_TRIP_POINTS, `Podés agregar hasta ${MAX_PUBLIC_TRIP_POINTS} puntos intermedios.`),
  name: texto(120).min(2, "Escribí tu nombre y apellido."),
  phone: texto(32).refine((value) => /^[+\d() .-]{6,32}$/.test(value) && /^\d{6,15}$/.test(value.replace(/\D/g, "")),
    "Ingresá un teléfono con código de área."),
  email: z.union([z.literal(""), z.string().trim().max(200).email("Revisá el email.")]),
  passengers: z.number().int("Indicá cuántos pasajeros viajan.").min(1, "Indicá cuántos pasajeros viajan.").max(MAX_STORED_PASSENGERS, "Revisá la cantidad de pasajeros."),
  notes: texto(2000),
  /** Campo trampa: invisible para las personas. Si viene con texto, es un robot. */
  website: z.string().max(500).optional()
});

export type PedidoEspecial = z.infer<typeof pedidoEspecialSchema>;

/** Código corto que ve el pasajero y que figura en el viaje: «PED-» y seis caracteres de la clave. */
export function codigoDePedido(creationId: string) {
  return `PED-${creationId.replace(/-/g, "").slice(-6).toUpperCase()}`;
}

export class PedidoEspecialError extends Error {}

/**
 * Los datos del viaje especial que se guarda. Valida lo que el esquema no puede ver solo: que la salida
 * exista en hora argentina, que no sea pasada ni demasiado lejana, y que la vuelta no sea antes de la ida.
 */
export function viajeDelPedido(pedido: PedidoEspecial, ahora = new Date()) {
  const salida = localDateTime(pedido.departure, argentina);
  if (!salida) throw new PedidoEspecialError("Elegí el día y la hora de salida.");
  if (+salida < +ahora) throw new PedidoEspecialError("La salida ya pasó. Elegí un día y una hora que vengan.");
  if (+salida > +ahora + MAX_DIAS_DE_ANTICIPACION * 86_400_000) throw new PedidoEspecialError("Revisá el año de la salida.");
  const rango = leerRango(pedido.departure.slice(0, 10), pedido.endDate, dateOnly);
  if ("error" in rango) throw new PedidoEspecialError(rango.error);

  const codigo = codigoDePedido(pedido.creationId);
  const leg: Leg = {
    ...emptyLeg,
    origin: pedido.origin, originPoint: pedido.originPoint,
    destination: pedido.destination, destinationPoint: pedido.destinationPoint,
    departure: pedido.departure,
    points: pedido.points.map((point) => ({ name: point.name, point: point.point ?? null, date: point.date, amount: "" }))
  };
  const [hora, minuto] = pedido.departure.slice(11).split(":").map(Number);
  const notas = [
    `${MARCA_PEDIDO_WEB} ${codigo} · recibido ${localInput(ahora).replace("T", " ")} · importe a cotizar.`,
    pedido.email && `Email: ${pedido.email}`,
    pedido.notes && `Observaciones del pasajero: ${pedido.notes}`
  ].filter(Boolean).join("\n");

  return {
    codigo,
    data: {
      id: pedido.creationId,
      client: pedido.name,
      serviceDate: rango.serviceDate,
      endDate: rango.endDate,
      startMinutes: hora * 60 + minuto,
      passengers: pedido.passengers,
      contact: pedido.email || null,
      contactName: pedido.name,
      contactPhone: pedido.phone,
      status: "PENDING",
      billingMode: "UNKNOWN",
      currency: "ARS",
      totalCents: null,
      payments: [],
      legs: [leg],
      destinationSearch: leg.destination,
      notes: notas
    }
  };
}

/** Un viaje especial que entró como pedido desde la web. */
export function esPedidoWeb(trip: { notes: string | null }) {
  return Boolean(trip.notes?.startsWith(PREFIJO_PEDIDO_WEB));
}

/** Prefijo de la observación de un pedido web: `Pedido web PED-XXXXXX · recibido … · importe a cotizar.` */
export const PREFIJO_PEDIDO_WEB = `${MARCA_PEDIDO_WEB} PED-`;

/**
 * La consulta de los pedidos web que todavía esperan respuesta: es lo que muestran el Panel y el
 * listado de viajes especiales. El estado es lo que los saca de la lista cuando la oficina lo cotiza.
 */
export function wherePedidoWebPendiente(): Prisma.SpecialTripWhereInput {
  return { status: "PENDING", notes: { startsWith: PREFIJO_PEDIDO_WEB } };
}
