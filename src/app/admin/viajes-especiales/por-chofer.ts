import { compareAgendaDates } from "@/lib/admin/service-agenda";
import { localInput } from "@/lib/special-trips/data";
import { dayInterval } from "@/lib/special-trips/conflicts";
import { claveDe, maxDiasViaje } from "@/lib/special-trips/rango";
import { sumarDias } from "@/lib/school-runs/week";
import { fechaDeListado } from "./listado";

type Chofer = { id: string; name: string | null; email: string };
type Unidad = { driver: Chofer | null; coDriver?: Chofer | null };
type Asignacion = Unidad & { vehicleId: string; startsAt: Date; endsAt: Date };
type Viaje = { serviceDate: Date; endDate: Date | null; assignments: Asignacion[] };
type Persona = { clave: string; nombre: string };
type Grupo<T> = Persona & { items: T[] };
export const sinChofer = "sin-chofer";

export function ordenarChoferes(a: Persona, b: Persona) {
  return Number(a.clave !== sinChofer) - Number(b.clave !== sinChofer) || a.nombre.localeCompare(b.nombre, "es");
}

/** Una entrada por persona, aun si conduce varias naves o figura también como segundo chofer. */
export function unidadesPorChofer<T extends Unidad>(unidades: T[]) {
  const grupos = new Map<string, Grupo<T>>();
  function agregar(chofer: Chofer | null, unidad?: T) {
    const clave = chofer?.id ?? sinChofer;
    let grupo = grupos.get(clave);
    if (!grupo) {
      grupo = { clave, nombre: chofer?.name?.trim() || chofer?.email || "Sin chofer", items: [] };
      grupos.set(clave, grupo);
    }
    if (unidad) grupo.items.push(unidad);
  }
  if (!unidades.length) agregar(null);
  for (const unidad of unidades) {
    agregar(unidad.driver, unidad);
    if (unidad.coDriver && unidad.coDriver.id !== unidad.driver?.id) agregar(unidad.coDriver, unidad);
  }
  return grupos;
}

// Al asignar una nave a un viaje parcialmente cubierto, el modal debe abrir en la jornada que falta.
function primeraFechaSinNave(viaje: Viaje) {
  if (!viaje.endDate || !viaje.assignments.length) return;
  const fin = claveDe(viaje.endDate);
  let fecha = claveDe(viaje.serviceDate);
  for (let i = 0; i < maxDiasViaje && fecha <= fin; i++, fecha = sumarDias(fecha, 1)) {
    const { startsAt, endsAt } = dayInterval(fecha);
    if (!viaje.assignments.some(a => a.startsAt < endsAt && a.endsAt > startsAt)) return fecha;
  }
}

/** Se agrupa la página ya filtrada y ordenada. El total sigue contando viajes distintos. */
export function agruparPorChofer<T extends Viaje>(viajes: T[], nave: string, ordenFecha?: "asc" | "desc" | Date) {
  const hoy = ordenFecha instanceof Date ? ordenFecha : undefined;
  const desde = hoy && claveDe(hoy);
  const jornada = desde ? dayInterval(desde) : undefined;
  const grupos = new Map<string, Grupo<T & { fechaAsignacion: string }>>();
  for (const viaje of viajes) {
    const unidades = nave ? viaje.assignments.filter(a => a.vehicleId === nave) : viaje.assignments;
    if (nave && !unidades.length) continue;
    const porChofer = unidadesPorChofer(unidades);
    const falta = nave ? undefined : primeraFechaSinNave(viaje);
    if (falta && !porChofer.has(sinChofer)) {
      porChofer.set(sinChofer, { clave: sinChofer, nombre: "Sin chofer", items: [] });
    }
    for (const { clave, nombre, items } of porChofer.values()) {
      let grupo = grupos.get(clave);
      if (!grupo) {
        grupo = { clave, nombre, items: [] };
        grupos.set(clave, grupo);
      }
      const asignadaHoy = jornada && items.some(a => a.startsAt < jornada.endsAt && a.endsAt > jornada.startsAt);
      const fechaAsignacion = desde && asignadaHoy ? desde : items.length
        ? localInput(items[0].startsAt).slice(0, 10) : falta ?? claveDe(fechaDeListado(viaje, hoy));
      grupo.items.push({ ...viaje, assignments: items, fechaAsignacion });
    }
  }
  // El relevo puede ocurrir días después de la salida. Los demás órdenes conservan el orden de la consulta.
  if (ordenFecha) {
    const sentido = ordenFecha === "asc" ? 1 : -1;
    for (const grupo of grupos.values()) {
      grupo.items.sort((a, b) => desde ? compareAgendaDates(a.fechaAsignacion, b.fechaAsignacion, desde)
        : sentido * a.fechaAsignacion.localeCompare(b.fechaAsignacion));
    }
  }
  return [...grupos.values()].sort(ordenarChoferes);
}
