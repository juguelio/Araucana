import { RecorridoSueldos } from "./recorrido-sueldos";
import { CobrosPorServicio } from "./cobros-por-servicio";
import { servicios } from "@/lib/accounting/caja-detalle";
import { estadosDeIngreso } from "@/lib/accounting/ingresos-por-servicio";
import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import { cajaDeSueldos, pagosDelPeriodoSalarial } from "@/lib/accounting/pagos-de-sueldos";
import { TemporalField } from "@/components/temporal/temporal-field";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { EncabezadoOrdenable } from "@/components/admin-list/encabezado-ordenable";
import { Paginador } from "@/components/admin-list/paginador";
import { ChipsDeFiltro, type Cifra } from "@/components/modulo/modulo";
import { totalsByCurrency } from "@/lib/accounting/export-rows";
import { buildAccountingReport, createMonthPeriod, getAccountingReport } from "@/lib/accounting/service";
import { fechaDelIngreso } from "@/lib/accounting/period";
import { cierreDelMes, estaCerrado, excepcionHasta, fechaYHora } from "@/lib/accounting/cierre";
import { diaVecino, fechaDeLaUrl, getAccountingDay } from "@/lib/accounting/dia";
import {
  COLUMNAS_DE_INGRESOS,
  COLUMNAS_DE_LIQUIDACIONES,
  ORDEN_DE_INGRESOS,
  ORDEN_DE_INGRESOS_POR_DEFECTO,
  ORDEN_DE_LIQUIDACIONES,
  ORDEN_DE_LIQUIDACIONES_POR_DEFECTO,
  TAMANOS_DE_PAGINA,
  filtrarIngresos,
  reservaSinChofer,
  filtrarLiquidaciones,
  leerColumnasDeIngresos,
  leerColumnasDeLiquidaciones,
  leerTamanoDePagina,
  ordenarIngresos,
  ordenarLiquidaciones,
  periodoDeIngresos,
  type ColumnaDeIngreso,
  type ColumnaDeLiquidacion,
  type EstadoDeSueldoFiltro,
  type OrdenDeIngreso,
  type OrdenDeLiquidacion,
  type VistaDeIngresos
} from "@/lib/accounting/list-filters";
import {
  ETIQUETA_ESTADO_SUELDO, fechaPorDefecto, mesVecino, sueldosDelMes, totalesDeSueldos, type PersonaConSueldo
} from "@/lib/accounting/sueldos";
import { ETIQUETA_SECCION, consultaDeOrigen, filtrosDelMes, rutaSeccion, codigoCorto, rutaCorta, seccionDeContabilidad, type Seccion } from "@/lib/accounting/secciones";
import { ACCOUNTING_CATEGORY_LABELS, EXPENSE_METHOD_LABELS, type AccountingExpenseRecord } from "@/lib/accounting/types";
import {
  hrefDePagina, leerOrden, leerPagina, ordenarEnMemoria, paginar, type OrdenDeListado
} from "@/lib/admin/list-order";
import { plata as formatCurrency } from "../clientes/corporativos/formato";
import { getCurrentAccountingReaderOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey, argentinaDayStart } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { terminalDe } from "@/lib/public-service/board";
import { formatoHoras, resumenPorChofer } from "@/lib/public-service/workdays";
import { horasExtrasDelMes } from "@/lib/accounting/horas-extras-config";
import { plataDeExtras } from "@/lib/accounting/horas-de-choferes";
import { consumoPorNave } from "@/lib/fleet/consumo-por-nave";
import { instantesEnHusoArgentino, reporteDeOtroMes } from "@/lib/accounting/fuel";
import { ivaInformativoActivo } from "@/lib/accounting/iva";
import { egresosRecurrentes, etiquetaDeMes, mesesDelRango } from "@/lib/accounting/recurring";
import { Recurrentes } from "./recurrentes";
import { Concesiones } from "./concesiones";
import { saveHorasExtrasAction, setIvaInformativoAction } from "./actions";
import { cerrarMesAction, createAdvanceAction, createExpenseAction, createSalaryPaymentAction, importarReporteYpfAction, reabrirMesAction, updateAdvanceAction, updateExpenseAction, updateSalaryAction, voidAdvanceAction, voidExpenseAction } from "./actions";
import { DiaDeContabilidad } from "./dia-de-contabilidad";
import { ComprobantesDeMovimiento } from "./comprobantes-de-movimiento";
import { comprobantesDe } from "@/lib/accounting/attachments";
import { ConfigurarHorasExtras, AdelantoDeChofer, AnularAdelanto, AnularEgreso, CerrarMes, EditarAdelanto, EditarEgreso, EditarSueldo, NuevoEgreso, PagoDeSueldo, ReabrirMes } from "./modales";
import { PendientesPorServicio } from "./pendientes-por-servicio";
import { ViajesEspecialesEnContabilidad } from "./viajes-especiales";
import { concesiones } from "@/lib/accounting/concesiones";
import { schoolUnitDetails } from "@/lib/school-runs/crew";
import { SelectorPeriodo } from "./selector-periodo";
import { cantidad, formatearImportes, Icono } from "./caja/presentacion";
import { EnlaceDeIngreso } from "./enlace-de-ingreso";
import { EfectivoAdministrativo } from "./efectivo-administrativo";
import { NavegacionContable } from "./navegacion";
import { rutaCaja } from "./caja/periodo";
import "./contabilidad.css";

type AccountingPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

const BASE = "/admin/contabilidad";
const POR_PAGINA = 25;
/** Columnas ordenables de los egresos (issue #192). Por defecto, el más reciente arriba. */
const COLUMNAS = ["fecha", "categoria", "proveedor", "monto", "medio", "nave", "persona", "nota"] as const;
type Columna = (typeof COLUMNAS)[number];
const POR_DEFECTO: OrdenDeListado<Columna> = { columna: "fecha", direccion: "desc" };
const mesFormatter = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });
const formatoLitros = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const formatoKm = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const formatoPlata = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const fechaCortaFormatter = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const VISTA_ETIQUETA: Record<VistaDeIngresos, string> = { mes: "Mes", semana: "Semana", dia: "Día", rango: "Desde/hasta" };

function etiquetaDeIngreso(ingreso: { source: string; status: string; paymentStatus: string | null }) {
  if (ingreso.source === "special-trip") return `${ingreso.paymentStatus} de viaje especial`;
  if (ingreso.source === "excursion") return "Cobro de excursión";
  if (ingreso.status === "CANCELLED") {
    return ingreso.paymentStatus === "APPROVED" ? "Cancelada con pago" : "Cancelada";
  }
  if (ingreso.status === "CONFIRMED") {
    return ingreso.paymentStatus === "APPROVED" ? "Pago aprobado" : "Confirmada";
  }
  return "Pendiente";
}

function CamposOcultos({ params, omitir = [] }: { params: Record<string, string | string[] | undefined>; omitir?: string[] }) {
  return (
    <>
      {Object.entries(params).flatMap(([clave, valor]) => {
        if (clave === "notice" || clave === "n" || omitir.includes(clave) || !valor) return [];
        return Array.isArray(valor)
          ? valor.map((item, indice) => <input key={`${clave}-${indice}`} type="hidden" name={clave} value={item} />)
          : [<input key={clave} type="hidden" name={clave} value={valor} />];
      })}
    </>
  );
}

function categoriaLabel(category: string) {
  return ACCOUNTING_CATEGORY_LABELS[category as keyof typeof ACCOUNTING_CATEGORY_LABELS] ?? category;
}

/** «CASH» → «Efectivo». Un egreso cargado antes de este campo no tiene método: se muestra «—». */
function metodoLabel(method: string | null) {
  return method ? EXPENSE_METHOD_LABELS[method as keyof typeof EXPENSE_METHOD_LABELS] ?? method : null;
}

function formatDate(date: Date) {
  return date.toLocaleDateString("es-AR", { timeZone: "UTC" });
}

/** «20/11»: el año ya está en el período elegido; el completo queda en el `title`. */
function fechaCorta(date: Date) {
  return fechaCortaFormatter.format(date);
}

/** La fecha de un ingreso como la reconoce el cliente: la reserva, en hora argentina (8-dic). */
function fechaDeIngresoEnPantalla(ingreso: { source: string; occurredAt: Date }) {
  return new Date(`${fechaDelIngreso(ingreso)}T00:00:00.000Z`);
}

/**
 * Contabilidad: el trabajo del mes (25-nov sobre #457; secciones el 26-nov, sobre #461). Arriba, el
 * selector Resumen · Ingresos · Sueldos · Egresos, el mes y cuánto entró, cuánto salió y cuánto falta
 * pagar de sueldos —por moneda, sin sumar pesos con dólares—. Abajo, una sección por vez:
 *
 * - Resumen: los sueldos que faltan pagar (con «Pagar» a mano), los últimos ingresos y en qué se
 *   fueron los egresos, con combustible por nave. Cada bloque lleva a su sección.
 * - Ingresos: la tabla de #461 (período, filtros, columnas, orden y páginas), en un renglón por reserva.
 * - Sueldos: lo pactado, lo pagado para el período, lo que falta y la base de servicio público.
 * - Egresos: la lista, con el chip «Combustible» (antes era una tarjeta aparte).
 *
 * Los agrupados por nave y la exportación a Excel siguen en Reportes.
 */
export default async function AccountingPage({ searchParams }: AccountingPageProps) {
  const sessionUser = await getCurrentAccountingReaderOrRedirect();
  // El contador entra a mirar y descargar: ve los mismos números, sin los botones que cambian plata.
  const soloLectura = sessionUser.role === "ACCOUNTANT";
  const params = (await searchParams) ?? {};
  const texto = (valor: string | string[] | undefined) => typeof valor === "string" ? valor : undefined;
  // Cambia con cada guardado (ver noticeRedirect): el modal abierto se cierra al volver.
  const modalKey = texto(params.n) ?? texto(params.notice) ?? "";
  const hoy = argentinaDateKey();
  const seccion = seccionDeContabilidad(params);
  const fechaDelDia = fechaDeLaUrl(texto(params.fecha), hoy);
  const period = createMonthPeriod(seccion === "dia" ? fechaDelDia.slice(0, 7) : texto(params.month) ?? hoy.slice(0, 7));
  const mes = period.from.toISOString().slice(0, 7);
  // La consulta de cargas de YPF va en hora argentina: el mes del cliente no es el mes UTC.
  const limiteYpf = instantesEnHusoArgentino(period);
  const mesDeHoy = hoy.slice(0, 7);
  // El filtro de Contabilidad es un mes UTC; para los días trabajados usamos el día argentino,
  // igual que Servicio público, así una salida de las 22:30 cuenta en el día que salió.
  const mesInicio = period.from.toISOString().slice(0, 10);
  const mesSiguiente = period.to.toISOString().slice(0, 10);
  const hrefDia = (fecha: string) => `${BASE}?seccion=dia&fecha=${fecha}`;
  const hrefSeccion = (destino: Seccion, mesDestino = mes) => rutaSeccion(destino, mesDestino);
  const origen = consultaDeOrigen(seccion, seccion === "dia" ? { fecha: fechaDelDia } : params, mes);
  const filtrosMes = filtrosDelMes(seccion, params);
  const hrefMes = (destino: string) => {
    const query = new URLSearchParams(filtrosMes);
    query.set("month", destino);
    return BASE + "?" + query;
  };

  const periodoIngresos = periodoDeIngresos({ ...params, month: mes });
  const muestraCifrasDelMes = seccion !== "viajes" && seccion !== "dia" && seccion !== "concesiones";
  const informeDelMes = muestraCifrasDelMes
    ? getAccountingReport({ period, cashView: seccion === "resumen" || seccion === "ingresos" ? "summary" : undefined })
    : buildAccountingReport({ reservations: [], expenses: [] });
  const mismoPeriodo = +period.from === +periodoIngresos.period.from && +period.to === +periodoIngresos.period.to;
  // Los anulados no suman, pero se muestran abajo de la tabla: si desaparecen sin rastro, el que cargó
  // el egreso no sabe si lo anuló él, otro, o si nunca se guardó.
  const anuladosDelMes = prisma.accountingEntry.findMany({
    where: { occurredAt: { gte: period.from, lt: period.to }, voidedAt: { not: null } },
    orderBy: { voidedAt: "desc" },
    select: {
      id: true, category: true, amountCents: true, currency: true, occurredAt: true,
      vendor: true, voidedAt: true, voidedReason: true,
      vehicle: { select: { name: true } }
    }
  });
  // Adelantos dados en el mes: se descuentan del sueldo. Lista chica (una o dos por chofer por mes).
  const adelantosDelMes = prisma.driverAdvance.findMany({
    where: { occurredAt: { gte: period.from, lt: period.to } },
    orderBy: { occurredAt: "asc" },
    select: {
      id: true, driverId: true, amountCents: true, appliedCents: true, currency: true, occurredAt: true,
      method: true, notes: true, settledAt: true, voidedAt: true
    }
  });
  const [report, incomeReport, vehicles, personas, pagos, cargasYpfDelMes, mesRows, anulados, adelantos] = await Promise.all([
    informeDelMes,
    seccion !== "ingresos" || mismoPeriodo ? informeDelMes : getAccountingReport({ period: periodoIngresos.period, cashView: "summary" }),
    prisma.vehicle.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.user.findMany({
      where: { role: { in: ["DRIVER", "SECRETARY"] } },
      orderBy: [{ role: "asc" }, { name: "asc" }, { email: "asc" }],
      select: { id: true, name: true, email: true, role: true, isActive: true, monthlySalaryCents: true, salaryCurrency: true }
    }),
    // Los pagos del período del sueldo, no de la fecha de pago: el de noviembre se paga en diciembre.
    muestraCifrasDelMes ? pagosDelPeriodoSalarial(period) : [],
    // Cargas del reporte de YPF del mes: el dato real de combustible, no lo que se carga a mano.
    seccion === "resumen" ? prisma.fuelLoad.findMany({
      // Hora argentina: la carga de las 22:30 del último día es de ese mes en el calendario del cliente.
      where: { occurredAt: { gte: limiteYpf.desde, lt: limiteYpf.hasta } },
      select: { vehicleId: true, plate: true, liters: true, amountArs: true, odometerKm: true, occurredAt: true, vehicle: { select: { id: true, name: true, internalNumber: true } } }
    }) : [],
    muestraCifrasDelMes ? prisma.schedule.findMany({
      where: {
        departureAt: { gte: argentinaDayStart(mesInicio), lt: argentinaDayStart(mesSiguiente) },
        OR: [{ driverId: { not: null } }, { extraUnits: { some: { driverId: { not: null } } } }],
        status: { not: "CANCELLED" },
        route: { is: { bookingMode: "SEATED", isActive: true } }
      },
      select: {
        departureAt: true, arrivalAt: true, driver: { select: { id: true, name: true, email: true } },
        extraUnits: { select: { driver: { select: { id: true, name: true, email: true } } } }, route: { select: { from: true } }
      }
    }) : [],
    seccion === "egresos" ? anuladosDelMes : [],
    muestraCifrasDelMes ? adelantosDelMes : []
  ]);

  // Un adelanto anulado no descuenta ni se cuenta: queda en la lista con su motivo, para explicarlo.
  const adelantosVigentes = adelantos.filter((adelanto) => !adelanto.voidedAt);
  const adelantosPorPersona = new Map<string, typeof adelantosVigentes>();
  for (const adelanto of adelantosVigentes) {
    adelantosPorPersona.set(adelanto.driverId, [...(adelantosPorPersona.get(adelanto.driverId) ?? []), adelanto]);
  }

  // La vista diaria consulta sólo su día; el resto de las secciones sigue con el mes.
  const reporteDelDia = seccion === "dia" ? await getAccountingDay(fechaDelDia) : null;

  /** Lo que necesita el formulario para corregir un egreso de la tabla. */
  const egresoEditable = (entry: AccountingExpenseRecord) => ({
    id: entry.id,
    category: entry.category,
    amountCents: entry.amountCents,
    currency: entry.currency,
    occurredAt: entry.occurredAt,
    vehicleId: entry.vehicle?.id ?? null,
    vendor: entry.vendor,
    method: entry.method,
    notes: entry.notes
  });

  const resumenMes = resumenPorChofer(
    mesRows
      .filter((row) => terminalDe(row.route.from))
      .flatMap((row) => {
        const asignados = [row.driver, ...row.extraUnits.map((unit) => unit.driver)];
        const unicos = new Map(asignados.filter((driver) => driver !== null).map((driver) => [driver.id, driver]));
        return Array.from(unicos.values(), (driver) => ({
          driverId: driver.id,
          driverName: driver.name?.trim() || driver.email,
          departureAt: new Date(row.departureAt),
          arrivalAt: new Date(row.arrivalAt)
        }));
      })
  );
  const mesLabel = mesFormatter.format(period.from);
  // Mes cerrado: el número que bajó el contador no cambia. Se reabre con motivo, y eso queda auditado.
  // IVA informativo: es un modo que se prende y se apaga. Apagado, la pantalla y el formulario son
  // exactamente los de antes; prendido, aparece la alícuota y la columna de IVA.
  const ivaActivo = await ivaInformativoActivo();

  // Recurrentes (7-dic): se calculan sobre los últimos doce meses cerrando en el elegido, no sobre el
  // mes suelto. Se consulta sólo cuando se abre la sección: no cuesta nada en las otras.
  const desdeRecurrentes = new Date(Date.UTC(period.from.getUTCFullYear(), period.from.getUTCMonth() - 11, 1));
  const hastaRecurrentes = new Date(Date.UTC(period.from.getUTCFullYear(), period.from.getUTCMonth() + 1, 0));
  const mesesRecurrentes = mesesDelRango(desdeRecurrentes, hastaRecurrentes);
  const fechaIso = (fecha: Date) => fecha.toISOString().slice(0, 10);
  // Consulta acotada: el informe de doce meses armaría ingresos, sueldos y combustible para que la
  // vista tire todo menos los egresos. Acá alcanza con los campos que se agrupan.
  const recurrentes =
    seccion === "egresos"
      ? egresosRecurrentes(
          await prisma.accountingEntry.findMany({
            where: {
              occurredAt: { gte: desdeRecurrentes, lt: new Date(Date.UTC(period.from.getUTCFullYear(), period.from.getUTCMonth() + 1, 1)) },
              voidedAt: null
            },
            select: { category: true, amountCents: true, currency: true, occurredAt: true, vendor: true, ivaCents: true }
          }),
          mesesRecurrentes,
          mes
        )
      : [];
  // Un mes que todavía no empezó no tiene nada pendiente: se muestra lo que viene costando, sin reclamo.
  const mesFuturo = mes > argentinaDateKey(new Date()).slice(0, 7);
  // Egresos «por proveedor» (11-dic): la vista que antes era la pestaña «Recurrentes». Un link viejo
  // con ?seccion=recurrentes abre esto mismo.
  const porProveedor = seccion === "egresos" && (texto(params.gasto) === "proveedores" || params.seccion === "recurrentes");
  const faltanCargar = mesFuturo ? [] : recurrentes.filter((grupo) => !grupo.mesActualCargado && grupo.vendor);
  // Concesiones (9-dic): los servicios del mismo rango de doce meses, agrupados por recorrido y tipo.
  // Se consulta sólo al abrir la sección.
  const [serviciosDelRango, acuerdos] = seccion === "concesiones" ? await Promise.all([
    prisma.schoolRun.findMany({
      where: { serviceDate: { gte: desdeRecurrentes, lt: period.to } },
      orderBy: [{ serviceDate: "desc" }, { routeName: "asc" }],
      select: {
        id: true, serviceDate: true, kind: true, routeName: true, shift: true, driverId: true, vehicleId: true,
        driver: { select: { name: true, email: true } }, vehicle: { select: { name: true } }
      }
    }),
    prisma.concessionAgreement.findMany({ where: { period: mes }, orderBy: { routeName: "asc" } })
  ]) : [[], []];
  const cierre = await cierreDelMes(mes);
  const cerrado = estaCerrado(cierre);
  // Reabierto con vencimiento: la pantalla lo dice con hora, porque a esa hora vuelve a cerrarse solo.
  const abiertoHasta = excepcionHasta(cierre);
  // El contador no edita nunca; el mes cerrado no se edita hasta reabrirlo.
  const bloqueado = soloLectura || cerrado;
  // Si el mes elegido no tiene reporte subido, mostramos el último que sí: decir «sin cargas» cuando el
  // cliente acaba de subir el de noviembre es peor que mostrar el de noviembre y aclararlo.
  let cargasYpf = cargasYpfDelMes;
  let periodoYpfLabel = mesLabel;
  // Mes (argentino) del reporte que se está mostrando: el enlace a egresos tiene que abrir ése, no el
  // que estaba elegido arriba cuando se cayó al último reporte subido.
  let periodoYpfMes = mes;
  if (seccion === "resumen" && cargasYpf.length === 0) {
    const ultima = await prisma.fuelLoad.findFirst({ orderBy: { occurredAt: "desc" }, select: { occurredAt: true } });
    if (ultima) {
      periodoYpfMes = argentinaDateKey(ultima.occurredAt).slice(0, 7);
      const periodoYpf = createMonthPeriod(periodoYpfMes);
      const limite = instantesEnHusoArgentino(periodoYpf);
      cargasYpf = await prisma.fuelLoad.findMany({
        where: { occurredAt: { gte: limite.desde, lt: limite.hasta } },
        select: { vehicleId: true, plate: true, liters: true, amountArs: true, odometerKm: true, occurredAt: true, vehicle: { select: { id: true, name: true, internalNumber: true } } }
      });
      periodoYpfLabel = mesFormatter.format(periodoYpf.from);
    }
  }
  const consumoYpf = consumoPorNave(
    cargasYpf.map((carga) => ({ ...carga, liters: Number(carga.liters), amountArs: Number(carga.amountArs) }))
  );
  const litrosYpf = consumoYpf.reduce((total, fila) => total + fila.litros, 0);
  const importeYpf = consumoYpf.reduce((total, fila) => total + fila.importeArs, 0);
  const cargas = report.expenses.filter((entry) => entry.category === "FUEL");
  const porNave = new Map<string, { nave: string; moneda: string; centavos: number }>();
  for (const carga of cargas) {
    const key = JSON.stringify([carga.vehicle?.id ?? `sin-unidad:${carga.plate}`, carga.currency]);
    // Una carga sin unidad no es «una» nave: cada patente (o DNI, si vino así) es su propio renglón.
    const sinUnidad = carga.plate ? `Sin unidad · ${carga.plate}` : "Sin nave asignada";
    const grupo = porNave.get(key) ?? { nave: carga.vehicle?.name ?? sinUnidad, moneda: carga.currency, centavos: 0 };
    grupo.centavos += carga.amountCents;
    porNave.set(key, grupo);
  }
  const totalesCombustible = [...porNave.values()].reduce<Array<{ moneda: string; centavos: number }>>((totales, grupo) => {
    const total = totales.find((item) => item.moneda === grupo.moneda);
    if (total) total.centavos += grupo.centavos;
    else totales.push({ moneda: grupo.moneda, centavos: grupo.centavos });
    return totales;
  }, []);
  const importeConMoneda = (cents: number, currency: string) =>
    new Intl.NumberFormat("es-AR", { style: "currency", currency, currencyDisplay: "code" }).format(cents / 100);

  // Sueldos del mes: lo pactado, lo pagado para el período y la base de servicio público.
  const conSueldo: PersonaConSueldo[] = personas.map((persona) => ({
    id: persona.id,
    nombre: persona.name?.trim() || persona.email,
    rol: persona.role === "SECRETARY" ? "SECRETARY" : "DRIVER",
    activo: persona.isActive,
    sueldoCents: persona.monthlySalaryCents,
    moneda: persona.salaryCurrency || "ARS"
  }));
  // Quien manejó y hoy ya no tiene rol de chofer también entra, sin sueldo de ficha.
  for (const chofer of resumenMes) {
    if (!conSueldo.some((persona) => persona.id === chofer.driverId)) {
      conSueldo.push({ id: chofer.driverId, nombre: chofer.driverName, rol: "DRIVER", activo: false, sueldoCents: null, moneda: "ARS" });
    }
  }
  // Pestaña Sueldos (8-dic): las horas salen de la Jornada, con todos los servicios (también los viajes
  // largos), y se marcan las extras. Fuera de esta pestaña la base no se muestra y no se calcula.
  const horasDelMes = seccion === "sueldos" ? await horasExtrasDelMes(mes) : null;
  if (horasDelMes) {
    const faltan = horasDelMes.choferes.map((c) => c.driverId).filter((id) => !conSueldo.some((persona) => persona.id === id));
    if (faltan.length) {
      for (const usuario of await prisma.user.findMany({ where: { id: { in: faltan } }, select: { id: true, name: true, email: true } })) {
        conSueldo.push({ id: usuario.id, nombre: usuario.name?.trim() || usuario.email, rol: "DRIVER", activo: false, sueldoCents: null, moneda: "ARS" });
      }
    }
  }
  const sueldos = sueldosDelMes(
    conSueldo,
    pagos.flatMap((pago) => pago.userId ? [{ ...pago, userId: pago.userId }] : []),
    horasDelMes
      ? horasDelMes.choferes.map((c) => ({ driverId: c.driverId, dias: c.dias, salidas: c.servicios, horas: c.horas, extras: c.extras, diasConExtras: c.diasConExtras }))
      : resumenMes.map((chofer) => ({ driverId: chofer.driverId, dias: chofer.dias.length, salidas: chofer.salidas, horas: chofer.horas })),
    adelantos.map((adelanto) => ({ userId: adelanto.driverId, amountCents: adelanto.amountCents, currency: adelanto.currency, voidedAt: adelanto.voidedAt }))
  );
  const pagosPorPersona = new Map<string, Array<(typeof pagos)[number]>>();
  for (const pago of pagos) {
    if (!pago.userId) continue;
    const lista = pagosPorPersona.get(pago.userId);
    if (lista) lista.push(pago);
    else pagosPorPersona.set(pago.userId, [pago]);
  }
  const cajaSalarial = seccion === "sueldos" ? cajaDeSueldos(report.expenses) : [];
  const totalesSueldos = totalesDeSueldos(sueldos);
  const usuariosParaPago = personas
    .filter((persona) => persona.isActive)
    .map((persona) => ({ id: persona.id, name: persona.name, email: persona.email, role: persona.role, monthlySalaryCents: persona.monthlySalaryCents }));

  const tamanoPagina = leerTamanoDePagina(params.pageSize);
  const hrefCon = (cambios: Record<string, string | undefined>, borrar: string[] = []) => {
    const query = new URLSearchParams();
    for (const [clave, valor] of Object.entries(params)) {
      if (clave === "notice" || clave === "n" || borrar.includes(clave)) continue;
      for (const item of Array.isArray(valor) ? valor : [valor]) if (item) query.append(clave, item);
    }
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor) query.set(clave, valor);
    }
    return `${BASE}?${query.toString()}`;
  };

  // Ingresos: período independiente del mes de sueldos para poder mirar una semana o un rango.
  const ordenIngresos = leerOrden<OrdenDeIngreso>(ORDEN_DE_INGRESOS, ORDEN_DE_INGRESOS_POR_DEFECTO, {
    orden: texto(params.ordenIngresos), dir: texto(params.dirIngresos)
  });
  const ingresosFiltrados = ordenarIngresos(
    filtrarIngresos(incomeReport.incomes, { q: texto(params.qIngresos), driverId: texto(params.driverId),
      servicio: texto(params.servicioIngreso), estado: texto(params.estadoIngreso) }),
    ordenIngresos
  );
  const paginaIngresos = paginar(ingresosFiltrados, leerPagina(params.pageIngresos), tamanoPagina);
  const columnasIngresos = leerColumnasDeIngresos(params.colsIngresos);
  const setColumnasIngresos = new Set<ColumnaDeIngreso>(columnasIngresos);
  const choferesDeIngresos = [...new Map(
    incomeReport.incomes
      .filter((ingreso) => ingreso.driverId)
      .map((ingreso) => [ingreso.driverId!, ingreso.driverName ?? "Chofer sin nombre"])
  ).entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  const hayIngresosSinChofer = incomeReport.incomes.some(reservaSinChofer);
  const totalesIngresos = totalsByCurrency({ ...incomeReport, incomes: ingresosFiltrados, expenses: [] });

  // Liquidaciones: el mes sigue siendo el período del sueldo; la tabla se ordena, filtra y pagina.
  const ordenLiquidaciones = leerOrden<OrdenDeLiquidacion>(ORDEN_DE_LIQUIDACIONES, ORDEN_DE_LIQUIDACIONES_POR_DEFECTO, {
    orden: texto(params.ordenSueldos), dir: texto(params.dirSueldos)
  });
  const estadosDeSueldo = Object.keys(ETIQUETA_ESTADO_SUELDO) as (keyof typeof ETIQUETA_ESTADO_SUELDO)[];
  const estadoParametro = texto(params.estadoSueldo);
  const estadoSueldo: EstadoDeSueldoFiltro = estadoParametro === "por-pagar" || (estadoParametro && Object.hasOwn(ETIQUETA_ESTADO_SUELDO, estadoParametro))
    ? (estadoParametro as Exclude<EstadoDeSueldoFiltro, "todos">)
    : "todos";
  const rolSueldo = texto(params.rolSueldo) === "DRIVER" || texto(params.rolSueldo) === "SECRETARY"
    ? texto(params.rolSueldo) as "DRIVER" | "SECRETARY"
    : "todos";
  const liquidaciones = ordenarLiquidaciones(
    filtrarLiquidaciones(sueldos, { q: texto(params.qSueldos), rol: rolSueldo, estado: estadoSueldo }),
    ordenLiquidaciones
  );
  const paginaLiquidaciones = paginar(liquidaciones, leerPagina(params.pageSueldos), tamanoPagina);
  const columnasLiquidaciones = leerColumnasDeLiquidaciones(params.colsSueldos);
  const setColumnasLiquidaciones = new Set<ColumnaDeLiquidacion>(columnasLiquidaciones);

  // Cifras por moneda: nunca se suman pesos con dólares (antes «Saldo» los mezclaba).
  const totales = totalsByCurrency(report);
  const monedas = [...new Set([...totales.map((t) => t.currency), ...totalesSueldos.map((t) => t.moneda)])];
  if (!monedas.length) monedas.push("ARS");
  const varias = monedas.length > 1;
  const cifrasDe = (moneda: string): Cifra[] => {
    const t = totales.find((total) => total.currency === moneda) ?? { incomeCents: 0, expenseCents: 0 };
    const sinSueldo = sueldos.filter(fila => fila.activo && fila.moneda === moneda && fila.estado === "sin-sueldo").length;
    const s = totalesSueldos.find((total) => total.moneda === moneda);
    const confirmadasSinCobro = report.incomes
      .filter((i) => i.currency === moneda && i.source === "reservation" && i.paymentStatus !== "APPROVED")
      .reduce((suma, i) => suma + i.amountCents, 0);
    const sufijo = varias ? ` (${moneda})` : "";
    return [
      { rotulo: `Saldo contable${sufijo}`, valor: formatCurrency(t.incomeCents - t.expenseCents, moneda), alerta: t.incomeCents < t.expenseCents, detalle: "Ingresos menos egresos del mes" },
      { rotulo: `Ingresos${sufijo}`, valor: formatCurrency(t.incomeCents, moneda), href: hrefSeccion("ingresos"),
        detalle: `Cobrado ${formatCurrency(t.incomeCents - confirmadasSinCobro, moneda)} · Confirmado sin cobro ${formatCurrency(confirmadasSinCobro, moneda)}` },
      { rotulo: `Egresos${sufijo}`, valor: formatCurrency(t.expenseCents, moneda), href: hrefSeccion("egresos") },
      {
        rotulo: s && s.personasPendientes ? `Sueldos por pagar · ${s.personasPendientes} ${s.personasPendientes === 1 ? "persona" : "personas"}${sufijo}` : `Sueldos por pagar${sufijo}`,
        valor: s && s.pendienteCents ? formatCurrency(s.pendienteCents, moneda) : sinSueldo ? "A determinar" : "Nada pendiente",
        detalle: sinSueldo ? cantidad(sinSueldo, "sueldo sin definir", "sueldos sin definir") : null,
        alerta: Boolean(s?.pendienteCents || sinSueldo),
        href: hrefSeccion("sueldos") + (s?.personasPendientes ? "&estadoSueldo=por-pagar" : sinSueldo ? "&estadoSueldo=sin-sueldo" : "")
      }
    ];
  };

  // En qué se fue la plata: los egresos por categoría, con una barra relativa a la mayor (por moneda).
  const categorias = report.expensesByCategory;
  const mayorDe = (moneda: string) => Math.max(1, ...categorias.filter((g) => g.currency === moneda).map((g) => g.amountCents));

  // Los egresos del mes ya vienen enteros (el informe los suma): se ordenan y paginan en memoria.
  const orden = leerOrden<Columna>(COLUMNAS, POR_DEFECTO, { orden: texto(params.orden), dir: texto(params.dir) });
  const soloCombustible = texto(params.gasto) === "combustible";
  // Lo cargado a mano: en un mes con reporte de YPF son 7 entre 90 filas, y para encontrar el taller
  // había que pasar páginas de combustible (8-dic). Es todo lo que no vino del reporte.
  const soloAMano = texto(params.gasto) === "a-mano";
  const aMano = report.expenses.filter((entry) => entry.source !== "ypf");
  const egresos = ordenarEnMemoria(soloCombustible ? cargas : soloAMano ? aMano : report.expenses, orden, {
    fecha: (entry) => entry.occurredAt,
    categoria: (entry) => categoriaLabel(entry.category),
    proveedor: (entry) => entry.vendor,
    // Montos de monedas distintas no se comparan: primero la moneda, después el importe.
    monto: (entry) => `${entry.currency} ${String(entry.amountCents).padStart(15, "0")}`,
    medio: (entry) => metodoLabel(entry.method),
    nave: (entry) => entry.vehicle?.name,
    persona: (entry) => entry.user?.name ?? entry.user?.email,
    nota: (entry) => entry.notes
  });
  const pagina = paginar(egresos, leerPagina(params.page), POR_PAGINA);
  // Comprobantes de los egresos visibles: la factura del taller, el ticket del peaje. Una sola consulta.
  const comprobantesPorEgreso = await comprobantesDe("ENTRY", pagina.items.map((entry) => entry.id));
  // Cuánto salió con cada medio: es lo que se cruza contra la caja y el banco. Lo que no tiene medio
  // (gasoil del reporte de YPF, sueldos, filas cargadas antes de este campo) va como «Sin especificar»
  // para que la suma de los medios cierre con el total de Egresos del mes.
  const egresosPorMedio = (() => {
    const totales = new Map<string, { label: string; cents: number; currency: string }>();
    for (const entry of report.expenses) {
      const clave = `${entry.method ?? "SIN_DATO"}|${entry.currency}`;
      const actual = totales.get(clave);
      if (actual) {
        actual.cents += entry.amountCents;
        continue;
      }
      totales.set(clave, {
        label: metodoLabel(entry.method) ?? "Sin especificar",
        cents: entry.amountCents,
        currency: entry.currency
      });
    }
    return [...totales.values()].sort((left, right) => right.cents - left.cents);
  })();
  const encabezado = (etiqueta: string, columna: Columna) => (
    <EncabezadoOrdenable etiqueta={etiqueta} columna={columna} orden={orden} base={BASE} params={params} />
  );
  const fechaSugerida = seccion === "dia" ? fechaDelDia : fechaPorDefecto(mes, hoy);
  const fichaDe = (fila: (typeof sueldos)[number]) => (fila.rol === "DRIVER" ? `/admin/choferes/${fila.userId}` : `/admin/secretarias/${fila.userId}`);
  const hrefVista = (vista: VistaDeIngresos) => hrefCon(
    {
      vista,
      ...(vista === "mes" ? { month: mes } : {}),
      ...(vista === "semana" ? { semana: periodoIngresos.semana } : {}),
      ...(vista === "dia" ? { dia: periodoIngresos.dia } : {}),
      ...(vista === "rango" ? { desde: periodoIngresos.desde, hasta: periodoIngresos.hasta } : {})
    },
    ["vista", "semana", "dia", "desde", "hasta", "pageIngresos"]
  );
  const hrefTamano = (filas: number) => hrefCon({ pageSize: String(filas) }, ["page", "pageIngresos", "pageSueldos"]);
  const encabezadoIngreso = (etiqueta: string, columna: OrdenDeIngreso) => (
    <EncabezadoOrdenable
      etiqueta={etiqueta}
      columna={columna}
      orden={ordenIngresos}
      base={BASE}
      params={params}
      clavePagina="pageIngresos"
      clavesOrden={{ orden: "ordenIngresos", dir: "dirIngresos" }}
    />
  );
  const encabezadoLiquidacion = (etiqueta: string, columna: OrdenDeLiquidacion) => (
    <EncabezadoOrdenable
      etiqueta={etiqueta}
      columna={columna}
      orden={ordenLiquidaciones}
      base={BASE}
      params={params}
      clavePagina="pageSueldos"
      clavesOrden={{ orden: "ordenSueldos", dir: "dirSueldos" }}
    />
  );


  // Resumen: lo que pide atención primero (sueldos), lo último que entró y en qué se fue la plata.
  const porPagar = sueldos.filter((fila) => fila.activo && (fila.estado === "pendiente" || fila.estado === "parcial" || fila.estado === "sin-sueldo"));
  const ultimosIngresos = [...report.incomes].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime()).slice(0, 5);
  // Los egresos del mes, ordenados por peso. El Resumen mostraba sólo barras por categoría: para saber
  // qué era cada cosa (y ver el combustible) había que ir a la tabla y filtrar (pedido del 7-dic).
  const ultimosEgresos = [...report.expenses].sort((a, b) => b.amountCents - a.amountCents).slice(0, 8);
  const ingresosSinChofer = report.incomes.filter(reservaSinChofer).length;
  const navesDeCombustible = [...porNave.values()].sort((a, b) => a.moneda.localeCompare(b.moneda) || b.centavos - a.centavos);
  const ver = (texto: string, destino: Seccion) => <Link className="cont-ver-todo" href={hrefSeccion(destino)}>{texto} →</Link>;
  const pagoDe = (fila: (typeof sueldos)[number], trigger: string, triggerClassName = "ghost-button modulo-asignar") => (
    <PagoDeSueldo action={createSalaryPaymentAction} users={usuariosParaPago} mes={mes} fecha={hoy}
      userId={fila.userId} nombre={fila.nombre} closeKey={modalKey}
      trigger={trigger} triggerClassName={triggerClassName} seccion={seccion} />
  );
  const mesConMayuscula = mesLabel.replace(/^./, (letra) => letra.toUpperCase());

  const cifrasMensuales = monedas.map(moneda => (
    <section className="cont-balance" key={moneda} aria-label={`Resumen de ${mesLabel} en ${moneda}`}>
      {cifrasDe(moneda).map((cifra, indice) => {
        const contenido = <>
          <span className="cont-balance-label"><Icono nombre={["caja", "entrada", "salida", "persona"][indice]} />{cifra.rotulo}</span>
          <strong>{cifra.valor}</strong>
          {cifra.detalle && <small>{cifra.detalle}</small>}
        </>;
        return cifra.href ? <Link key={cifra.rotulo} href={cifra.href}>{contenido}<span className="cont-balance-flecha" aria-hidden="true">↗</span></Link> :
          <div key={cifra.rotulo} className="cont-balance-saldo">{contenido}<span className="cont-balance-moneda">{moneda}</span></div>;
      })}
    </section>
  ));
  const resumen = seccion === "dia" || seccion === "resumen";
  const diaDelPeriodo = seccion === "dia" ? fechaDelDia : mes === mesDeHoy ? hoy : mesInicio;

  return (
    <AdminShell role={sessionUser.role} title={resumen ? "Contabilidad" : ETIQUETA_SECCION[seccion]} eyebrow={resumen ? "Administración" : "Contabilidad"} notice={texto(params.notice)}
      action={<div className="inline-actions cont-acceso-cajas">
        <Link className="ghost-button" href={rutaCaja + "?" + new URLSearchParams({ fecha: diaDelPeriodo, origen })}><Icono nombre="oficina" />Caja de oficina</Link>
        <Link className="ghost-button" href={`/admin/reportes?month=${mes}`}>Reporte y Excel</Link>
      </div>}>
      <NavegacionContable seccion={seccion} mes={mes} origen={origen} />
      {cerrado ? (
        <p className="cont-cerrado" role="status">
          <strong>{mesConMayuscula}</strong> está cerrado{cierre?.closedByName ? ` por ${cierre.closedByName}` : ""}. Para corregir algo de este mes hay que reabrirlo.
          {cierre?.reopenedUntil && cierre.reopenedUntil.getTime() <= Date.now()
            ? <span> La última reapertura venció el {fechaYHora(cierre.reopenedUntil)}.</span>
            : null}
        </p>
      ) : abiertoHasta ? (
        <p className="cont-cerrado cont-reabierto" role="status">
          <strong>{mesConMayuscula}</strong> está reabierto hasta el {fechaYHora(abiertoHasta)}
          {cierre?.reopenedByName ? ` por ${cierre.reopenedByName}` : ""}
          {cierre?.reopenedReason ? ` (${cierre.reopenedReason})` : ""}. Después vuelve a cerrarse solo.
        </p>
      ) : null}
      <div className="cont-periodo">
        {resumen && <nav className="cont-vistas" aria-label="Período del resumen">
          <Link className="cont-vista" data-active={seccion !== "dia"} aria-current={seccion !== "dia" ? "page" : undefined}
            href={seccion === "dia" ? hrefSeccion("resumen") : hrefSeccion(seccion)}>Mes</Link>
          <Link className="cont-vista" data-active={seccion === "dia"} aria-current={seccion === "dia" ? "page" : undefined} href={hrefDia(diaDelPeriodo)}>Día</Link>
        </nav>}
        {seccion === "dia" ? <SelectorPeriodo dia valor={fechaDelDia} base={BASE} filtros="seccion=dia"
          etiqueta={new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: "UTC" }).format(new Date(fechaDelDia))}
          anterior={hrefDia(diaVecino(fechaDelDia, -1))} siguiente={hrefDia(diaVecino(fechaDelDia, 1))}
          actual={fechaDelDia !== hoy ? hrefDia(hoy) : undefined} /> :
          <SelectorPeriodo valor={mes} etiqueta={mesConMayuscula} base={BASE} filtros={filtrosMes.toString()}
            anterior={hrefMes(mesVecino(mes, -1))} siguiente={hrefMes(mesVecino(mes, 1))}
            actual={mes !== mesDeHoy ? hrefMes(mesDeHoy) : undefined} />}
      </div>
      {muestraCifrasDelMes && (resumen ? cifrasMensuales : <details className="cont-resumen-plegado">
        <summary>Resumen financiero de {mesLabel}</summary>{cifrasMensuales}
      </details>)}
      {!soloLectura && <div className="cont-operaciones">
        <details className="cont-herramientas">
          <summary>Herramientas del mes</summary>
          <div className="inline-actions">
            <Link className="ghost-button" href="/admin/contabilidad/banco">Conciliar banco</Link>
            {/* IVA informativo: un interruptor, porque no entra en ningún total. Apagado, la pantalla es
                la de siempre; prendido, los egresos nuevos pueden discriminar IVA. */}
            <form action={setIvaInformativoAction}>
                <input type="hidden" name="volver" value={BASE + "?" + origen} />
                <input type="hidden" name="on" value={ivaActivo ? "off" : "on"} />
                <button className="ghost-button" type="submit"
                  title={ivaActivo ? "Apagar: vuelve a cargarse sin IVA discriminado (no borra lo cargado)" : "Prender: permite discriminar el IVA incluido, sólo informativo"}>
                  IVA informativo: {ivaActivo ? "sí" : "no"}
                </button>
            </form>
            {cerrado
              ? <ReabrirMes action={reabrirMesAction} mes={mes} mesLabel={mesLabel} seccion={seccion} closeKey={modalKey} />
              : <CerrarMes action={cerrarMesAction} mes={mes} mesLabel={mesLabel} seccion={seccion} closeKey={modalKey} />}
          </div>
        </details>
        <div className="inline-actions">
          {bloqueado ? null : (
            <>
              {(resumen || seccion === "egresos") && <NuevoEgreso action={createExpenseAction} vehicles={vehicles} mes={mes} fecha={fechaSugerida} mesLabel={mesLabel} closeKey={modalKey} seccion={seccion} ivaActivo={ivaActivo} />}
              {(resumen || seccion === "sueldos") && usuariosParaPago.length ? (
                <PagoDeSueldo action={createSalaryPaymentAction} users={usuariosParaPago} mes={mes} fecha={seccion === "dia" ? fechaDelDia : hoy} trigger="Pagar sueldo" triggerClassName="button" closeKey={modalKey} seccion={seccion} />
              ) : null}
            </>
          )}
        </div>
      </div>}

      {seccion === "viajes" ? (
        <ViajesEspecialesEnContabilidad mes={mes} soloLectura={bloqueado}
          anio={typeof params.anio === "string" ? params.anio : undefined}
          q={typeof params.q === "string" ? params.q : undefined}
          orden={typeof params.orden === "string" ? params.orden : undefined}
          cliente={typeof params.cliente === "string" ? params.cliente : undefined}
        />
      ) : null}

      {seccion === "dia" && reporteDelDia ? (
        <DiaDeContabilidad
          fecha={fechaDelDia}
          report={reporteDelDia}
          hrefSeccion={hrefSeccion}
          origen={origen} soloLectura={soloLectura}
        />
      ) : null}

      {seccion === "resumen" ? (
        <>
          <details className="cont-criterio"><summary>Cómo se calcula el saldo</summary><p>Los ingresos incluyen las reservas pagadas o confirmadas y los cobros de viajes especiales por fecha de pago;
            los egresos, lo cargado a mano más el combustible del reporte de YPF (incluidos los sueldos pagados en el mes).
          </p></details>
          <CobrosPorServicio ingresos={report.incomes} mes={mes} />
          <div className="cont-prioridades">
            <PendientesPorServicio soloLectura={soloLectura} periodo={period} seleccionado={texto(params.pendientes)} pagina={texto(params.paginaCobros)} />
            <EfectivoAdministrativo periodo={period} origen={origen} />
          </div>
          <div className="cont-resumen">
            <section className="plain-card admin-section cont-bloque" aria-labelledby="cont-r-sueldos">
              <header className="cont-bloque-cabeza">
                <h2 id="cont-r-sueldos">Sueldos por pagar</h2>
                {ver("Ver sueldos", "sueldos")}
              </header>
              {totalesSueldos.filter(total => total.pactadoCents || total.pagadoCents || total.adelantoCents).map((total) => (
                <div key={total.moneda} className="cont-sueldos-total">
                  <span>
                    Cubierto {formatCurrency(total.pagadoCents + total.adelantoCents, total.moneda)} de {formatCurrency(total.pactadoCents, total.moneda)}
                    {total.adelantoCents ? ` (${formatCurrency(total.adelantoCents, total.moneda)} en adelantos)` : ""}
                  </span>
                  <div className="cont-barra" aria-hidden><span style={{ width: `${total.pactadoCents ? Math.min(100, ((total.pagadoCents + total.adelantoCents) / total.pactadoCents) * 100) : 0}%` }} /></div>
                </div>
              ))}
              {porPagar.length ? (
                <ul className="cont-lista" role="list">
                  {porPagar.slice(0, 6).map((fila) => (
                    <li key={fila.userId} data-estado={fila.estado}>
                      <span className="cont-lista-quien">
                        <strong>{fila.nombre}</strong>
                        <small>{fila.rol === "DRIVER" ? "Chofer" : "Secretaria"} · {ETIQUETA_ESTADO_SUELDO[fila.estado]}</small>
                      </span>
                      {fila.estado === "sin-sueldo" ? (soloLectura ? null :
                        <Link className="cont-falta-dato" href={fichaDe(fila)}>Cargar en la ficha</Link>
                      ) : (
                        <>
                          <strong className="cont-num">{formatCurrency(fila.pendienteCents ?? 0, fila.moneda)}</strong>
                          {bloqueado ? null : pagoDe(fila, "Pagar")}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="cont-vacio">Están todos pagos para {mesLabel}.</p>
              )}
              {porPagar.length > 6 ? <p className="muted cont-mas">Y {porPagar.length - 6} más en Sueldos.</p> : null}
            </section>

            <section className="plain-card admin-section cont-bloque" aria-labelledby="cont-r-ingresos">
              <header className="cont-bloque-cabeza">
                <h2 id="cont-r-ingresos">Ingresos</h2>
                {!bloqueado && <Link className="table-link" href={hrefSeccion("viajes")}>Registrar cobro de viaje</Link>}
                {ver("Ver ingresos", "ingresos")}
              </header>
              <p className="cont-bloque-dato">
                {cantidad(report.incomes.length, "movimiento")} · {cantidad(report.incomes.filter((i) => i.source === "special-trip").length, "cobro de viaje especial", "cobros de viajes especiales")}
                {ingresosSinChofer ? <> · <span className="muted">{ingresosSinChofer} {ingresosSinChofer === 1 ? "reserva sin chofer" : "reservas sin chofer"}</span></> : null}
              </p>
              {ultimosIngresos.length ? (
                <ul className="cont-lista" role="list" aria-label="Últimos ingresos">
                  {ultimosIngresos.map((ingreso) => (
                    <li key={ingreso.id}>
                      <span className="cont-lista-fecha" title={formatDate(fechaDeIngresoEnPantalla(ingreso))}>{fechaCorta(fechaDeIngresoEnPantalla(ingreso))}</span>
                      <span className="cont-lista-quien">
                        <strong><EnlaceDeIngreso ingreso={ingreso} origen={origen} soloLectura={soloLectura}>{ingreso.tripId ? ingreso.code : rutaCorta(ingreso.routeFrom, ingreso.routeTo)}</EnlaceDeIngreso></strong>
                        <small title={ingreso.code}>{ingreso.tripId ? ingreso.routeTo : codigoCorto(ingreso.code)} · {etiquetaDeIngreso(ingreso)}</small>
                      </span>
                      <strong className="cont-num">{formatCurrency(ingreso.amountCents, ingreso.currency)}</strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="cont-vacio">Todavía no hay ingresos en {mesLabel}.</p>
              )}
            </section>

            <section className="plain-card admin-section cont-bloque cont-bloque-ancho" aria-labelledby="cont-r-egresos">
              <header className="cont-bloque-cabeza">
                <h2 id="cont-r-egresos">En qué se fueron los egresos</h2>
                {ver("Ver egresos", "egresos")}
              </header>
              <div className="cont-egresos-resumen">
                {categorias.length ? (
                  <>
                    <ul className="cont-categorias-lista" role="list">
                      {categorias.map((grupo) => (
                        <li key={`${grupo.id}-${grupo.currency}`}>
                          <span>{grupo.label}{varias ? ` (${grupo.currency})` : ""}</span>
                          <div className="cont-barra" aria-hidden><span style={{ width: `${(grupo.amountCents / mayorDe(grupo.currency)) * 100}%` }} /></div>
                          <strong>{formatCurrency(grupo.amountCents, grupo.currency)}</strong>
                        </li>
                      ))}
                    </ul>
                    {/* Los movimientos, no sólo las barras: el Resumen tenía el total por categoría y
                        para ver qué era cada gasto había que ir a la tabla y filtrar (pedido del 7-dic). */}
                    <ul className="cont-lista cont-lista-egresos" role="list" aria-label={`Egresos de ${mesLabel}`}>
                      {/* Ancho completo: en la columna de al lado las descripciones se cortaban. */}
                      {ultimosEgresos.map((egreso) => (
                        <li key={egreso.id}>
                          <span className="cont-lista-fecha" title={formatDate(egreso.occurredAt)}>{fechaCorta(egreso.occurredAt)}</span>
                          <span className="cont-lista-quien">
                            <strong>
                              {egreso.source === "ypf" ? "Combustible YPF" : egreso.vendor || categoriaLabel(egreso.category)}
                            </strong>
                            <small>
                              {egreso.source === "ypf"
                                ? [egreso.vehicle?.name, egreso.notes].filter(Boolean).join(" · ")
                                : [categoriaLabel(egreso.category), metodoLabel(egreso.method)].filter(Boolean).join(" · ")}
                            </small>
                          </span>
                          <strong className="cont-num">{formatCurrency(egreso.amountCents, egreso.currency)}</strong>
                        </li>
                      ))}
                    </ul>
                    {report.expenses.length > ultimosEgresos.length ? (
                      <p className="cont-lista-pie muted">
                        Los {ultimosEgresos.length} más grandes de {report.expenses.length}.{" "}
                        <Link href={hrefSeccion("egresos")}>Ver la tabla completa</Link>
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="cont-vacio">
                    No hay egresos cargados en {mesLabel}.
                    {cargasYpfDelMes.length === 0 ? " Tampoco hay cargas del reporte de combustible de este mes: por eso el total da cero." : null}
                  </p>
                )}
                <div className="cont-combustible" id="combustible">
                  <h3>Combustible por nave</h3>
                  {/* Si el reporte que se muestra es de otro mes, hay que decirlo arriba y no en una
                      etiqueta chica: sus millones no son parte de los egresos de este mes. */}
                  {reporteDeOtroMes(periodoYpfMes, mes) ? (
                    <p className="cont-combustible-otro-mes" role="status">
                      <strong>El último reporte es de {periodoYpfLabel}, no de {mesLabel}.</strong>{" "}
                      En {mesLabel} no hay cargas del reporte cargadas, y el total de egresos no las incluye.{" "}
                      <Link href={`${BASE}?month=${periodoYpfMes}&seccion=egresos&gasto=combustible`}>
                        Ver las cargas de {periodoYpfLabel}
                      </Link>
                    </p>
                  ) : null}
                  {consumoYpf.length ? (
                    <>
                      <p className="cont-combustible-periodo">
                        Reporte de YPF Ruta · {periodoYpfLabel} · {formatoLitros.format(litrosYpf)} L · {formatoPlata.format(importeYpf)}
                      </p>
                      <ul role="list">
                        {consumoYpf.slice(0, 6).map((fila) => (
                          <li key={fila.clave}>
                            <span>
                              {fila.nave}
                              {fila.interno ? <span className="muted"> · interno {fila.interno}</span> : null}
                            </span>
                            <span className="cont-combustible-detalle muted">
                              {formatoLitros.format(fila.litros)} L
                              {fila.km ? ` · ${formatoKm.format(fila.km)} km` : ""}
                              {fila.costoPorKm ? ` · ${formatoPlata.format(fila.costoPorKm)}/km` : ""}
                            </span>
                            <strong className="cont-num">{formatoPlata.format(fila.importeArs)}</strong>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p className="muted">Todavía no se subió ningún reporte de combustible.</p>
                  )}
                  <div className="cont-combustible-pie">
                    {consumoYpf.length ? <Link href={`${BASE}?month=${periodoYpfMes}&seccion=egresos&gasto=combustible`}>Ver en egresos</Link> : null}
                    <Link href="/admin/naves/consumos">Ver todas las cargas</Link>
                    <Link href="/admin/naves/consumos">Subir reporte de YPF</Link>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </>
      ) : null}

      {seccion === "ingresos" ? (
      <section className="plain-card admin-section cont-ingresos" id="ingresos" aria-labelledby="cont-ingresos-titulo">
        <header className="cont-seccion-cabeza">
          <div>
            <h2 id="cont-ingresos-titulo">Ingresos</h2>
            <p className="muted">
              Viajes especiales por fecha de cobro. Reservas por fecha de aprobación del pago o, si sólo están confirmadas, por fecha de creación.
            </p>
          </div>
          <div className="cont-ingresos-total">
            <span className="muted">{periodoIngresos.period.label} · {cantidad(ingresosFiltrados.length, "movimiento")}</span>
            {totalesIngresos.map((total) => (
              <strong key={total.currency}>{formatearImportes(total.currency)(total.incomeCents)} {total.currency}</strong>
            ))}
          </div>
        </header>

        <nav className="cont-vistas" aria-label="Ver ingresos por">
          {(["mes", "semana", "dia", "rango"] as const).map((vista) => (
            <Link
              key={vista}
              href={hrefVista(vista)}
              className="cont-vista"
              data-active={periodoIngresos.vista === vista ? "true" : undefined}
              aria-current={periodoIngresos.vista === vista ? "page" : undefined}
            >
              {VISTA_ETIQUETA[vista]}
            </Link>
          ))}
        </nav>

        <form className="cont-filtros" action={BASE} method="get">
          <CamposOcultos
            params={params}
            omitir={["seccion", "vista", "month", "semana", "dia", "desde", "hasta", "qIngresos", "driverId", "servicioIngreso", "estadoIngreso", "pageIngresos"]}
          />
          <input type="hidden" name="seccion" value="ingresos" />
          <input type="hidden" name="vista" value={periodoIngresos.vista} />
          {/* El mes lo elige la barra de arriba: acá no se repite el campo. */}
          <input type="hidden" name="month" value={mes} />
          <div className="cont-filtros-campos">
            {periodoIngresos.vista === "semana" ? (
              <TemporalField label="Semana de" kind="date" name="semana" defaultValue={periodoIngresos.semana} />
            ) : null}
            {periodoIngresos.vista === "dia" ? (
              <TemporalField label="Día" kind="date" name="dia" defaultValue={periodoIngresos.dia} />
            ) : null}
            {periodoIngresos.vista === "rango" ? (
              <>
                <TemporalField label="Desde" kind="date" name="desde" defaultValue={periodoIngresos.desde} />
                <TemporalField label="Hasta" kind="date" name="hasta" defaultValue={periodoIngresos.hasta} />
              </>
            ) : null}
            <label>Servicio<select name="servicioIngreso" defaultValue={texto(params.servicioIngreso) ?? ""}>
              <option value="">Todos los servicios</option>
              {Object.entries(servicios).map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
            </select></label>
            <label>Estado del ingreso<select name="estadoIngreso" defaultValue={texto(params.estadoIngreso) ?? ""}>
              <option value="">Todos los estados</option>
              {Object.entries(estadosDeIngreso).map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
            </select></label>
            <label>Buscar<input type="search" name="qIngresos" defaultValue={texto(params.qIngresos)} placeholder="Código, chofer o ruta" /></label>
            <label>Chofer
              <select name="driverId" defaultValue={texto(params.driverId) ?? ""}>
                <option value="">Todos</option>
                {choferesDeIngresos.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
                {hayIngresosSinChofer ? <option value="sin-chofer">Reservas sin chofer</option> : null}
              </select>
            </label>
          </div>
          <div className="cont-filtros-acciones">
            <button className="button" type="submit">Aplicar</button>
            <Link className="ghost-button" href={hrefSeccion("ingresos")}>Limpiar</Link>
          </div>
        </form>

        <details className="cont-columnas">
          <summary>Columnas</summary>
          <form action={BASE} method="get" className="cont-columnas-form">
            <CamposOcultos params={params} omitir={["seccion", "colsIngresos", "pageIngresos"]} />
            <input type="hidden" name="seccion" value="ingresos" />
            <div className="cont-columnas-lista">
              {COLUMNAS_DE_INGRESOS.map((columna) => (
                <label key={columna.id}>
                  <input type="checkbox" name="colsIngresos" value={columna.id} defaultChecked={setColumnasIngresos.has(columna.id)} />
                  {columna.etiqueta}
                </label>
              ))}
            </div>
            <button className="ghost-button" type="submit">Aplicar columnas</button>
          </form>
        </details>

        <div className="cont-tabla-scroll">
          <table className="data-table cont-tabla cont-tabla-ingresos">
            <thead>
              <tr>
                {setColumnasIngresos.has("fecha") ? encabezadoIngreso("Fecha", "fecha") : null}
                {setColumnasIngresos.has("reserva") ? encabezadoIngreso("Reserva o cliente", "reserva") : null}
                {setColumnasIngresos.has("ruta") ? encabezadoIngreso("Ruta", "ruta") : null}
                {setColumnasIngresos.has("chofer") ? encabezadoIngreso("Chofer", "chofer") : null}
                {setColumnasIngresos.has("nave") ? encabezadoIngreso("Nave", "nave") : null}
                {setColumnasIngresos.has("estado") ? encabezadoIngreso("Estado", "estado") : null}
                {setColumnasIngresos.has("monto") ? encabezadoIngreso("Monto", "monto") : null}
              </tr>
            </thead>
            <tbody><FilasContinuas pagina={paginaIngresos.page}>
              {paginaIngresos.items.map((ingreso) => (
                <tr key={ingreso.id}>
                  {setColumnasIngresos.has("fecha") ? <td data-label="Fecha" className="cont-c-fecha" title={formatDate(fechaDeIngresoEnPantalla(ingreso))}>{fechaCorta(fechaDeIngresoEnPantalla(ingreso))}</td> : null}
                  {setColumnasIngresos.has("reserva") ? <td data-label="Reserva o cliente" className="cont-c-reserva"><span className="cont-codigo" title={ingreso.code}><EnlaceDeIngreso ingreso={ingreso} origen={origen} soloLectura={soloLectura}>{ingreso.tripId ? ingreso.code : codigoCorto(ingreso.code)}</EnlaceDeIngreso></span></td> : null}
                  {setColumnasIngresos.has("ruta") ? <td data-label="Ruta" className="cont-c-ruta" title={ingreso.routeLabel}>{rutaCorta(ingreso.routeFrom, ingreso.routeTo)}</td> : null}
                  {setColumnasIngresos.has("chofer") ? (
                    <td data-label="Chofer" className="cont-c-chofer">
                      {ingreso.driverId ? (soloLectura ? ingreso.driverName ?? "Chofer sin nombre" : <Link href={`/admin/choferes/${ingreso.driverId}`}>{ingreso.driverName ?? "Chofer sin nombre"}</Link>) : <span className="muted">{reservaSinChofer(ingreso) ? "Sin chofer" : "Sin individualizar"}</span>}
                    </td>
                  ) : null}
                  {setColumnasIngresos.has("nave") ? (
                    <td data-label="Nave" className="cont-c-nave">{ingreso.vehicleId === "sin-nave" ? <span className="muted">—</span> : ingreso.vehicleName}</td>
                  ) : null}
                  {setColumnasIngresos.has("estado") ? <td data-label="Estado" className="cont-c-estado"><span className="cont-estado" data-ingreso={ingreso.status === "CANCELLED" ? "cancelada" : ingreso.paymentStatus === "APPROVED" ? "pagada" : "confirmada"}>{etiquetaDeIngreso(ingreso)}</span></td> : null}
                  {setColumnasIngresos.has("monto") ? <td data-label="Monto" className="cont-monto cont-c-monto">{formatCurrency(ingreso.amountCents, ingreso.currency)}</td> : null}
                </tr>
              ))}
              {!paginaIngresos.items.length ? (
                <tr><td className="muted" colSpan={Math.max(1, columnasIngresos.length)}>No hay ingresos para este período.</td></tr>
              ) : null}
            </FilasContinuas></tbody>
          </table>
        </div>
        <Paginador
          page={paginaIngresos.page}
          totalPages={paginaIngresos.totalPages}
          total={paginaIngresos.total}
          desde={paginaIngresos.desde}
          hasta={paginaIngresos.hasta}
          hrefPagina={(numero) => hrefDePagina(BASE, params, numero, "pageIngresos")}
          etiqueta="ingresos"
          pageSize={tamanoPagina}
          tamanos={TAMANOS_DE_PAGINA}
          hrefTamano={hrefTamano}
        />
      </section>
      ) : null}

      {seccion === "sueldos" ? (
      <section className="plain-card admin-section cont-sueldos" id="sueldos" aria-labelledby="cont-sueldos-titulo">
        <h2 id="cont-sueldos-titulo">Sueldos de {mesLabel}</h2>
        {!soloLectura && <RecorridoSueldos mes={mes} />}
        <header className="cont-seccion-cabeza">
          <div>
            <h3>Pagos y adelantos del período</h3>
            <p className="muted">
              Lo pactado es el sueldo mensual de la ficha; lo pagado, los pagos con período {mesLabel}, aunque se hayan hecho
              después; los adelantos, la plata que ya se le entregó y se descuenta de ese sueldo. Días, servicios y horas salen
              de todos los servicios del mes (también los viajes especiales); son extras las horas por encima de{" "}
              {horasDelMes?.config.umbralDiario ?? 8} h en un día.
            </p>
            {horasDelMes && !horasDelMes.config.criterio ? (
              <p className="cont-aviso-horas" role="note">
                <strong>Criterio provisorio:</strong> todavía no está definido cómo se cuentan los viajes largos. Mientras tanto
                cuentan de punta a punta (noche incluida).
              </p>
            ) : null}
            {!soloLectura && horasDelMes ? (
              <ConfigurarHorasExtras action={saveHorasExtrasAction} config={horasDelMes.config} closeKey={modalKey}
                volver={`/admin/contabilidad?seccion=sueldos&month=${mes}`} />
            ) : null}
          </div>
          {totalesSueldos.map((total) => (
            <div key={total.moneda} className="cont-sueldos-total">
              <span>
                Cubierto {formatCurrency(total.pagadoCents + total.adelantoCents, total.moneda)} de {formatCurrency(total.pactadoCents, total.moneda)}
                {total.adelantoCents ? ` (${formatCurrency(total.adelantoCents, total.moneda)} en adelantos)` : ""}
              </span>
              <div className="cont-barra" aria-hidden><span style={{ width: `${total.pactadoCents ? Math.min(100, ((total.pagadoCents + total.adelantoCents) / total.pactadoCents) * 100) : 0}%` }} /></div>
            </div>
          ))}
        </header>

        <div className="cont-bloque">
          <strong>Salida de caja por sueldos en {mesLabel}</strong>
          {cajaSalarial.length ? cajaSalarial.map(([moneda, caja]) => (
            <p key={moneda}>{formatCurrency(caja.pagos, moneda)} en pagos · {formatCurrency(caja.adelantos, moneda)} en adelantos</p>
          )) : <p>En este mes no se registraron pagos de sueldo ni adelantos por fecha de salida.</p>}
          <p className="muted">
            En el Excel, «Pagos por período» detalla los pagos y adelantos de {mesLabel}.
            La hoja «Sueldos» muestra los pagos que salieron de caja durante ese mes.{" "}
            <a className="cont-ver-todo" href={`/admin/reportes/export?month=${mes}`} download>Descargar Excel del mes</a>
          </p>
        </div>

        <form className="cont-filtros cont-filtros-sueldos" action={BASE} method="get">
          <CamposOcultos params={params} omitir={["seccion", "month", "qSueldos", "rolSueldo", "estadoSueldo", "pageSueldos"]} />
          <input type="hidden" name="seccion" value="sueldos" />
          <input type="hidden" name="month" value={mes} />
          <div className="cont-filtros-campos">
            <label>Buscar<input type="search" name="qSueldos" defaultValue={texto(params.qSueldos)} placeholder="Nombre" /></label>
            <label>Rol
              <select name="rolSueldo" defaultValue={rolSueldo}>
                <option value="todos">Todos</option>
                <option value="DRIVER">Choferes</option>
                <option value="SECRETARY">Secretarias</option>
              </select>
            </label>
            <label>Estado
              <select name="estadoSueldo" defaultValue={estadoSueldo}>
                <option value="todos">Todos</option>
                <option value="por-pagar">Con saldo por pagar</option>
                {estadosDeSueldo.map((estado) => <option key={estado} value={estado}>{ETIQUETA_ESTADO_SUELDO[estado]}</option>)}
              </select>
            </label>
          </div>
          <div className="cont-filtros-acciones">
            <button className="button" type="submit">Aplicar</button>
            <Link className="ghost-button" href={hrefSeccion("sueldos")}>Limpiar</Link>
          </div>
        </form>

        <details className="cont-columnas">
          <summary>Columnas</summary>
          <form action={BASE} method="get" className="cont-columnas-form">
            <CamposOcultos params={params} omitir={["seccion", "colsSueldos", "pageSueldos"]} />
            <input type="hidden" name="seccion" value="sueldos" />
            <div className="cont-columnas-lista">
              {COLUMNAS_DE_LIQUIDACIONES.map((columna) => (
                <label key={columna.id}>
                  <input type="checkbox" name="colsSueldos" value={columna.id} defaultChecked={setColumnasLiquidaciones.has(columna.id)} />
                  {columna.etiqueta}
                </label>
              ))}
            </div>
            <button className="ghost-button" type="submit">Aplicar columnas</button>
          </form>
        </details>

        {liquidaciones.length ? (
          <div className="cont-tabla-scroll">
            <table className="data-table embedded-table cont-sueldos-tabla cont-liquidaciones-tabla">
              <thead>
                <tr>
                  {setColumnasLiquidaciones.has("persona") ? encabezadoLiquidacion("Persona", "persona") : null}
                  {setColumnasLiquidaciones.has("dias") ? encabezadoLiquidacion("Días", "dias") : null}
                  {setColumnasLiquidaciones.has("salidas") ? encabezadoLiquidacion("Servicios", "salidas") : null}
                  {setColumnasLiquidaciones.has("horas") ? encabezadoLiquidacion("Horas", "horas") : null}
                  {setColumnasLiquidaciones.has("extras") ? encabezadoLiquidacion("Extras", "extras") : null}
                  {setColumnasLiquidaciones.has("sueldo") ? encabezadoLiquidacion("Sueldo", "sueldo") : null}
                  {setColumnasLiquidaciones.has("pagado") ? encabezadoLiquidacion("Pagado", "pagado") : null}
                  {setColumnasLiquidaciones.has("adelantos") ? encabezadoLiquidacion("Adelantos", "adelantos") : null}
                  {setColumnasLiquidaciones.has("falta") ? encabezadoLiquidacion("Falta", "falta") : null}
                  {setColumnasLiquidaciones.has("estado") ? encabezadoLiquidacion("Estado", "estado") : null}
                  <th scope="col"><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody><FilasContinuas pagina={paginaLiquidaciones.page}>
                {paginaLiquidaciones.items.map((fila) => (
                  <tr key={fila.userId} data-estado={fila.estado}>
                    {setColumnasLiquidaciones.has("persona") ? (
                      <td data-label="Persona">
                        {soloLectura ? fila.nombre : <Link href={fila.rol === "DRIVER" ? `/admin/contabilidad/choferes?chofer=${fila.userId}&month=${mes}` : fichaDe(fila)}>{fila.nombre}</Link>}
                        <small>{fila.rol === "DRIVER" ? "Chofer" : "Secretaria"}{fila.activo ? "" : " · inactivo"}</small>
                      </td>
                    ) : null}
                    {setColumnasLiquidaciones.has("dias") ? (
                      <td data-label="Días" className="cont-num">{fila.base ? <strong>{fila.base.dias}</strong> : <span className="muted">—</span>}</td>
                    ) : null}
                    {setColumnasLiquidaciones.has("salidas") ? (
                      <td data-label="Servicios" className="cont-num">{fila.base ? fila.base.salidas : <span className="muted">—</span>}</td>
                    ) : null}
                    {setColumnasLiquidaciones.has("horas") ? (
                      <td data-label="Horas" className="cont-num">
                        {fila.base ? formatoHoras(fila.base.horas) : <span className="muted">—</span>}
                        {fila.base && !setColumnasLiquidaciones.has("dias") && !setColumnasLiquidaciones.has("salidas") && fila.base.dias ? (
                          <small>{fila.base.dias} {fila.base.dias === 1 ? "día" : "días"} · {fila.base.salidas} {fila.base.salidas === 1 ? "servicio" : "servicios"}</small>
                        ) : null}
                      </td>
                    ) : null}
                    {setColumnasLiquidaciones.has("extras") ? (
                      <td data-label="Extras" className="cont-num">
                        {fila.base?.extras ? (
                          <>
                            <strong>{formatoHoras(fila.base.extras)}</strong>
                            <small>{fila.base.diasConExtras} {fila.base.diasConExtras === 1 ? "día" : "días"}</small>
                            {(() => {
                              const plata = horasDelMes ? plataDeExtras(fila.base.extras, fila.sueldoCents, horasDelMes.config) : null;
                              return plata ? <small className="cont-extras-plata">{formatCurrency(plata, fila.moneda)}<br />a liquidar</small> : null;
                            })()}
                          </>
                        ) : <span className="muted">—</span>}
                      </td>
                    ) : null}
                    {setColumnasLiquidaciones.has("sueldo") ? (
<td data-label="Sueldo" className="cont-num">
                        <div className="cont-sueldo-celda">
                          <span>{fila.sueldoCents ? formatCurrency(fila.sueldoCents, fila.moneda) : <span className="muted">sin sueldo</span>}</span>
                          {soloLectura ? null : (
                            <EditarSueldo action={updateSalaryAction} mes={mes} mesLabel={mesLabel} closeKey={modalKey} seccion={seccion}
                              persona={{ id: fila.userId, nombre: fila.nombre, sueldoCents: fila.sueldoCents, moneda: fila.moneda }} />
                          )}
                        </div>
                      </td>
                    ) : null}
                    {setColumnasLiquidaciones.has("pagado") ? (
                      <td data-label="Pagado" className="cont-num">
                        {pagosPorPersona.has(fila.userId) ? (
                          <details className="cont-adelantos">
                            <summary>{fila.pagadoCents ? formatCurrency(fila.pagadoCents, fila.moneda) : "Pagos en otra moneda"}</summary>
                            <ul>
                              {pagosPorPersona.get(fila.userId)?.map((pago) => (
                                <li key={pago.id}>{formatDate(pago.occurredAt)} · {formatCurrency(pago.amountCents, pago.currency)}</li>
                              ))}
                            </ul>
                          </details>
                        ) : "—"}
                        {fila.pagosEnOtraMoneda.map((otro) => <small key={otro.currency}>+ {formatCurrency(otro.amountCents, otro.currency)} en otra moneda</small>)}
                      </td>
                    ) : null}
                    {setColumnasLiquidaciones.has("adelantos") ? (

                      <td data-label="Adelantos" className="cont-num cont-adelantos-celda">
                        {(fila.adelantoCents || (adelantosPorPersona.get(fila.userId) ?? []).length > 0) ? (
                          <details className="cont-adelantos">
                            <summary>
                              {fila.adelantoCents ? formatCurrency(fila.adelantoCents, fila.moneda) : "otra moneda"}
                              {" · "}{(adelantosPorPersona.get(fila.userId) ?? []).length}
                              {" "}{(adelantosPorPersona.get(fila.userId) ?? []).length === 1 ? "adelanto" : "adelantos"}
                            </summary>
                            <ul>
                              {(adelantosPorPersona.get(fila.userId) ?? []).map((adelanto) => {
                                const fecha = fechaCorta(adelanto.occurredAt);
                                const cerrado = Boolean(adelanto.settledAt);
                                return (
                                  <li key={adelanto.id}>
                                    <span className="cont-adelanto-dato">
                                      {fecha} · {formatCurrency(adelanto.amountCents, adelanto.currency)} · {adelanto.method ? EXPENSE_METHOD_LABELS[adelanto.method as keyof typeof EXPENSE_METHOD_LABELS] ?? adelanto.method : "sin medio"}
                                      {cerrado ? (
                                        <small> · ya descontado del sueldo</small>
                                      ) : adelanto.appliedCents > 0 ? (
                                        <small>
                                          {" "}· aplicado {formatCurrency(adelanto.appliedCents, adelanto.currency)} · quedan{" "}
                                          {formatCurrency(adelanto.amountCents - adelanto.appliedCents, adelanto.currency)}
                                        </small>
                                      ) : null}
                                    </span>
                                    {cerrado || soloLectura ? null : (
                                      <span className="inline-actions">
                                        <EditarAdelanto action={updateAdvanceAction} mes={mes} seccion={seccion} closeKey={modalKey}
                                          adelanto={{ id: adelanto.id, driverId: adelanto.driverId, nombre: fila.nombre, amountCents: adelanto.amountCents, occurredAt: adelanto.occurredAt.toISOString().slice(0, 10), method: adelanto.method, notes: adelanto.notes }} />
                                        <AnularAdelanto action={voidAdvanceAction} mes={mes} seccion={seccion} closeKey={modalKey}
                                          adelanto={{ id: adelanto.id, nombre: fila.nombre, amountCents: adelanto.amountCents, moneda: adelanto.currency }} />
                                      </span>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          </details>
                        ) : "—"}
                      </td>
                    ) : null}
                    {setColumnasLiquidaciones.has("falta") ? (
                      <td data-label="Falta" className="cont-num"><strong>{fila.pendienteCents ? formatCurrency(fila.pendienteCents, fila.moneda) : fila.pendienteCents === 0 ? "—" : "?"}</strong></td>
                    ) : null}
                    {setColumnasLiquidaciones.has("estado") ? (
                      <td data-label="Estado"><span className="cont-estado" data-estado={fila.estado}>{ETIQUETA_ESTADO_SUELDO[fila.estado]}</span></td>
                    ) : null}
                    <td className="cont-accion">
                      <div className="inline-actions">
                        {bloqueado ? null : fila.activo ? pagoDe(fila, fila.estado === "pagado" || fila.estado === "de-mas" ? "Otro pago" : "Pagar") : null}
                        {!bloqueado && fila.activo && fila.rol === "DRIVER" ? (
                          <AdelantoDeChofer action={createAdvanceAction} persona={{ id: fila.userId, nombre: fila.nombre }}
                            mes={mes} mesLabel={mesLabel} fecha={fechaSugerida} closeKey={modalKey} seccion={seccion} />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </FilasContinuas></tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No hay choferes ni secretarias que coincidan con el filtro. Probá limpiar la búsqueda o cargar una ficha.</p>
        )}
        <Paginador
          page={paginaLiquidaciones.page}
          totalPages={paginaLiquidaciones.totalPages}
          total={paginaLiquidaciones.total}
          desde={paginaLiquidaciones.desde}
          hasta={paginaLiquidaciones.hasta}
          hrefPagina={(numero) => hrefDePagina(BASE, params, numero, "pageSueldos")}
          etiqueta="liquidaciones"
          pageSize={tamanoPagina}
          tamanos={TAMANOS_DE_PAGINA}
          hrefTamano={hrefTamano}
        />
      </section>
      ) : null}

      {seccion === "concesiones" ? (
        <Concesiones
          mes={mes} mesLabel={mesLabel} bloqueado={bloqueado} acuerdos={acuerdos}
          delMes={concesiones(serviciosDelRango.filter(s => s.serviceDate >= period.from))}
          concesiones={concesiones(serviciosDelRango)}
          rangoLabel={`${etiquetaDeMes(mesesRecurrentes[0] ?? mes)} – ${etiquetaDeMes(mes)}`}
          hrefServicio={(concesion) =>
            `/admin/escolares?${new URLSearchParams({ fecha: concesion.ultimoServicio.toISOString().slice(0, 10), tipo: concesion.tipoCrudo })}`}
        />
      ) : null}

      {seccion === "egresos" ? (
      <section className="plain-card admin-section" id="egresos" aria-labelledby="cont-egresos-titulo">
        <header className="cont-seccion-cabeza">
          <div>
            <h2 id="cont-egresos-titulo">{soloCombustible ? "Combustible" : soloAMano ? "Egresos cargados a mano" : "Egresos"} de {mesLabel}</h2>
            <p className="muted">{egresos.length} {egresos.length === 1 ? "movimiento" : "movimientos"}</p>
            <p className="muted">
              El combustible del reporte de YPF entra solo, con su fecha. Cargá a mano sólo lo que no venga del reporte.
            </p>
            {bloqueado ? null : (
            <form action={importarReporteYpfAction} className="cont-importar-ypf">
              <label>
                Reporte de YPF (.xlsx)
                <input
                  name="archivo"
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  required
                />
              </label>
              <button type="submit" className="ghost-button">Importar reporte</button>
              <small className="muted">
                El mismo archivo que en Naves → Consumos. Si ya se subió, no se duplica.
              </small>
            </form>
            )}
            {egresosPorMedio.length ? (
              <p className="muted cont-por-medio">
                {egresosPorMedio.map((total) => `${total.label}: ${formatCurrency(total.cents, total.currency)}`).join(" · ")}
              </p>
            ) : null}
          </div>
          <ChipsDeFiltro
            etiqueta="Tipo de egreso"
            actual={porProveedor ? "proveedores" : soloCombustible ? "combustible" : soloAMano ? "a-mano" : "todos"}
            filtros={[
              { id: "todos", etiqueta: "Todos", cuenta: report.expenses.length, href: hrefSeccion("egresos") },
              { id: "a-mano", etiqueta: "Cargados a mano", cuenta: aMano.length, href: `${hrefSeccion("egresos")}&gasto=a-mano` },
              { id: "combustible", etiqueta: "Combustible", cuenta: cargas.length, href: `${hrefSeccion("egresos")}&gasto=combustible` },
              // Antes era la pestaña «Recurrentes»: no es otro tipo de gasto, son estos mismos agrupados
              // por proveedor en doce meses (11-dic).
              { id: "proveedores", etiqueta: "Por proveedor (12 meses)", cuenta: recurrentes.length, href: `${hrefSeccion("egresos")}&gasto=proveedores` }
            ]}
          />
        </header>
        {porProveedor ? (
          <Recurrentes
            recurrentes={recurrentes}
            meses={mesesRecurrentes}
            mesActual={mes}
            rangoLabel={`${etiquetaDeMes(mesesRecurrentes[0] ?? mes)} – ${etiquetaDeMes(mes)}`}
            hrefExport={`/admin/reportes/export?from=${fechaIso(desdeRecurrentes)}&to=${fechaIso(hastaRecurrentes)}`}
            ivaActivo={ivaActivo}
            mesFuturo={mesFuturo}
          />
        ) : (<>
        {/* Lo que se paga todos los meses y todavía no tiene carga en este (antes, pestaña «Recurrentes»). */}
        {faltanCargar.length && !soloCombustible ? (
          <div className="rec-alerta cont-faltan" role="status">
            <strong>Falta cargar en {mesLabel}:</strong>{" "}
            {faltanCargar.slice(0, 6).map((grupo, indice) => (
              <span key={grupo.key}>
                {indice ? ", " : ""}{grupo.vendor} ({formatCurrency(grupo.ultimoCents, grupo.currency)} la última vez)
              </span>
            ))}
            {faltanCargar.length > 6 ? <span> y {faltanCargar.length - 6} más</span> : null}.{" "}
            <Link href={`${hrefSeccion("egresos")}&gasto=proveedores`}>Ver por proveedor</Link>
          </div>
        ) : null}
        {soloCombustible ? (
          <div className="cont-combustible cont-combustible-barra">
            <div>
              <h3>Por nave</h3>
              {navesDeCombustible.length ? (
                <ul role="list">
                  {navesDeCombustible.map((grupo, indice) => (
                    <li key={`${grupo.nave}-${grupo.moneda}-${indice}`}>
                      <span>{grupo.nave}</span>
                      <strong className="cont-num">{importeConMoneda(grupo.centavos, grupo.moneda)}</strong>
                    </li>
                  ))}
                </ul>
              ) : <p className="muted">Sin cargas de combustible en {mesLabel}.</p>}
            </div>
            <div className="cont-combustible-pie">
              {totalesCombustible.map((total) => (
                <strong key={total.moneda} className="cont-importe-combustible">{importeConMoneda(total.centavos, total.moneda)}</strong>
              ))}
              {bloqueado ? null : (
                <NuevoEgreso combustible action={createExpenseAction} vehicles={vehicles} mes={mes} fecha={fechaSugerida} mesLabel={mesLabel} closeKey={modalKey} seccion={seccion} />
              )}
            </div>
          </div>
        ) : null}
        <div className="cont-tabla-scroll">
          <table className="data-table embedded-table cont-tabla-egresos">
            <thead>
              <tr>
                {encabezado("Fecha", "fecha")}
                {encabezado("Categoría", "categoria")}
                {encabezado("Proveedor", "proveedor")}
                {encabezado("Monto", "monto")}
                {encabezado("Medio", "medio")}
                {encabezado("Nave", "nave")}
                {encabezado("Persona", "persona")}
                {encabezado("Nota", "nota")}
                {ivaActivo ? <th scope="col">IVA</th> : null}
                <th scope="col">Acciones</th>
              </tr>
            </thead>
            <tbody><FilasContinuas pagina={pagina.page}>
              {pagina.items.map((entry) => (
                <tr key={entry.id}>
                  <td data-label="Fecha" className="cont-c-fecha" title={formatDate(entry.occurredAt)}>{fechaCorta(entry.occurredAt)}</td>
                  <td data-label="Categoría" className="cont-c-categoria">
                    {categoriaLabel(entry.category)}
                    {entry.source === "ypf" ? <small className="muted"> · reporte YPF</small> : null}
                    {entry.salaryPeriod ? <small className="muted"> · período {entry.salaryPeriod.split("-").reverse().join("/")}</small> : null}
                  </td>
                  <td data-label="Proveedor" className="cont-c-proveedor">{entry.vendor ?? <span className="muted">—</span>}</td>
                  <td data-label="Monto" className="cont-num cont-c-monto">{entry.category === "FUEL" ? importeConMoneda(entry.amountCents, entry.currency) : formatCurrency(entry.amountCents, entry.currency)}</td>
                  <td data-label="Medio" className="cont-c-medio">{metodoLabel(entry.method) ?? <span className="muted">—</span>}</td>
                  <td data-label="Nave" className="cont-c-nave">
                    {entry.vehicle?.name ?? (entry.plate ? <span className="muted">Sin unidad · {entry.plate}</span> : <span className="muted">—</span>)}
                  </td>
                  <td data-label="Persona" className="cont-c-persona">{entry.user?.name ?? entry.user?.email ?? <span className="muted">—</span>}</td>
                  <td data-label="Nota" className="cont-c-nota">{entry.notes ?? <span className="muted">—</span>}</td>
                  {ivaActivo ? (
                    <td data-label="IVA" className="cont-num" title={entry.ivaRate ? `IVA incluido al ${entry.ivaRate}%` : "Sin IVA discriminado"}>
                      {entry.ivaCents ? formatCurrency(entry.ivaCents, entry.currency) : <span className="muted">—</span>}
                    </td>
                  ) : null}
                  <td data-label="Acciones" className="cont-c-acciones">
                    <ComprobantesDeMovimiento target="ENTRY" targetId={entry.id}
                      comprobantes={comprobantesPorEgreso.get(entry.id) ?? []}
                      volver={hrefSeccion(seccion as Seccion)} soloLectura={soloLectura} />
                    {bloqueado || entry.source === "ypf" || entry.category === "DRIVER_ADVANCE" ? (
                      <span className="muted" title={entry.source === "ypf" ? "El combustible sale del reporte de YPF: se corrige volviendo a subirlo" : "El adelanto se carga y se corrige desde Sueldos"}>—</span>
                    ) : (
                      <div className="inline-actions">
                        <EditarEgreso action={updateExpenseAction} vehicles={vehicles} mes={mes} mesLabel={mesLabel}
                          closeKey={modalKey} seccion={seccion} egreso={egresoEditable(entry)} ivaActivo={ivaActivo} />
                        <AnularEgreso action={voidExpenseAction} egreso={egresoEditable(entry)} mes={mes}
                          seccion={seccion} closeKey={modalKey} />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {egresos.length === 0 ? (
                <tr>
                  <td colSpan={ivaActivo ? 10 : 9}>
                    Todavía no hay {soloCombustible ? "gastos de combustible" : soloAMano ? "egresos cargados a mano" : "egresos"} en {mesLabel}.
                    {soloAMano && report.expenses.length ? <> El combustible del reporte de YPF está en <Link href={hrefSeccion("egresos")}>Todos</Link>.</> : null}
                  </td>
                </tr>
              ) : null}
            </FilasContinuas></tbody>
          </table>
        </div>
        <Paginador {...pagina} hrefPagina={(n) => hrefDePagina(BASE, params, n)} etiqueta="egresos" />
        {anulados.length ? (
          <details className="cont-anulados">
            <summary>{anulados.length} {anulados.length === 1 ? "egreso anulado" : "egresos anulados"} en {mesLabel} · no suman en los totales</summary>
            <ul role="list">
              {anulados.map((entry) => (
                <li key={entry.id}>
                  <span className="cont-lista-fecha">{fechaCorta(entry.occurredAt)}</span>
                  <span className="cont-lista-quien">
                    <strong>{entry.vendor?.trim() || categoriaLabel(entry.category)}</strong>
                    <small>
                      {categoriaLabel(entry.category)}
                      {entry.vehicle?.name ? ` · ${entry.vehicle.name}` : ""}
                      {entry.voidedReason ? ` · anulado: ${entry.voidedReason}` : ""}
                    </small>
                  </span>
                  <strong className="cont-num">{formatCurrency(entry.amountCents, entry.currency)}</strong>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        </>)}
      </section>
      ) : null}
    </AdminShell>
  );
}