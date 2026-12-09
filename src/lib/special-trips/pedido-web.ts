import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { MAX_STORED_PASSENGERS } from "@/lib/booking/passenger-fares";
import { argentina, dateOnly, emptyLeg, localDateTime, localInput, MAX_PUBLIC_TRIP_POINTS, MAX_TRAMOS_WEB, pointsForLeg, type Leg } from "./data";
import { leerRango } from "./rango";

/**
 * Pedido de viaje especial (combi privada) que el pasajero deja desde la web, en la pestaña
 * «Viaje especial» de `/reservar`. No es una reserva: entra como viaje especial **Pendiente**, con el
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

const fechaHora = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

const puntoSchema = z.object({
  name: texto(300).min(1, "Cada punto intermedio necesita un lugar."),
  point: coordenadas.nullish(),
  date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Revisá la fecha del punto intermedio.")
});

/** Un tramo, con los mismos datos que «Recorridos» del panel (sin zona horaria, paquete ni descripción). */
const tramoSchema = z.object({
  origin: texto(300).min(2, "Indicá desde dónde sale cada tramo."),
  originPoint: coordenadas.nullish(),
  destination: texto(300).min(2, "Indicá hacia dónde va cada tramo."),
  destinationPoint: coordenadas.nullish(),
  /** Salida en hora argentina, «YYYY-MM-DDTHH:mm». */
  departure: z.string().regex(fechaHora, "Elegí el día y la hora de salida de cada tramo."),
  /** Llegada estimada; vacía si el pasajero no la sabe. */
  arrival: z.string().regex(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})?$/, "Revisá la llegada."),
  country: z.enum(["AR", "CL", "AR_CL"]),
  points: z.array(puntoSchema).max(MAX_PUBLIC_TRIP_POINTS, `Podés agregar hasta ${MAX_PUBLIC_TRIP_POINTS} puntos intermedios por tramo.`)
});

const formaDelPedido = z.object({
  /** Clave del alta que manda el navegador: el mismo pedido enviado dos veces queda una sola vez. */
  creationId: z.string().uuid(),
  legs: z.array(tramoSchema).min(1, "Indicá el recorrido.").max(MAX_TRAMOS_WEB, `Podés pedir hasta ${MAX_TRAMOS_WEB} tramos.`),
  /** Día de vuelta para los viajes de varios días; vacío = lo marca el último tramo. */
  endDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Revisá la fecha de fin."),
  name: texto(120).min(2, "Escribí tu nombre y apellido."),
  phone: texto(32).refine((value) => /^[+\d() .-]{6,32}$/.test(value) && /^\d{6,15}$/.test(value.replace(/\D/g, "")),
    "Ingresá un teléfono con código de área."),
  email: z.union([z.literal(""), z.string().trim().max(200).email("Revisá el email.")]),
  passengers: z.number().int("Indicá cuántos pasajeros viajan.").min(1, "Indicá cuántos pasajeros viajan.").max(MAX_STORED_PASSENGERS, "Revisá la cantidad de pasajeros."),
  notes: texto(2000),
  /** Campo trampa: invisible para las personas. Si viene con texto, es un robot. */
  website: z.string().max(500).optional()
});

/**
 * La primera versión del formulario (ya publicada) mandaba un solo tramo suelto: `origin`, `destination`,
 * `departure` y `points` arriba de todo. Se sigue aceptando, así una pestaña abierta antes del cambio no falla.
 */
function tramoSuelto(raw: unknown) {
  if (!raw || typeof raw !== "object" || "legs" in raw) return raw;
  const { origin, originPoint, destination, destinationPoint, departure, points, ...resto } = raw as Record<string, unknown>;
  return { ...resto, legs: [{ origin, originPoint, destination, destinationPoint, departure, arrival: "", country: "AR", points: points ?? [] }] };
}

export const pedidoEspecialSchema = z.preprocess(tramoSuelto, formaDelPedido);

export type PedidoEspecial = z.infer<typeof formaDelPedido>;

/** Código corto que ve el pasajero y que figura en el viaje: «PED-» y seis caracteres de la clave. */
export function codigoDePedido(creationId: string) {
  return `PED-${creationId.replace(/-/g, "").slice(-6).toUpperCase()}`;
}

export class PedidoEspecialError extends Error {}

/**
 * Los datos del viaje especial que se guarda. Valida lo que el esquema no puede ver solo: que cada salida
 * exista en hora argentina, que no sea pasada ni demasiado lejana, que los tramos vayan en orden, y que
 * la vuelta no sea antes de la ida.
 */
export function viajeDelPedido(pedido: PedidoEspecial, ahora = new Date()) {
  const varios = pedido.legs.length > 1;
  const cual = (indice: number) => (varios ? ` del tramo ${indice + 1}` : "");
  let anterior = 0;
  pedido.legs.forEach((tramo, indice) => {
    const salida = localDateTime(tramo.departure, argentina);
    if (!salida) throw new PedidoEspecialError(`Elegí el día y la hora de salida${cual(indice)}.`);
    if (+salida < +ahora) throw new PedidoEspecialError(`La salida${cual(indice)} ya pasó. Elegí un día y una hora que vengan.`);
    if (+salida > +ahora + MAX_DIAS_DE_ANTICIPACION * 86_400_000) throw new PedidoEspecialError(`Revisá el año de la salida${cual(indice)}.`);
    if (+salida < anterior) throw new PedidoEspecialError(`El tramo ${indice + 1} sale antes de que termine el tramo ${indice}.`);
    const llegada = tramo.arrival ? localDateTime(tramo.arrival, argentina) : null;
    if (tramo.arrival && (!llegada || +llegada <= +salida)) throw new PedidoEspecialError(`La llegada${cual(indice)} tiene que ser después de la salida.`);
    anterior = +(llegada ?? salida);
  });

  const primero = pedido.legs[0], ultimo = pedido.legs.at(-1)!;
  const inicio = primero.departure.slice(0, 10);
  const fin = (ultimo.arrival || ultimo.departure).slice(0, 10);
  if (pedido.endDate && pedido.endDate < fin) throw new PedidoEspecialError("La fecha de fin es antes del último tramo.");
  const rango = leerRango(inicio, pedido.endDate || (fin > inicio ? fin : ""), dateOnly);
  if ("error" in rango) throw new PedidoEspecialError(rango.error);

  const codigo = codigoDePedido(pedido.creationId);
  const legs: Leg[] = pedido.legs.map((tramo) => ({
    ...emptyLeg,
    origin: tramo.origin, originPoint: tramo.originPoint ?? null,
    destination: tramo.destination, destinationPoint: tramo.destinationPoint ?? null,
    departure: tramo.departure, arrival: tramo.arrival, country: tramo.country,
    points: tramo.points.map((point) => ({ name: point.name, point: point.point ?? null, date: point.date, amount: "" }))
  }));
  const [hora, minuto] = primero.departure.slice(11).split(":").map(Number);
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
      legs,
      // Igual que el panel: un destino por renglón, para el buscador del listado.
      destinationSearch: legs.map((leg) => leg.destination).join("\n"),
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

/**
 * Lo que el pedido dejó escrito en las observaciones del viaje, para mostrarlo ordenado en la ficha:
 * código, cuándo llegó, email y lo que escribió el pasajero. Lo que la oficina agregue después queda en `resto`.
 */
export function leerNotasDelPedido(notes: string | null) {
  if (!notes || !esPedidoWeb({ notes })) return null;
  const [primera, ...lineas] = notes.split("\n");
  const codigo = primera.match(/PED-[A-Z0-9]{6}/)?.[0] ?? "";
  const recibido = primera.match(/recibido (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/)?.[1] ?? "";
  let email = "", observaciones = "";
  const resto: string[] = [];
  let enObservaciones = false;
  for (const linea of lineas) {
    if (!email && linea.startsWith("Email: ")) { email = linea.slice(7); enObservaciones = false; }
    else if (!observaciones && linea.startsWith("Observaciones del pasajero: ")) { observaciones = linea.slice(28); enObservaciones = true; }
    else if (enObservaciones) observaciones += `\n${linea}`;
    else resto.push(linea);
  }
  return { codigo, recibido, email, observaciones, resto: resto.join("\n").trim() };
}

export type ParadaDelViaje = { numero: number; nombre: string; tipo: "inicio" | "parada" | "destino"; tramo: number; punto: [number, number] | null };

/**
 * Los lugares del viaje en orden, para el mapa de la ficha: el origen, los puntos intermedios y el
 * destino de cada tramo. El origen de un tramo que repite el destino del anterior no se vuelve a contar.
 */
export function paradasDelViaje(legs: readonly Pick<Leg, "origin" | "originPoint" | "destination" | "destinationPoint" | "points" | "stops">[]): ParadaDelViaje[] {
  const paradas: ParadaDelViaje[] = [];
  const agregar = (nombre: string, punto: [number, number] | null | undefined, tipo: ParadaDelViaje["tipo"], tramo: number) => {
    if (!nombre.trim() && !punto) return;
    paradas.push({ numero: paradas.length + 1, nombre: nombre.trim() || "Sin nombre", tipo, tramo, punto: punto ?? null });
  };
  legs.forEach((leg, index) => {
    const previa = paradas.at(-1);
    const repite = previa && index > 0 && previa.nombre === leg.origin.trim()
      && (previa.punto?.join() ?? "") === (leg.originPoint?.join() ?? "");
    if (!repite) agregar(leg.origin, leg.originPoint, "inicio", index + 1);
    for (const point of pointsForLeg(leg)) agregar(point.name, point.point, "parada", index + 1);
    agregar(leg.destination, leg.destinationPoint, "destino", index + 1);
  });
  return paradas;
}
