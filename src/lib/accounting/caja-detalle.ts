import { arqueoPorMedio, MEDIO_LABELS, normalizarMedio, SIN_MEDIO, totalesDeCaja } from "./caja";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { fechaDelIngreso } from "./period";
import { codigoCorto, rutaCorta } from "./secciones";
import { ACCOUNTING_CATEGORY_LABELS, type AccountingExpenseRecord, type AccountingIncomeItem } from "./types";

export const servicios = {
  aeropuerto: "Aeropuerto", publico: "Servicio público", especiales: "Viajes especiales",
  chapelco: "Cerro Chapelco", cobrosExcursiones: "Excursiones", otros: "Otras reservas"
};
export const medios = ["CASH", "TRANSFER", "CARD", "OTHER", SIN_MEDIO] as const;
type Servicio = keyof typeof servicios;

export function servicioDeCaja(ingreso: AccountingIncomeItem): Servicio {
  if (ingreso.source === "special-trip") return "especiales";
  if (ingreso.source === "excursion") return "cobrosExcursiones";
  switch (ingreso.bookingMode) {
    case "AIRPORT": return "aeropuerto";
    case "SEATED": return "publico";
    case "CHAPELCO": return "chapelco";
    default: return "otros";
  }
}

export type RegistroDePago = {
  entityId: string | null; actorId: string | null; actorName: string | null; actorRole: string; action: string;
};
export type Cobrador = { id: string; nombre: string; tipo: "chofer" | "oficina" | "sin-dato" };
const sinDato: Cobrador = { id: "sin-dato", nombre: "Sin cobrador identificado", tipo: "sin-dato" };
const oficina: Cobrador = { id: "oficina", nombre: "Registrados en oficina", tipo: "oficina" };

// El registro más reciente del ciclo de pago manda. Una validación bancaria o una asignación
// de vehículo no demuestra que el chofer haya recibido la plata.
export function cobradoresDeReservas(recientesPrimero: RegistroDePago[], nombres: Map<string, string>) {
  const registrados = new Map<string, Cobrador>();
  for (const evento of recientesPrimero) {
    const { entityId, actorId, actorName, actorRole, action } = evento;
    if (!entityId || registrados.has(entityId)) continue;
    let cobrador = sinDato;
    if (action === "PAYMENT_REGISTERED") {
      if (actorRole === "DRIVER" && actorId) {
        cobrador = { id: "chofer-" + actorId, tipo: "chofer",
          nombre: actorName?.trim() || nombres.get(actorId) || "Chofer · " + actorId.slice(-6) };
      } else if (["ADMIN", "SUPERADMIN", "SECRETARY"].includes(actorRole)) cobrador = oficina;
    }
    registrados.set(entityId, cobrador);
  }
  return registrados;
}

export type MovimientoCaja = {
  id: string; fecha: string; hora?: string; concepto: string; referencia: string; importe: number;
  tipo: "cobro" | "ingreso" | "egreso" | "confirmada"; medio: string; medioOriginal?: string | null;
  autorManual?: string; servicio?: Servicio; cobrador?: Cobrador; href?: string; cancelado?: boolean;
  viaje?: { id: string; nombre: string; detalle?: string; salida: Date; desde: string; hasta?: string };
};

const hora = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function detalleIngreso(i: AccountingIncomeItem, cobradores: Map<string, Cobrador>): MovimientoCaja {
  const reserva = i.source === "reservation";
  const cobrado = !reserva || i.paymentStatus === "APPROVED";
  const servicio = servicioDeCaja(i);
  let viaje: MovimientoCaja["viaje"];
  if (servicio === "publico" && i.scheduleId && i.departureAt) {
    viaje = {
      id: "salida:" + i.scheduleId,
      nombre: rutaCorta(i.routeFrom, i.routeTo),
      detalle: i.vehicleName,
      salida: i.departureAt,
      desde: argentinaDateKey(i.departureAt)
    };
  } else if (servicio === "especiales" && i.departureAt) {
    viaje = { id: i.tripId || i.id, nombre: i.code, detalle: i.routeTo, salida: i.departureAt,
      desde: i.departureAt.toISOString().slice(0, 10), hasta: i.endDate?.toISOString().slice(0, 10) };
  }
  return {
    id: i.id, tipo: cobrado ? "cobro" : "confirmada", fecha: fechaDelIngreso(i),
    hora: reserva ? hora.format(i.occurredAt) : undefined,
    concepto: reserva ? i.passengerName || i.shortCode || codigoCorto(i.code) : i.source === "excursion" ? i.routeTo : i.code,
    referencia: reserva ? [i.shortCode || codigoCorto(i.code), rutaCorta(i.routeFrom, i.routeTo)].join(" · ")
      : [i.paymentStatus, i.routeTo].filter(Boolean).join(" · "),
    href: reserva ? "/admin/reservas/" + encodeURIComponent(i.code) : i.tripId ? "/admin/viajes-especiales/" + encodeURIComponent(i.tripId)
      : i.source === "excursion" && i.departureAt ? `/admin/excursiones/planilla?date=${argentinaDateKey(i.departureAt)}` : undefined,
    importe: i.amountCents, servicio, viaje, cancelado: i.status === "CANCELLED",
    cobrador: cobrado ? (reserva && cobradores.get(i.id)) || sinDato : undefined,
    medio: normalizarMedio(i.method), medioOriginal: i.method
  };
}

function detalleEgreso(e: AccountingExpenseRecord): MovimientoCaja {
  return {
    id: e.id, tipo: "egreso", fecha: e.occurredAt.toISOString().slice(0, 10),
    concepto: ACCOUNTING_CATEGORY_LABELS[e.category as keyof typeof ACCOUNTING_CATEGORY_LABELS] || "Otros",
    referencia: [e.vendor || e.user?.name || (e.source === "ypf" && "YPF"), e.vehicle?.name || e.plate].filter(Boolean).join(" · "),
    importe: e.amountCents, medio: normalizarMedio(e.method), medioOriginal: e.method
  };
}

export type GrupoCaja = {
  id: string; nombre: string; tipo: "servicio" | Cobrador["tipo"] | "total";
} & TotalesCobros;

export type TotalesCobros = { cantidad: number; importe: number; porMedio: Map<string, number> };

export function totalesVacios(): TotalesCobros {
  return { cantidad: 0, importe: 0, porMedio: new Map() };
}

function grupo(id: string, nombre: string, tipo: GrupoCaja["tipo"]): GrupoCaja {
  return { id, nombre, tipo, ...totalesVacios() };
}

export function sumarCobro(g: TotalesCobros, m: MovimientoCaja) {
  g.cantidad++;
  g.importe += m.importe;
  g.porMedio.set(m.medio, (g.porMedio.get(m.medio) ?? 0) + m.importe);
}

export function cobrosPorViaje(movimientos: MovimientoCaja[], servicio: "publico" | "especiales", dia: string, medio: string) {
  type GrupoViaje = NonNullable<MovimientoCaja["viaje"]> & TotalesCobros & { cobros: MovimientoCaja[] };
  const viajes = new Map<string, GrupoViaje>();
  const total = totalesVacios();
  const totalDia = totalesVacios();
  for (const cobro of movimientos) {
    const datos = cobro.viaje;
    if (cobro.tipo !== "cobro" || cobro.servicio !== servicio || cobro.fecha !== dia || !datos) continue;
    if (dia < datos.desde || dia > (datos.hasta ?? datos.desde)) continue;
    sumarCobro(totalDia, cobro);
    if (medio && cobro.medio !== medio) continue;
    const viaje = viajes.get(datos.id) ?? { ...datos, ...totalesVacios(), cobros: [] };
    sumarCobro(viaje, cobro);
    sumarCobro(total, cobro);
    viaje.cobros.push(cobro);
    viajes.set(viaje.id, viaje);
  }
  const filas = [...viajes.values()].sort((a, b) =>
    +a.salida - +b.salida ||
    a.nombre.localeCompare(b.nombre, "es") || a.id.localeCompare(b.id));
  return { filas, total, totalDia };
}

type Manual = { id: string; createdAt: Date; actorName: string; currency: string; amountCents: number; reason: string };

export function resumenDeCaja(ingresos: AccountingIncomeItem[], gastos: AccountingExpenseRecord[], moneda: string,
  cobradores: Map<string, Cobrador>, manuales: Manual[] = []) {
  const propios = ingresos.filter(i => (i.currency || "ARS") === moneda);
  const egresos = gastos.filter(e => !e.voidedAt && (e.currency || "ARS") === moneda);
  const pagados = propios.filter(i => i.source === "special-trip" || i.paymentStatus === "APPROVED");
  const filas = arqueoPorMedio(pagados, egresos);
  // El neto contable se calcula antes de incorporar el efectivo manual al arqueo.
  const [saldo] = totalesDeCaja(filas);
  const deCaja = manuales.filter(m => m.currency === moneda);
  const detalleManual: MovimientoCaja[] = [];
  let retiros = 0;
  if (deCaja.length) {
    let efectivo = filas.find(f => f.medio === "CASH");
    if (!efectivo) {
      efectivo = { medio: "CASH", label: MEDIO_LABELS.CASH, currency: moneda, movimientos: 0,
        ingresosCents: 0, egresosCents: 0, saldoCents: 0 };
      filas.unshift(efectivo);
    }
    for (const m of deCaja) {
      const ingreso = m.amountCents > 0;
      if (ingreso) efectivo.ingresosCents += m.amountCents;
      else {
        efectivo.egresosCents -= m.amountCents;
        retiros++;
      }
      efectivo.movimientos++;
      efectivo.saldoCents += m.amountCents;
      detalleManual.push({
        id: "caja:" + m.id, fecha: argentinaDateKey(m.createdAt), hora: hora.format(m.createdAt),
        concepto: m.reason, referencia: ingreso ? "Ingreso de caja" : "Egreso de caja",
        tipo: ingreso ? "ingreso" : "egreso", medio: "CASH", autorManual: m.actorName, importe: Math.abs(m.amountCents)
      });
    }
  }
  const [saldoArqueo] = totalesDeCaja(filas);
  const vacio = { currency: moneda, ingresosCents: 0, egresosCents: 0, saldoCents: 0, movimientosSinMedio: 0 };
  const serviciosMes = new Map<string, GrupoCaja>();
  const personas = new Map<string, GrupoCaja>();
  const total = grupo("todos", "Total cobrado", "total");
  const confirmadas: MovimientoCaja[] = [];
  const movimientos = egresos.map(detalleEgreso);
  for (const i of propios) {
    const m = detalleIngreso(i, cobradores);
    if (m.tipo === "confirmada") { confirmadas.push(m); continue; }
    movimientos.push(m);
    const servicio = m.servicio!;
    const persona = m.cobrador!;
    const actividad = serviciosMes.get(servicio) ?? grupo(servicio, servicios[servicio], "servicio");
    const responsable = personas.get(persona.id) ?? grupo(persona.id, persona.nombre, persona.tipo);
    for (const g of [total, actividad, responsable]) sumarCobro(g, m);
    serviciosMes.set(servicio, actividad);
    personas.set(persona.id, responsable);
  }
  const orden = (a: MovimientoCaja, b: MovimientoCaja) => b.fecha.localeCompare(a.fecha) ||
    (b.hora ?? "").localeCompare(a.hora ?? "") || a.id.localeCompare(b.id);
  const porServicio = (Object.keys(servicios) as Servicio[]).flatMap(id =>
    serviciosMes.get(id) ?? (["chapelco", "cobrosExcursiones", "otros"].includes(id) ? [] : grupo(id, servicios[id], "servicio")));
  const porChofer = [...personas.values()].sort((a, b) => Number(b.tipo === "chofer") - Number(a.tipo === "chofer")
    || b.importe - a.importe || a.nombre.localeCompare(b.nombre, "es"));
  return {
    moneda, filas, porServicio, porChofer, total, cantidadEgresos: egresos.length + retiros,
    saldo: saldo ?? vacio, saldoArqueo: saldoArqueo ?? vacio,
    movimientosArqueo: [...movimientos, ...detalleManual].sort(orden),
    movimientos: movimientos.sort(orden), confirmadas: confirmadas.sort(orden),
    importeConfirmado: confirmadas.reduce((sum, m) => sum + m.importe, 0)
  };
}

export type ResumenCaja = ReturnType<typeof resumenDeCaja>;
export const etiquetaMedio = (key: string) => key === SIN_MEDIO ? "Sin medio" : MEDIO_LABELS[key];
