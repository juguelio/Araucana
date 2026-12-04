/**
 * El chequeo de la mañana (3-dic): lo primero que se mira al abrir el Panel.
 *
 * Pedido de Jugue: «primera cosa que hacés en el día es chequear el Panel, asignar nave, chofer
 * —más de un chofer para viajes largos—, ver si las naves están restringidas» y «desde el Panel
 * deberíamos poder mandar WhatsApp con la hoja del día». Este módulo junta, de la Jornada del día,
 * lo que hay que resolver antes de que salga el primer servicio y la hoja de cada chofer.
 *
 * Es puro: recibe los servicios (todas las áreas, sin el filtro de la vista) y lo que el servidor ya
 * sabe de papeles, ausencias y teléfonos. No decide nada: avisa y abre el selector de siempre.
 */
import { ETIQUETA_AREA_JORNADA, type ServicioDeJornada } from "@/lib/operations/jornada";
import { horaPlan } from "./panel-datos";

/** Papeles vencidos, por id: «RTO vencida hace 6 días», «Licencia D2 venció hace 3 días». */
export type Restricciones = { naves: Record<string, string>; choferes: Record<string, string> };
/** Ausencias aprobadas del día, por chofer: «Vacaciones». */
export type AusentesDelDia = Record<string, string>;

/**
 * Desde cuántas horas un servicio de un solo día con un chofer por nave se marca para revisar
 * relevo. Es un umbral a confirmar con Araucana; un viaje con segundo chofer asignado no se marca.
 */
export const HORAS_VIAJE_LARGO = 10;
const HORA = 3_600_000;

/** El tramo que una nave trabaja ese día: el turno del viaje, o la ventana del servicio si no tiene turnos. */
export type Turno = { desde: number; hasta: number };
const inicioDelDia = (dia: string) => Date.parse(`${dia}T00:00:00-03:00`);
const finDelDia = (dia: string) => inicioDelDia(dia) + 24 * HORA;
const diaSiguiente = (dia: string) => new Date(finDelDia(dia)).toISOString().slice(0, 10);

/**
 * Las naves y choferes que trabajan ese servicio **ese día**. Un viaje de varios días guarda un turno
 * por nave (`turnosDeNave`): el que viaja el día 2 no entra en la hoja del día 1, y cada uno se lleva
 * su franja y no la del viaje entero. Es la misma regla que ve el chofer en su app
 * (`lib/driver/jornada-app.ts` filtra las asignaciones por el rango del día).
 */
export function unidadesDelDia(servicio: ServicioDeJornada, dia: string): Array<ServicioDeJornada["unidades"][number] & Turno> {
  const turnos = servicio.turnosDeNave;
  if (!turnos?.length) return servicio.unidades.map((unidad) => ({ ...unidad, desde: servicio.desde, hasta: servicio.hasta }));
  return turnos.filter((turno) => turno.desde < finDelDia(dia) && turno.hasta > inicioDelDia(dia));
}

export type Problema = {
  servicio: ServicioDeJornada;
  /** La nave del renglón (para abrir el selector con esa nave elegida). */
  vehicleId?: string;
  /** Lo que trabaja esa nave ese día: el renglón muestra esa franja, no la del viaje entero. */
  turno: Turno;
  quien: string;
  motivo: string;
};

export type HojaDeChofer = {
  choferId: string;
  chofer: string;
  telefono: string | null;
  ausencia?: string;
  servicios: Array<{ servicio: ServicioDeJornada; nave: string; turno: Turno }>;
};

export type Chequeo = {
  sinNave: ServicioDeJornada[];
  sinChofer: Problema[];
  navesRestringidas: Problema[];
  choferesNoDisponibles: Problema[];
  viajesLargos: Problema[];
  hojas: HojaDeChofer[];
  /** Cuántos servicios del día siguiente todavía no tienen nave. */
  mananaSinNave: number;
  /** Lo que bloquea la salida: sin nave, sin chofer, nave restringida o chofer no disponible. */
  pendientes: number;
};

type Entrada = {
  /** El día que se está mirando (YYYY-MM-DD, Argentina). */
  dia: string;
  servicios: readonly ServicioDeJornada[];
  manana: readonly ServicioDeJornada[];
  restricciones: Restricciones;
  ausentes: AusentesDelDia;
  naves: ReadonlyMap<string, string>;
  choferes: ReadonlyMap<string, string>;
  telefonos: Readonly<Record<string, string | null>>;
};

export function chequeoDelDia({ dia, servicios, manana, restricciones, ausentes, naves, choferes, telefonos }: Entrada): Chequeo {
  const nave = (id: string) => naves.get(id) ?? "Nave";
  const chofer = (id: string) => choferes.get(id) ?? "Chofer";
  const sinChofer: Problema[] = [], navesRestringidas: Problema[] = [], choferesNoDisponibles: Problema[] = [], viajesLargos: Problema[] = [];
  const hojas = new Map<string, HojaDeChofer>();
  const sinNaveDelDia: ServicioDeJornada[] = [];

  for (const servicio of servicios) {
    const unidades = unidadesDelDia(servicio, dia);
    // Un viaje de varios días puede tener nave sólo para otro día: hoy no tiene, aunque el viaje siga.
    if (!unidades.length) { sinNaveDelDia.push(servicio); continue; }
    for (const unidad of unidades) {
      const horas = (unidad.hasta - unidad.desde) / HORA;
      const largo = !servicio.sinHorario && !servicio.turnoDeclarado && horas >= HORAS_VIAJE_LARGO && horas < 24;
      if (restricciones.naves[unidad.vehicleId]) {
        navesRestringidas.push({ servicio, vehicleId: unidad.vehicleId, turno: unidad, quien: nave(unidad.vehicleId), motivo: restricciones.naves[unidad.vehicleId] });
      }
      if (!unidad.driverId) {
        sinChofer.push({ servicio, vehicleId: unidad.vehicleId, turno: unidad, quien: nave(unidad.vehicleId), motivo: "Sin chofer" });
        continue;
      }
      if (largo && !unidad.coDriverId) viajesLargos.push({ servicio, vehicleId: unidad.vehicleId, turno: unidad,
        quien: `${nave(unidad.vehicleId)} · ${chofer(unidad.driverId)}`, motivo: `${Math.round(horas)} h con un solo chofer` });
      // Un viaje puede llevar segundo chofer: los dos trabajan ese día y cada uno tiene su hoja.
      for (const id of [unidad.driverId, unidad.coDriverId].filter((id): id is string => Boolean(id))) {
        const motivo = ausentes[id] ?? restricciones.choferes[id];
        if (motivo) choferesNoDisponibles.push({ servicio, vehicleId: unidad.vehicleId, turno: unidad, quien: chofer(id), motivo });
        const hoja = hojas.get(id) ?? { choferId: id, chofer: chofer(id), telefono: telefonos[id] ?? null, ausencia: ausentes[id], servicios: [] };
        if (!hoja.servicios.some((s) => s.servicio.clave === servicio.clave)) hoja.servicios.push({ servicio, nave: nave(unidad.vehicleId), turno: unidad });
        hojas.set(id, hoja);
      }
    }
  }

  const primero = (hoja: HojaDeChofer) => Math.min(...hoja.servicios.map((s) => s.turno.desde));
  return {
    sinNave: sinNaveDelDia, sinChofer, navesRestringidas, choferesNoDisponibles, viajesLargos,
    hojas: [...hojas.values()].sort((a, b) => primero(a) - primero(b) || a.chofer.localeCompare(b.chofer, "es")),
    mananaSinNave: manana.filter((servicio) => !unidadesDelDia(servicio, diaSiguiente(dia)).length).length,
    pendientes: sinNaveDelDia.length + sinChofer.length + navesRestringidas.length + choferesNoDisponibles.length
  };
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
/** «viernes 4/12», igual en cualquier navegador (sin depender del Intl de cada uno). */
const diaLargo = (dia: string) => {
  const fecha = new Date(`${dia}T12:00:00Z`);
  return `${DIAS[fecha.getUTCDay()]} ${fecha.getUTCDate()}/${fecha.getUTCMonth() + 1}`;
};
const minutosDelDia = (dia: string, instante: number) => (instante - Date.parse(`${dia}T00:00:00-03:00`)) / 60_000;

/**
 * La franja de un servicio en la hoja: «07:00–12:00», el turno declarado o «sin horario». Con un
 * turno (viaje de varios días) muestra lo que esa nave trabaja ese día, recortado al día: «todo el día»
 * si el turno lo cubre entero.
 */
export function franjaDeHoja(dia: string, servicio: ServicioDeJornada, turno?: Turno) {
  if (!turno && servicio.turnoDeclarado) return servicio.turnoDeclarado;
  if (!turno && servicio.sinHorario) return "sin horario";
  const desde = Math.max((turno ?? servicio).desde, inicioDelDia(dia));
  const hasta = Math.min((turno ?? servicio).hasta, finDelDia(dia));
  if (hasta - desde >= 24 * HORA - 60_000) return "todo el día";
  return `${horaPlan(dia, minutosDelDia(dia, desde))}–${horaPlan(dia, minutosDelDia(dia, hasta))}`;
}

/**
 * El mensaje de WhatsApp con la hoja del día del chofer. Sin datos de pasajeros: el detalle (nombres,
 * teléfonos, paradas) lo ve en su app, que es donde se actualiza si algo cambia.
 */
export function mensajeDeHoja(dia: string, hoja: HojaDeChofer, enlaceApp: string) {
  const nombre = hoja.chofer.split(/\s+/)[0];
  const fecha = diaLargo(dia);
  const renglones = [...hoja.servicios].sort((a, b) => a.turno.desde - b.turno.desde).map(({ servicio, nave, turno }) => {
    const recorrido = servicio.origen || servicio.destino ? `${servicio.origen ?? "¿?"} → ${servicio.destino ?? "¿?"}` : "";
    const detalle = [servicio.titulo, recorrido !== servicio.titulo ? recorrido : "", nave,
      servicio.pasajeros ? `${servicio.pasajeros} pas.` : ""].filter(Boolean).join(" · ");
    return `• ${franjaDeHoja(dia, servicio, turno)} · ${detalle} (${ETIQUETA_AREA_JORNADA[servicio.area]})`;
  });
  return [`Hola ${nombre}, tu hoja del ${fecha} · La Araucana Viajes`, "", ...renglones, "",
    `Detalle y pasajeros en la app: ${enlaceApp}`].join("\n");
}
