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
import { ETIQUETA_AREA_JORNADA, sinNave, type ServicioDeJornada } from "@/lib/operations/jornada";
import { horaPlan } from "./panel-datos";

/** Papeles vencidos, por id: «RTO vencida hace 6 días», «Licencia D2 venció hace 3 días». */
export type Restricciones = { naves: Record<string, string>; choferes: Record<string, string> };
/** Ausencias aprobadas del día, por chofer: «Vacaciones». */
export type AusentesDelDia = Record<string, string>;

/**
 * Desde cuántas horas un servicio de un solo día con un chofer por nave se marca para revisar
 * relevo. Es un umbral a confirmar con Araucana: el sistema todavía no guarda un segundo chofer.
 */
export const HORAS_VIAJE_LARGO = 10;
const HORA = 3_600_000;

export type Problema = {
  servicio: ServicioDeJornada;
  /** La nave del renglón (para abrir el selector con esa nave elegida). */
  vehicleId?: string;
  quien: string;
  motivo: string;
};

export type HojaDeChofer = {
  choferId: string;
  chofer: string;
  telefono: string | null;
  ausencia?: string;
  servicios: Array<{ servicio: ServicioDeJornada; nave: string }>;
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
  servicios: readonly ServicioDeJornada[];
  manana: readonly ServicioDeJornada[];
  restricciones: Restricciones;
  ausentes: AusentesDelDia;
  naves: ReadonlyMap<string, string>;
  choferes: ReadonlyMap<string, string>;
  telefonos: Readonly<Record<string, string | null>>;
};

export function chequeoDelDia({ servicios, manana, restricciones, ausentes, naves, choferes, telefonos }: Entrada): Chequeo {
  const nave = (id: string) => naves.get(id) ?? "Nave";
  const chofer = (id: string) => choferes.get(id) ?? "Chofer";
  const sinChofer: Problema[] = [], navesRestringidas: Problema[] = [], choferesNoDisponibles: Problema[] = [], viajesLargos: Problema[] = [];
  const hojas = new Map<string, HojaDeChofer>();

  for (const servicio of servicios) {
    const horas = (servicio.hasta - servicio.desde) / HORA;
    const largo = !servicio.sinHorario && !servicio.turnoDeclarado && horas >= HORAS_VIAJE_LARGO && horas < 24;
    for (const unidad of servicio.unidades) {
      if (restricciones.naves[unidad.vehicleId]) {
        navesRestringidas.push({ servicio, vehicleId: unidad.vehicleId, quien: nave(unidad.vehicleId), motivo: restricciones.naves[unidad.vehicleId] });
      }
      if (!unidad.driverId) {
        sinChofer.push({ servicio, vehicleId: unidad.vehicleId, quien: nave(unidad.vehicleId), motivo: "Sin chofer" });
        continue;
      }
      const id = unidad.driverId;
      const motivo = ausentes[id] ?? restricciones.choferes[id];
      if (motivo) choferesNoDisponibles.push({ servicio, vehicleId: unidad.vehicleId, quien: chofer(id), motivo });
      if (largo) viajesLargos.push({ servicio, vehicleId: unidad.vehicleId, quien: `${nave(unidad.vehicleId)} · ${chofer(id)}`,
        motivo: `${Math.round(horas)} h con un solo chofer` });
      const hoja = hojas.get(id) ?? { choferId: id, chofer: chofer(id), telefono: telefonos[id] ?? null, ausencia: ausentes[id], servicios: [] };
      if (!hoja.servicios.some((s) => s.servicio.clave === servicio.clave)) hoja.servicios.push({ servicio, nave: nave(unidad.vehicleId) });
      hojas.set(id, hoja);
    }
  }

  const faltan = servicios.filter(sinNave);
  const primero = (hoja: HojaDeChofer) => Math.min(...hoja.servicios.map((s) => s.servicio.desde));
  return {
    sinNave: faltan, sinChofer, navesRestringidas, choferesNoDisponibles, viajesLargos,
    hojas: [...hojas.values()].sort((a, b) => primero(a) - primero(b) || a.chofer.localeCompare(b.chofer, "es")),
    mananaSinNave: manana.filter(sinNave).length,
    pendientes: faltan.length + sinChofer.length + navesRestringidas.length + choferesNoDisponibles.length
  };
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
/** «viernes 4/12», igual en cualquier navegador (sin depender del Intl de cada uno). */
const diaLargo = (dia: string) => {
  const fecha = new Date(`${dia}T12:00:00Z`);
  return `${DIAS[fecha.getUTCDay()]} ${fecha.getUTCDate()}/${fecha.getUTCMonth() + 1}`;
};
const minutosDelDia = (dia: string, instante: number) => (instante - Date.parse(`${dia}T00:00:00-03:00`)) / 60_000;

/** La franja de un servicio en la hoja: «07:00–12:00», el turno declarado o «sin horario». */
export function franjaDeHoja(dia: string, servicio: ServicioDeJornada) {
  if (servicio.turnoDeclarado) return servicio.turnoDeclarado;
  if (servicio.sinHorario) return "sin horario";
  return `${horaPlan(dia, minutosDelDia(dia, servicio.desde))}–${horaPlan(dia, minutosDelDia(dia, servicio.hasta))}`;
}

/**
 * El mensaje de WhatsApp con la hoja del día del chofer. Sin datos de pasajeros: el detalle (nombres,
 * teléfonos, paradas) lo ve en su app, que es donde se actualiza si algo cambia.
 */
export function mensajeDeHoja(dia: string, hoja: HojaDeChofer, enlaceApp: string) {
  const nombre = hoja.chofer.split(/\s+/)[0];
  const fecha = diaLargo(dia);
  const renglones = [...hoja.servicios].sort((a, b) => a.servicio.desde - b.servicio.desde).map(({ servicio, nave }) => {
    const recorrido = servicio.origen || servicio.destino ? `${servicio.origen ?? "¿?"} → ${servicio.destino ?? "¿?"}` : "";
    const detalle = [servicio.titulo, recorrido !== servicio.titulo ? recorrido : "", nave,
      servicio.pasajeros ? `${servicio.pasajeros} pas.` : ""].filter(Boolean).join(" · ");
    return `• ${franjaDeHoja(dia, servicio)} · ${detalle} (${ETIQUETA_AREA_JORNADA[servicio.area]})`;
  });
  return [`Hola ${nombre}, tu hoja del ${fecha} · La Araucana Viajes`, "", ...renglones, "",
    `Detalle y pasajeros en la app: ${enlaceApp}`].join("\n");
}
