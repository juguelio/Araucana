/**
 * Disponibilidad del Panel: dónde y desde qué hora queda libre cada nave, y qué servicio sin nave
 * puede cubrir «aprovechando la vuelta». La idea y el armado son de la maqueta del Panel (Codex, 1-dic);
 * acá corre sobre la Jornada real (`lib/operations/jornada.ts`).
 *
 * Todo en minutos desde las 00:00 (Argentina) del día que se mira: un viaje que salió anteayer y sigue
 * afuera tiene `desde` negativo, uno que vuelve mañana, `hasta` mayor que 1440.
 *
 * Es una sugerencia: la asignación se guarda con el selector de siempre y sus chequeos (cruces con
 * salidas, vuelos, especiales, Chapelco y escolares). Si no hay un tiempo de traslado cargado entre
 * dos lugares (la duración de una ruta), no se propone nada: no se adivina.
 */
import { projectRouteMap, type MapData, type MapPlace } from "@/lib/operations/route-map";
import type { BoardArea } from "@/lib/operations/day-board";
import { SAN_MARTIN, claveDeLugar, type AreaJornada, type ServicioDeJornada, type UnidadJornada } from "@/lib/operations/jornada";

export type NavePanel = { id: string; name: string; seats: number };
export type ChoferPanel = { id: string; label: string };
export type ContextoPanel = {
  naves: NavePanel[];
  choferes: ChoferPanel[];
  /** Minutos de viaje entre dos lugares, por `claveDeTramo`. Sale de la duración de las rutas cargadas. */
  traslados: Record<string, number>;
};
export type Par = { nave: string; chofer: string };

/** Dónde arranca el día cada nave y cada chofer: la base, en San Martín. */
export const BASE = SAN_MARTIN;
const MINUTOS_DIA = 1440;
const MINUTO = 60_000;

export const inicioDelDia = (dia: string) => Date.parse(`${dia}T00:00:00-03:00`);
export const claveDeTramo = (de: string, a: string) => [claveDeLugar(de), claveDeLugar(a)].sort().join("|");
export const mismoLugar = (de: string | null, a: string | null) => Boolean(de && a && claveDeLugar(de) === claveDeLugar(a));

export type Turno = { servicio: ServicioDeJornada; desde: number; hasta: number; unidades: UnidadJornada[] };

/** Los servicios que tocan el día anterior, el día y el siguiente, en minutos desde las 00:00 del día. */
export function armarPlan(servicios: readonly ServicioDeJornada[], dia: string): Turno[] {
  const origen = inicioDelDia(dia);
  const minutos = (instante: number) => Math.round((instante - origen) / MINUTO);
  return servicios
    .filter((servicio) => !servicio.sinHorario)
    .map((servicio) => ({ servicio, desde: minutos(servicio.desde), hasta: Math.max(minutos(servicio.hasta), minutos(servicio.desde)), unidades: servicio.unidades }))
    .filter((turno) => turno.hasta > -MINUTOS_DIA && turno.desde < 2 * MINUTOS_DIA)
    .sort((a, b) => a.desde - b.desde || a.servicio.clave.localeCompare(b.servicio.clave));
}

const AREA_DEL_MAPA: Record<AreaJornada, BoardArea> = {
  rutas: "RUTA", aeropuerto: "AEROPUERTO", especiales: "ESPECIAL", chapelco: "CHAPELCO", concesiones: "RUTA"
};
const lugar = (nombre: string | null): MapPlace | null => (nombre ? { key: claveDeLugar(nombre), name: nombre, coords: null } : null);

export type Disponibilidad = {
  nave: NavePanel;
  /** Ocupada a esa hora. */
  activo: boolean;
  /** Dónde queda (o va a quedar) libre; null si el último servicio no dice dónde termina. */
  destino: string | null;
  /** Desde qué minuto está libre. */
  desde: number;
  libera: number | null;
  proximo: number | null;
  origenAnterior?: string;
  chofer?: string | null;
};

export function proyectarDisponibilidad(plan: readonly Turno[], dia: string, aLas: number, ctx: ContextoPanel): Disponibilidad[] {
  const origen = inicioDelDia(dia);
  const instante = (minutos: number) => origen + MINUTO * minutos;
  const minutosDe = (momento: number) => (momento - origen) / MINUTO;
  const datos: MapData = { from: instante(-MINUTOS_DIA), until: instante(2 * MINUTOS_DIA), movements: [], duties: [] };
  const nombreDe = new Map(ctx.naves.map((nave) => [nave.id, nave.name]));

  for (const turno of plan) {
    const { servicio } = turno;
    const de = lugar(servicio.origen), a = lugar(servicio.destino);
    const equipo = turno.unidades.filter((u) => nombreDe.has(u.vehicleId)).map((u) => ({ id: u.vehicleId, label: nombreDe.get(u.vehicleId)! }));
    datos.movements.push({ id: servicio.clave, serviceKey: servicio.clave, title: servicio.titulo, href: servicio.href, area: AREA_DEL_MAPA[servicio.area],
      from: de, to: a, stops: [], start: instante(turno.desde), end: instante(turno.hasta), firstDay: dia, lastDay: dia,
      vehicles: equipo, noPassengers: servicio.pasajeros === 0, estimated: true });
    for (const vehicle of equipo) {
      datos.duties.push({ serviceKey: servicio.clave, title: servicio.titulo, href: servicio.href, vehicle,
        start: instante(turno.desde), end: instante(turno.hasta), origin: de });
    }
  }

  const posiciones = new Map(projectRouteMap(datos, instante(aLas)).positions.map((p) => [p.vehicle.id, p]));
  return ctx.naves.map((nave) => {
    const posicion = posiciones.get(nave.id);
    const ultimo = posicion?.moving ?? posicion?.arrival;
    const turno = plan.find((t) => t.servicio.clave === ultimo?.serviceKey);
    const activo = posicion?.busyUntil != null;
    const ida = turno?.servicio;
    const llegaConNave = !ida?.turnosDeNave || ida.turnosDeNave.some((u) =>
      u.vehicleId === nave.id && ida.llegadaItinerario != null && u.desde < ida.llegadaItinerario &&
      ida.llegadaItinerario <= u.hasta && u.hasta === ida.hasta);
    const destino = !llegaConNave || posicion?.uncertain ? null : posicion?.releasePlace?.name ?? (ultimo || activo ? null : BASE);
    return {
      nave, activo, destino,
      desde: activo ? minutosDe(posicion!.busyUntil!) : aLas,
      libera: turno?.hasta ?? null,
      proximo: posicion?.next ? minutosDe(posicion.next.start) : null,
      origenAnterior: ultimo?.from?.name,
      chofer: turno?.unidades.find((u) => u.vehicleId === nave.id)?.driverId
    };
  });
}

function traslado(de: string | null, a: string | null, ctx: ContextoPanel) {
  if (!de || !a) return undefined;
  return mismoLugar(de, a) ? 0 : ctx.traslados[claveDeTramo(de, a)];
}

type Campo = "vehicleId" | "driverId";

function agendaDe(plan: readonly Turno[], servicio: ServicioDeJornada, campo: Campo, id: string) {
  return plan.filter((t) => t.servicio.clave !== servicio.clave && t.unidades.some((u) => u[campo] === id));
}

function validarAgenda(turno: Turno, plan: readonly Turno[], campo: Campo, id: string, nombre: string, ctx: ContextoPanel): string | undefined {
  const agenda = agendaDe(plan, turno.servicio, campo, id);
  const choque = agenda.find((t) => turno.desde < t.hasta && t.desde < turno.hasta);
  if (choque) return `${nombre} se cruza con ${choque.servicio.titulo}.`;

  const anterior = agenda.filter((t) => t.hasta <= turno.desde).sort((a, b) => b.hasta - a.hasta)[0];
  const punto = anterior ? anterior.servicio.destino : BASE;
  const demora = traslado(punto, turno.servicio.origen, ctx);
  if (demora === undefined) return `No hay un tiempo de traslado cargado entre ${punto ?? "el destino anterior"} y ${turno.servicio.origen ?? "el origen"}.`;
  if ((anterior?.hasta ?? -Infinity) + demora > turno.desde) return `${nombre} no llega a ${turno.servicio.origen} a tiempo.`;

  const siguiente = agenda.find((t) => t.desde >= turno.hasta);
  if (!siguiente) return undefined;
  const alSiguiente = traslado(turno.servicio.destino, siguiente.servicio.origen, ctx);
  if (alSiguiente === undefined || turno.hasta + alSiguiente > siguiente.desde) return `${nombre} no llega al próximo servicio (${siguiente.servicio.titulo}).`;
  return undefined;
}

/** ¿Esta nave y este chofer pueden hacer el servicio? Cruces, traslados y lugares. */
export function validarPropuesta(turno: Turno, plan: readonly Turno[], par: Par, ctx: ContextoPanel): string | null {
  const nave = ctx.naves.find((n) => n.id === par.nave);
  if (!nave || !par.chofer) return "Elegí nave y chofer.";
  if (nave.seats && nave.seats < turno.servicio.pasajeros) return `${nave.name} tiene ${nave.seats} lugares para ${turno.servicio.pasajeros} pasajeros.`;
  const chofer = ctx.choferes.find((c) => c.id === par.chofer)?.label ?? "El chofer";
  return validarAgenda(turno, plan, "vehicleId", nave.id, nave.name, ctx) ?? validarAgenda(turno, plan, "driverId", par.chofer, chofer, ctx) ?? null;
}

export type Propuesta = { turno: Turno; par: Par; disponibilidad: Disponibilidad };

/**
 * «Aprovechar la vuelta»: servicios sin nave que una nave puede hacer desde donde termina un viaje
 * (la que queda en Neuquén hace el regreso de Neuquén). Sólo si sale de ese mismo lugar, después de que
 * la nave se libera, con el mismo chofer, y no hay cruces ni traslados imposibles.
 */
export function opcionesDeRegreso(pendientes: readonly Turno[], plan: readonly Turno[], dia: string, aLas: number, ctx: ContextoPanel): Propuesta[] {
  return pendientes.flatMap((turno) => {
    // El aeropuerto no se cubre desde acá: se asigna desde Reservas, que es donde se ve el vuelo y la
    // combi. Sugerirlo en el Panel duplicaba el trabajo en dos pantallas.
    if (turno.servicio.area === "aeropuerto") return [];
    if (turno.desde < aLas || turno.unidades.length) return [];
    return proyectarDisponibilidad(plan, dia, Math.max(aLas, turno.desde - 1), ctx).flatMap((d) => {
      if (!d.chofer || d.libera === null || d.libera > turno.desde || !mismoLugar(d.destino, turno.servicio.origen)
        || mismoLugar(d.origenAnterior ?? null, d.destino)) return [];
      const par = { nave: d.nave.id, chofer: d.chofer };
      return validarPropuesta(turno, plan, par, ctx) === null ? [{ turno, par, disponibilidad: d }] : [];
    });
  }).sort((a, b) => a.turno.desde - b.turno.desde || a.disponibilidad.nave.name.localeCompare(b.disponibilidad.nave.name, "es"));
}
