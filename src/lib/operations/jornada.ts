/**
 * La Jornada (1-dic): todo lo que ocupa naves y choferes en un rango de días, en una sola lista.
 *
 * Hasta acá cada pantalla leía el día a su manera (Salidas del día, la ocupación del selector de nave,
 * Naves, Choferes, la app del chofer) y casi ninguna veía los escolares. El Panel lee de acá: un
 * servicio por renglón, con sus naves, la ventana en que las ocupa y de dónde sale y a dónde llega,
 * que es lo que hace falta para saber «cuál queda libre y dónde» (audios del 1-dic, #480).
 *
 * Es sólo lectura: cada servicio se sigue asignando en su fuente (`asignar` dice cuál) con los mismos
 * chequeos al guardar. `serviciosDeJornada` es pura; `cargarJornada` sólo junta las consultas.
 */
import type { FleetKind } from "@/components/asignar-flota/service-crew-button";

export type AreaJornada = "rutas" | "aeropuerto" | "especiales" | "chapelco" | "concesiones";

export const ETIQUETA_AREA_JORNADA: Record<AreaJornada, string> = {
  aeropuerto: "Aeropuerto",
  rutas: "Servicio público",
  especiales: "Viajes especiales",
  chapelco: "Chapelco",
  concesiones: "Concesiones"
};

export type UnidadJornada = { vehicleId: string; driverId: string | null;
  /** Segundo chofer de la nave en un viaje especial (`SpecialTripAssignment.coDriverId`). */
  coDriverId?: string | null };

export type ServicioDeJornada = {
  /** `salida:<id>`, `vuelo:<flightId>`, `privado:<reservationId>`, `viaje:<tripId>`, `chapelco:<routeId>:<día>`, `escolar:<runId>`. */
  clave: string;
  area: AreaJornada;
  titulo: string;
  /** Para el bloque de la línea de tiempo: «AR1657», «Escuela 86», el cliente. */
  corto: string;
  /** Ventana en que las naves están ocupadas (ms). */
  desde: number;
  hasta: number;
  /** Escolar sin horario cargado: cuenta en el día pero no ocupa una franja. */
  sinHorario?: boolean;
  /** Turno declarado en Concesiones. La franja interna sólo se usa para verificar ocupación. */
  turnoDeclarado?: string;
  origen: string | null;
  destino: string | null;
  pasajeros: number;
  /** En especiales, la llegada del itinerario y los turnos individuales evitan atribuir el destino final a una nave de relevo. */
  llegadaItinerario?: number | null;
  turnosDeNave?: Array<UnidadJornada & { desde: number; hasta: number }>;
  unidades: UnidadJornada[];
  /**
   * Vuelo que se corrió respecto de lo programado (la aerolínea informó otra hora). El Panel lo
   * muestra tal cual: si el vuelo viene atrasado, se ve con la hora nueva y cuánto se corrió.
   */
  demora?: { programado: number; estimado: number; minutos: number };
  /** Dónde se asigna: el mismo selector y los mismos chequeos que en su pantalla. */
  asignar: { kind: FleetKind; id: string; privateId?: string; day?: string };
  href: string;
};

export const SAN_MARTIN = "San Martín";
export const AEROPUERTO = "Aeropuerto Chapelco";

const sinTildes = (texto: string) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** «San Martín de los Andes» → «San Martín»; «Aeropuerto Chapelco (CPC)» → «Aeropuerto Chapelco». */
export function lugarDeJornada(texto: string | null | undefined): string | null {
  const limpio = (texto ?? "").trim();
  if (!limpio) return null;
  const clave = sinTildes(limpio);
  if (clave.startsWith("san martin")) return SAN_MARTIN;
  if ((clave.includes("aeropuerto") && (clave.includes("chapelco") || clave.includes("aviador carlos campos"))) || clave === "aeropuerto" || clave.includes("chapelco (cpc)") || clave === "cpc") return AEROPUERTO;
  return limpio.replace(/\s+de\s+los\s+Andes$/i, "");
}

/** Clave para comparar lugares («Junín» = «junin»). */
export const claveDeLugar = (lugar: string) => sinTildes(lugar);

type Persona = string | null;

export type EntradaJornada = {
  salidas: Array<{ id: string; from: string; to: string; departureAt: Date; arrivalAt: Date; pasajeros: number;
    vehicleId: string | null; driverId: Persona; extra: UnidadJornada[] }>;
  vuelos: Array<{ id: string; number: string; direction: string; ventana: { startsAt: Date; endsAt: Date };
    scheduledAt: Date; estimatedAt: Date | null; pasajeros: number;
    unidades: UnidadJornada[];
    privados: Array<{ reservationId: string; cliente: string; pasajeros: number; paradas: string[]; unidades: UnidadJornada[] }> }>;
  viajes: Array<{ id: string; cliente: string; pasajeros: number; origen: string | null; destino: string | null;
    salida: Date | null; llegada: Date | null; primerDia: string; ultimoDia: string;
    asignaciones: Array<UnidadJornada & { startsAt: Date; endsAt: Date }> }>;
  chapelco: Array<{ routeId: string; dia: string; pasajeros: number; unidades: UnidadJornada[] }>;
  escolares: Array<{ id: string; dia: string; nombre: string; turnoDeclarado?: string; ventana: { startsAt: Date; endsAt: Date } | null; unidades: UnidadJornada[] }>;
};

const ms = (fecha: Date) => fecha.getTime();
const inicioDelDia = (dia: string) => Date.parse(`${dia}T00:00:00-03:00`);
const sinRepetir = (unidades: UnidadJornada[]) => [...new Map(unidades.map((u) => [u.vehicleId, u])).values()];

/**
 * Cuánto se corrió el vuelo respecto de lo programado. `null` si no hay hora informada o si coincide:
 * no se inventa una demora de 0 minutos, que ensuciaría todas las filas.
 */
export function demoraDelVuelo(programado: Date, estimado: Date | null | undefined): { programado: number; estimado: number; minutos: number } | null {
  if (!estimado) return null;
  const minutos = Math.round((estimado.getTime() - programado.getTime()) / 60_000);
  if (minutos === 0) return null;
  return { programado: programado.getTime(), estimado: estimado.getTime(), minutos };
}

export function serviciosDeJornada(entrada: EntradaJornada): ServicioDeJornada[] {
  const servicios: ServicioDeJornada[] = [];

  for (const salida of entrada.salidas) {
    const unidades = [...(salida.vehicleId ? [{ vehicleId: salida.vehicleId, driverId: salida.driverId }] : []), ...salida.extra];
    // Una salida programada sin pasajeros ni nave todavía no es un servicio del día (#258).
    if (!unidades.length && salida.pasajeros === 0) continue;
    const origen = lugarDeJornada(salida.from), destino = lugarDeJornada(salida.to);
    servicios.push({
      clave: `salida:${salida.id}`, area: "rutas", titulo: `${origen} → ${destino}`, corto: `${origen} → ${destino}`,
      desde: ms(salida.departureAt), hasta: ms(salida.arrivalAt), origen, destino, pasajeros: salida.pasajeros,
      unidades: sinRepetir(unidades), asignar: { kind: "RUTA", id: salida.id }, href: `/admin/servicio-publico`
    });
  }

  for (const vuelo of entrada.vuelos) {
    const llega = vuelo.direction === "ARRIVAL";
    const href = `/admin/aeropuerto#vuelo-${vuelo.id}`;
    if (vuelo.pasajeros > 0 || vuelo.unidades.length) {
      servicios.push({
        clave: `vuelo:${vuelo.id}`, area: "aeropuerto", titulo: `${llega ? "Arribo" : "Partida"} · ${vuelo.number}`, corto: vuelo.number,
        desde: ms(vuelo.ventana.startsAt), hasta: ms(vuelo.ventana.endsAt),
        origen: llega ? AEROPUERTO : SAN_MARTIN, destino: llega ? SAN_MARTIN : AEROPUERTO,
        pasajeros: vuelo.pasajeros, unidades: sinRepetir(vuelo.unidades), asignar: { kind: "AEROPUERTO", id: vuelo.id }, href,
        demora: demoraDelVuelo(vuelo.scheduledAt, vuelo.estimatedAt) ?? undefined
      });
    }
    for (const privado of vuelo.privados) {
      // El privado termina (o empieza) en su última (o primera) parada: puede ser Piedra del Águila.
      const extremo = lugarDeJornada(llega ? privado.paradas.at(-1) : privado.paradas[0]);
      servicios.push({
        clave: `privado:${privado.reservationId}`, area: "aeropuerto", titulo: `Privado · ${vuelo.number} · ${privado.cliente}`,
        corto: `Privado ${vuelo.number}`, desde: ms(vuelo.ventana.startsAt), hasta: ms(vuelo.ventana.endsAt),
        origen: llega ? AEROPUERTO : extremo, destino: llega ? extremo : AEROPUERTO, pasajeros: privado.pasajeros,
        unidades: sinRepetir(privado.unidades), asignar: { kind: "AEROPUERTO", id: vuelo.id, privateId: privado.reservationId }, href
      });
    }
  }

  for (const viaje of entrada.viajes) {
    const asignadas = viaje.asignaciones;
    // La ventana es la de las naves; sin naves todavía, la del recorrido cargado (o el día entero).
    const desde = asignadas.length ? Math.min(...asignadas.map((a) => ms(a.startsAt)))
      : viaje.salida ? ms(viaje.salida) : inicioDelDia(viaje.primerDia) + 8 * 3_600_000;
    const hasta = asignadas.length ? Math.max(...asignadas.map((a) => ms(a.endsAt)))
      : viaje.llegada && ms(viaje.llegada) > desde ? ms(viaje.llegada) : inicioDelDia(viaje.ultimoDia) + 20 * 3_600_000;
    servicios.push({
      clave: `viaje:${viaje.id}`, area: "especiales", titulo: viaje.cliente, corto: viaje.cliente, desde, hasta,
      llegadaItinerario: viaje.llegada ? ms(viaje.llegada) : null,
      turnosDeNave: asignadas.map((a) => ({ vehicleId: a.vehicleId, driverId: a.driverId, coDriverId: a.coDriverId, desde: ms(a.startsAt), hasta: ms(a.endsAt) })),
      origen: lugarDeJornada(viaje.origen), destino: lugarDeJornada(viaje.destino), pasajeros: viaje.pasajeros,
      unidades: sinRepetir(asignadas.map(({ vehicleId, driverId, coDriverId }) => ({ vehicleId, driverId, coDriverId }))),
      asignar: { kind: "ESPECIAL", id: viaje.id }, href: `/admin/viajes-especiales/${viaje.id}`
    });
  }

  for (const dia of entrada.chapelco) {
    if (!dia.pasajeros && !dia.unidades.length) continue;
    const inicio = inicioDelDia(dia.dia);
    servicios.push({
      clave: `chapelco:${dia.routeId}:${dia.dia}`, area: "chapelco", titulo: "Traslados a Cerro Chapelco", corto: "Chapelco",
      // Igual que en Choferes: el turno de Chapelco ocupa la nave de 8 a 18.
      desde: inicio + 8 * 3_600_000, hasta: inicio + 18 * 3_600_000, origen: SAN_MARTIN, destino: SAN_MARTIN,
      pasajeros: dia.pasajeros, unidades: sinRepetir(dia.unidades), asignar: { kind: "CHAPELCO", id: dia.routeId, day: dia.dia },
      href: `/admin/chapelco?date=${dia.dia}`
    });
  }

  for (const escolar of entrada.escolares) {
    const inicio = inicioDelDia(escolar.dia);
    servicios.push({
      clave: `escolar:${escolar.id}`, area: "concesiones", titulo: escolar.nombre, corto: escolar.nombre, turnoDeclarado: escolar.turnoDeclarado,
      desde: escolar.ventana ? ms(escolar.ventana.startsAt) : inicio, hasta: escolar.ventana ? ms(escolar.ventana.endsAt) : inicio,
      ...(escolar.ventana ? {} : { sinHorario: true }),
      // El recorrido no guarda de dónde sale ni dónde termina: no se adivina.
      origen: null, destino: null, pasajeros: 0, unidades: sinRepetir(escolar.unidades),
      asignar: { kind: "CONCESION", id: escolar.id }, href: `/admin/escolares/${escolar.id}`
    });
  }

  return servicios.sort((a, b) => a.desde - b.desde || a.clave.localeCompare(b.clave));
}

/** Los días (YYYY-MM-DD, Argentina) que toca un servicio: un viaje de tres días cuenta en los tres. */
export function diasDelServicio(servicio: Pick<ServicioDeJornada, "desde" | "hasta">): string[] {
  const dias: string[] = [];
  const clave = (instante: number) => new Date(instante - 3 * 3_600_000).toISOString().slice(0, 10);
  const ultimo = clave(Math.max(servicio.desde, servicio.hasta - 1));
  for (let dia = clave(servicio.desde); dia <= ultimo; dia = clave(inicioDelDia(dia) + 36 * 3_600_000)) dias.push(dia);
  return dias;
}

/** Sin nave todavía: lo que el Panel muestra como pendiente. */
export const sinNave = (servicio: Pick<ServicioDeJornada, "unidades">) => servicio.unidades.length === 0;
