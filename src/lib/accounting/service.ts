import { saldoSalarial } from "./saldo-salarial";
import { cobrosDeViajes } from "./cobros-de-viajes";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { diffRecords } from "@/lib/audit/diff";
import { recordAudit, type AuditActor } from "@/lib/audit/record";
import { assertMesAbierto, estaCerrado, mesDeFecha, nombreDelMes } from "./cierre";
import { esAlícuotaValida, ivaDeImporte } from "./iva-tasas";
import { cargasAEgresos, instantesEnHusoArgentino } from "./fuel";
import { createMonthPeriod, createRangePeriod, enHoraArgentina, isWithinPeriod } from "./period";
import {
  ACCOUNTING_CATEGORIES,
  ACCOUNTING_CATEGORY_LABELS,
  EXPENSE_CATEGORIES,
  EXPENSE_METHODS,
  type AccountingCategory,
  type AccountingEntryInput,
  type AccountingExpenseRecord,
  type AccountingGroup,
  type AccountingIncomeItem,
  type AccountingPeriod,
  type AccountingReport,
  type AccountingReservationRecord,
  type ExpenseMethod
} from "./types";

export { createMonthPeriod, createRangePeriod };

const SALARY_CATEGORIES = new Set<AccountingCategory>(["SECRETARY_SALARY", "DRIVER_SALARY"]);

function isAccountingCategory(value: string): value is AccountingCategory {
  return ACCOUNTING_CATEGORIES.includes(value as AccountingCategory);
}

function isExpenseMethod(value: string): value is ExpenseMethod {
  return (EXPENSE_METHODS as readonly string[]).includes(value);
}

/** Techo de `amountCents`, que es INTEGER en Postgres: más que esto no entra en la columna. */
const MAX_AMOUNT_CENTS = 2_147_483_647;

/**
 * Con qué separador escribió el monto quien lo cargó. En Argentina el punto es de miles y la coma,
 * decimal, pero también se tipea «85000.50» con punto decimal: si el punto no cierra como grupo de
 * miles (`1.500` sí, `85000.50` no), es decimal. Antes cualquier punto se borraba y «85000.50» se
 * guardaba como $8.500.050.
 */
function separadorDecimal(texto: string): "," | "." | null {
  const ultimaComa = texto.lastIndexOf(",");
  const ultimoPunto = texto.lastIndexOf(".");
  if (ultimaComa >= 0 && ultimoPunto >= 0) return ultimaComa > ultimoPunto ? "," : ".";
  if (ultimaComa >= 0) return ",";
  if (ultimoPunto >= 0) return /^\d{1,3}(\.\d{3})+$/.test(texto) ? null : ".";
  return null;
}

function parseCurrencyToCents(value: string) {
  const limpio = value.replace(/[\s$]/g, "").trim();

  if (!limpio) throw new Error("Ingresa un monto mayor a cero.");
  if (!/^\d[\d.,]*$/.test(limpio)) throw new Error("Poné el monto sólo con números: 85000 o 85.000,50.");

  const separador = separadorDecimal(limpio);
  const normalizado = separador === ","
    ? limpio.replace(/\./g, "").replace(",", ".")
    : separador === "."
      ? limpio.replace(/,/g, "")
      : limpio.replace(/[.,]/g, "");
  const amount = Number(normalizado);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Ingresa un monto mayor a cero.");
  }

  const cents = Math.round(amount * 100);

  if (cents > MAX_AMOUNT_CENTS) {
    throw new Error(`El importe máximo por movimiento es $21.474.836,47: revisá si es un error de tipeo.`);
  }

  return cents;
}

function parseDate(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);

  if (!value || Number.isNaN(date.getTime())) {
    throw new Error("Ingresa una fecha valida.");
  }

  return date;
}

function formatPerson(user: AccountingExpenseRecord["user"]) {
  return user?.name || user?.email || "Sin usuario";
}

function groupAdd(
  groups: Map<string, AccountingGroup>,
  id: string,
  label: string,
  amountCents: number,
  currency: string
) {
  // La clave incluye la moneda: nunca se suman pesos con dólares.
  const moneda = currency || "ARS";
  const clave = `${id}\u001f${moneda}`;
  const current = groups.get(clave);

  if (current) {
    current.amountCents += amountCents;
    return;
  }

  groups.set(clave, { id, label, amountCents, currency: moneda });
}

function sortedGroups(groups: Map<string, AccountingGroup>) {
  return Array.from(groups.values()).sort((left, right) => {
    if (right.amountCents !== left.amountCents) {
      return right.amountCents - left.amountCents;
    }

    return left.label.localeCompare(right.label, "es");
  });
}

export function reservationToIncome(reservation: AccountingReservationRecord) {
  const approvedPayment = reservation.payment?.status === "APPROVED" ? reservation.payment : null;
  const isConfirmed = reservation.status === "CONFIRMED";

  const amountCents = approvedPayment?.amountCents ?? reservation.totalCents;
  if (amountCents === 0 || (!approvedPayment && !isConfirmed)) {
    return null;
  }

  const routeFrom = reservation.schedule?.route.from ?? reservation.route?.from ?? "Ruta";
  const routeTo = reservation.schedule?.route.to ?? reservation.route?.to ?? "sin datos";
  const driver = reservation.schedule?.driver ?? null;

  return {
    id: reservation.id,
    source: "reservation" as const,
    code: reservation.code,
    scheduleId: reservation.schedule?.id,
    departureAt: reservation.schedule?.departureAt,
    // Mismo criterio que Pendientes de cobro para las reservas históricas.
    bookingMode: reservation.airportDetails || reservation.bookingMode === "AIRPORT" ? "AIRPORT"
      : reservation.chapelcoDetails ? "CHAPELCO" : reservation.bookingMode,
    shortCode: reservation.shortCode,
    passengerName: reservation.passenger && `${reservation.passenger.firstName} ${reservation.passenger.lastName}`.trim(),
    description: `${reservation.code} · ${routeFrom} a ${routeTo}`,
    amountCents,
    currency: approvedPayment?.currency ?? reservation.currency,
    occurredAt: approvedPayment ? approvedPayment.approvedAt ?? approvedPayment.updatedAt : reservation.createdAt,
    vehicleId: reservation.schedule?.vehicle?.id ?? "sin-nave",
    vehicleName: reservation.schedule?.vehicle?.name ?? "Sin nave asignada",
    driverId: driver?.id ?? null,
    driverName: driver ? driver.name?.trim() || driver.email : null,
    routeLabel: `${routeFrom} a ${routeTo}`,
    routeFrom,
    routeTo,
    status: reservation.status,
    paymentStatus: reservation.payment?.status ?? null,
    method: approvedPayment?.method ?? null
  };
}

export function buildAccountingReport(input: {
  reservations: AccountingReservationRecord[];
  tripPayments?: AccountingIncomeItem[];
  excursionPayments?: AccountingIncomeItem[];
  expenses: AccountingExpenseRecord[];
  period?: AccountingPeriod;
}): AccountingReport {
  const period = input.period;
  // La reserva es un instante: se corta con el calendario argentino, igual que la vista Día.
  const periodoDeReservas = period ? enHoraArgentina(period) : undefined;
  const incomes: AccountingIncomeItem[] = input.reservations
    .map(reservationToIncome)
    .filter((income): income is NonNullable<ReturnType<typeof reservationToIncome>> => {
      return Boolean(income && (!periodoDeReservas || isWithinPeriod(income.occurredAt, periodoDeReservas)));
    });

  for (const payment of input.tripPayments ?? []) {
    if (!period || isWithinPeriod(payment.occurredAt, period)) incomes.push(payment);
  }

  for (const payment of input.excursionPayments ?? []) {
    if (!periodoDeReservas || isWithinPeriod(payment.occurredAt, periodoDeReservas)) incomes.push(payment);
  }

  // Un egreso anulado no suma nunca, aunque venga en la lista: la consulta ya los excluye, pero el
  // armador es el que hace las cuentas y no puede depender de que el que llama se acuerde.
  const vigentes = input.expenses.filter((entry) => !entry.voidedAt);
  const expenses = period
    ? vigentes.filter((entry) => isWithinPeriod(entry.occurredAt, period))
    : vigentes;

  const incomeByVehicle = new Map<string, AccountingGroup>();
  const expensesByVehicle = new Map<string, AccountingGroup>();
  const expensesByCategory = new Map<string, AccountingGroup>();
  const salariesByPerson = new Map<string, AccountingGroup>();

  let incomeCents = 0;
  let expenseCents = 0;

  for (const income of incomes) {
    incomeCents += income.amountCents;
    groupAdd(incomeByVehicle, income.vehicleId, income.vehicleName, income.amountCents, income.currency);
  }

  for (const expense of expenses) {
    expenseCents += expense.amountCents;

    if (expense.vehicle) {
      groupAdd(expensesByVehicle, expense.vehicle.id, expense.vehicle.name, expense.amountCents, expense.currency);
    }

    const category = isAccountingCategory(expense.category) ? expense.category : "OTHER";
    groupAdd(expensesByCategory, category, ACCOUNTING_CATEGORY_LABELS[category], expense.amountCents, expense.currency);

    if (SALARY_CATEGORIES.has(category) && expense.user) {
      groupAdd(salariesByPerson, expense.user.id, formatPerson(expense.user), expense.amountCents, expense.currency);
    }
  }

  return {
    incomes,
    expenses,
    totals: {
      incomeCents,
      expenseCents,
      balanceCents: incomeCents - expenseCents
    },
    incomeByVehicle: sortedGroups(incomeByVehicle),
    expensesByVehicle: sortedGroups(expensesByVehicle),
    expensesByCategory: sortedGroups(expensesByCategory),
    salariesByPerson: sortedGroups(salariesByPerson)
  };
}

/**
 * De dónde viene la carga, y por lo tanto qué categorías son válidas: un egreso suelto no puede
 * crearse como sueldo ni como adelanto. Esas dos tienen su propio flujo —que registra el pago contra
 * el saldo del mes o descuenta el adelanto— y antes la única barrera era el `<select>` de la pantalla:
 * un POST armado a mano creaba un «adelanto» desde Egresos, sin chofer ni descuento.
 */
export type OrigenDeCarga = "egreso" | "adelanto" | "sueldo";

function categoriaPermitida(category: string, origen: OrigenDeCarga) {
  if (origen === "adelanto") return category === "DRIVER_ADVANCE";
  if (origen === "sueldo") return SALARY_CATEGORIES.has(category as AccountingCategory);
  return (EXPENSE_CATEGORIES as readonly string[]).includes(category);
}

export function parseAccountingEntryInput(input: {
  category?: string;
  amount?: string;
  occurredAt?: string;
  vehicleId?: string;
  userId?: string;
  salaryPeriod?: string;
  vendor?: string;
  method?: string;
  notes?: string;
  ivaRate?: string;
}, origen: OrigenDeCarga = "egreso"): AccountingEntryInput {
  const category = input.category?.trim() ?? "";

  if (!isAccountingCategory(category)) {
    throw new Error("Elegí una categoria valida.");
  }

  if (!categoriaPermitida(category, origen)) {
    if (origen === "egreso") {
      throw new Error("Los sueldos y los adelantos se cargan desde Sueldos, no desde Egresos.");
    }
    throw new Error("Esa categoría no corresponde a este formulario.");
  }

  const metodo = input.method?.trim() ?? "";

  if (metodo && !isExpenseMethod(metodo)) {
    throw new Error("Elegí con qué se pagó: efectivo, transferencia, tarjeta u otro.");
  }

  const parsed: AccountingEntryInput = {
    category,
    amountCents: parseCurrencyToCents(input.amount ?? ""),
    currency: "ARS",
    occurredAt: parseDate(input.occurredAt ?? ""),
    vehicleId: input.vehicleId?.trim() || undefined,
    userId: input.userId?.trim() || undefined,
    salaryPeriod: input.salaryPeriod?.trim() || undefined,
    // 120 caracteres es lo que entra en una celda sin cortar el nombre del taller o la aseguradora.
    vendor: input.vendor?.trim().slice(0, 120) || undefined,
    method: metodo ? (metodo as ExpenseMethod) : undefined,
    notes: input.notes?.trim() || undefined
  };

  // IVA informativo: si viene la alícuota, se guarda con el importe ya calculado. Sin alícuota (o con
  // «0») el egreso queda igual que antes: sin IVA discriminado.
  const alicuota = input.ivaRate?.trim();
  if (alicuota && alicuota !== "0") {
    if (!esAlícuotaValida(alicuota)) {
      throw new Error("Elegí la alícuota de IVA: 21%, 10,5% o 27%.");
    }
    parsed.ivaRate = alicuota;
    parsed.ivaCents = ivaDeImporte(parsed.amountCents, alicuota);
  }

  if (SALARY_CATEGORIES.has(category)) {
    if (!parsed.userId) {
      throw new Error("Elegí a quien se le paga el sueldo.");
    }

    if (!parsed.salaryPeriod || !/^\d{4}-\d{2}$/.test(parsed.salaryPeriod)) {
      throw new Error("Elegí el periodo del sueldo.");
    }
  }

  return parsed;
}

/** Los campos del egreso que se auditan: los mismos que muestra y edita el formulario. */
function camposDelEgreso(entry: {
  category: string;
  amountCents: number;
  currency: string;
  occurredAt: Date;
  vehicleId: string | null;
  userId: string | null;
  salaryPeriod: string | null;
  vendor: string | null;
  method: string | null;
  notes: string | null;
}) {
  return {
    category: entry.category,
    amountCents: entry.amountCents,
    currency: entry.currency,
    occurredAt: entry.occurredAt,
    vehicleId: entry.vehicleId,
    userId: entry.userId,
    salaryPeriod: entry.salaryPeriod,
    vendor: entry.vendor,
    method: entry.method,
    notes: entry.notes
  };
}

const etiquetaDeCategoria = (category: string) =>
  ACCOUNTING_CATEGORY_LABELS[category as AccountingCategory] ?? category;

export async function createAccountingEntry(
  input: AccountingEntryInput, actor?: AuditActor | null, transaction?: Prisma.TransactionClient
) {
  if (transaction) return insertAccountingEntry(transaction, input, actor);
  return prisma.$transaction((tx) => insertAccountingEntry(tx, input, actor));
}

async function insertAccountingEntry(tx: Prisma.TransactionClient, input: AccountingEntryInput, actor?: AuditActor | null) {
  await assertMesAbierto(input.occurredAt, tx);
  const entry = await tx.accountingEntry.create({ data: input });
  await recordAudit(tx, {
    actor,
    action: "CREATE",
    entity: "ACCOUNTING_ENTRY",
    entityId: entry.id,
    entityLabel: etiquetaDeCategoria(entry.category),
    summary: SALARY_CATEGORIES.has(entry.category as AccountingCategory) ? "Pago de sueldo registrado." : "Egreso registrado.",
    changes: diffRecords(null, camposDelEgreso(entry))
  });
  return entry;
}

/**
 * Corregir un egreso cargado (6-dic): el importe mal tipeado, la fecha, el taller o el medio de pago.
 * Se audita con el antes y el después, y un egreso anulado no se puede editar: primero se restaura.
 */
export async function updateAccountingEntry(id: string, input: AccountingEntryInput, actor?: AuditActor | null) {
  return prisma.$transaction(async (tx) => {
    await assertMesAbierto(input.occurredAt, tx);
    const antes = await tx.accountingEntry.findUnique({ where: { id } });
    if (!antes) throw new Error("Ese egreso ya no existe.");
    if (antes.voidedAt) throw new Error("Ese egreso está anulado: no se puede editar.");
    // Cambiarle la categoría a un sueldo lo convierte en un gasto: deja de descontar del saldo del mes
    // y el sueldo vuelve a figurar como pendiente (#645). Se anula y se vuelve a cargar.
    if (SALARY_CATEGORIES.has(antes.category as AccountingCategory) && input.category !== antes.category) {
      throw new Error("Un pago de sueldo no se cambia de categoría: anulalo y volvé a cargarlo.");
    }
    if (mesDeFecha(antes.occurredAt) !== mesDeFecha(input.occurredAt)) await assertMesAbierto(antes.occurredAt, tx);
    const entry = await tx.accountingEntry.update({ where: { id }, data: { ...input, currency: antes.currency } });
    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "ACCOUNTING_ENTRY",
      entityId: id,
      entityLabel: etiquetaDeCategoria(entry.category),
      summary: "Egreso corregido.",
      changes: diffRecords(camposDelEgreso(antes), camposDelEgreso(entry))
    });
    return entry;
  });
}

/** Chequeo de mes cerrado con la transacción abierta: el cierre y el egreso van juntos o no van. */
async function mesCerradoEnTransaccion(
  tx: { accountingPeriodClose: { findUnique: (args: { where: { period: string } }) => Promise<{ closedAt: Date; reopenedAt: Date | null } | null> } },
  fecha: Date
) {
  const cierre = await tx.accountingPeriodClose.findUnique({ where: { period: mesDeFecha(fecha) } });
  return estaCerrado(cierre);
}

export type DriverAdvanceInput = {
  driverId: string;
  amountCents: number;
  currency: string;
  occurredAt: Date;
  method: string | null;
  notes: string | null;
};

/**
 * Adelanto a un chofer (6-dic): plata que se le entrega antes de la liquidación. Se registra como
 * egreso real del mes (categoría `DRIVER_ADVANCE`, con `userId` del chofer) y además en
 * `DriverAdvance`, que es lo que después se descuenta del sueldo. Sin la segunda parte, el mismo
 * adelanto se le pagaría dos veces: una al darlo y otra al liquidar el mes sin descontar.
 */
export async function createDriverAdvance(input: DriverAdvanceInput, actor?: AuditActor | null) {
  if (!Number.isFinite(input.amountCents) || input.amountCents <= 0) {
    throw new Error("El adelanto tiene que ser mayor a cero.");
  }
  await assertMesAbierto(input.occurredAt);
  return prisma.$transaction(async (tx) => {
    const entry = await tx.accountingEntry.create({
      data: {
        category: "DRIVER_ADVANCE",
        amountCents: input.amountCents,
        currency: input.currency,
        occurredAt: input.occurredAt,
        userId: input.driverId,
        method: input.method,
        notes: input.notes
      }
    });
    const advance = await tx.driverAdvance.create({
      data: {
        driverId: input.driverId,
        amountCents: input.amountCents,
        currency: input.currency,
        occurredAt: input.occurredAt,
        method: input.method,
        notes: input.notes,
        entryId: entry.id
      }
    });
    await recordAudit(tx, {
      actor,
      action: "CREATE",
      entity: "ACCOUNTING_ENTRY",
      entityId: entry.id,
      entityLabel: etiquetaDeCategoria("DRIVER_ADVANCE"),
      summary: "Adelanto a chofer registrado.",
      changes: diffRecords(null, { ...camposDelEgreso(entry), adelantoId: advance.id })
    });
    return { entry, advance };
  });
}

/**
 * Reparto de un pago entre los adelantos pendientes, en orden de entrega (FIFO).
 *
 * Es puro a propósito: la plata se reparte acá y se escribe en la base después, así el reparto se
 * puede probar sin Postgres. Nunca aplica más de lo que falta de cada adelanto ni más que el importe
 * del pago: si el sueldo no alcanza a cubrir todo, el resto queda pendiente (issue #607).
 */
export function repartirAdelantos(
  adelantos: Array<{ id: string; amountCents: number; appliedCents: number }>,
  montoCents: number
): Array<{ id: string; aplicarCents: number; quedaPendienteCents: number; completo: boolean }> {
  let resto = Math.max(0, Math.trunc(montoCents));
  return adelantos.map((adelanto) => {
    const falta = Math.max(0, adelanto.amountCents - adelanto.appliedCents);
    const aplicarCents = Math.min(falta, resto);
    resto -= aplicarCents;
    const quedaPendienteCents = falta - aplicarCents;
    return { id: adelanto.id, aplicarCents, quedaPendienteCents, completo: quedaPendienteCents === 0 };
  });
}

type AdelantoPendiente = { id: string; amountCents: number; appliedCents: number };

/**
 * Aplica un pago de sueldo a los adelantos **de esa persona, de esa moneda y de ese mes**, por
 * importe. Antes se marcaban todos los adelantos del mes como descontados sin mirar moneda ni
 * monto, y un adelanto en dólares desaparecía al pagar en pesos (#607).
 *
 * Un adelanto queda `settledAt` sólo cuando se aplicó entero: si el sueldo no alcanza, el saldo
 * sigue pendiente para el mes siguiente.
 */
export async function aplicarAdelantosAlPago(
  tx: Prisma.TransactionClient,
  entrada: { driverId: string; currency: string; salaryPeriod: string; montoCents: number }
): Promise<{ adelantos: number; aplicadoCents: number }> {
  const [anio, numero] = entrada.salaryPeriod.split("-").map(Number);
  if (!anio || !numero || entrada.montoCents <= 0) return { adelantos: 0, aplicadoCents: 0 };

  const desde = new Date(Date.UTC(anio, numero - 1, 1));
  const hasta = new Date(Date.UTC(anio, numero, 1));
  const pendientes = await tx.driverAdvance.findMany({
    where: {
      driverId: entrada.driverId,
      currency: entrada.currency,
      voidedAt: null,
      settledAt: null,
      occurredAt: { gte: desde, lt: hasta }
    },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    select: { id: true, amountCents: true, appliedCents: true }
  }) as AdelantoPendiente[];

  const reparto = repartirAdelantos(pendientes, entrada.montoCents);
  const ahora = new Date();
  let adelantos = 0;
  let aplicadoCents = 0;

  for (const fila of reparto) {
    if (fila.aplicarCents <= 0) continue;
    const adelanto = pendientes.find((p) => p.id === fila.id);
    if (!adelanto) continue;
    await tx.driverAdvance.update({
      where: { id: fila.id },
      data: {
        appliedCents: adelanto.appliedCents + fila.aplicarCents,
        ...(fila.completo ? { settledAt: ahora, settledPeriod: entrada.salaryPeriod } : {})
      }
    });
    adelantos += 1;
    aplicadoCents += fila.aplicarCents;
  }

  return { adelantos, aplicadoCents };
}

/**
 * Pago de sueldo + aplicación de adelantos, **en una sola transacción** (#607): antes eran dos
 * operaciones y un fallo en el medio dejaba el pago registrado sin descontar el adelanto —o al
 * revés—, que es exactamente cómo se paga dos veces.
 */
export async function registrarPagoDeSueldo(input: AccountingEntryInput, actor?: AuditActor | null,
  revision?: { version: string; aceptaExcedente: boolean }) {
  await assertMesAbierto(input.occurredAt);
  return prisma.$transaction(async (tx) => {
    let moneda = input.currency;
    if (revision) {
      const saldo = await saldoSalarial(input.userId ?? "", input.salaryPeriod ?? "", tx);
      if (!saldo.activo || saldo.version !== revision.version) throw new Error("El saldo cambió. Actualizá el saldo antes de guardar.");
      if (saldo.pendiente !== null && input.amountCents > saldo.pendiente && !(revision.aceptaExcedente && input.notes)) {
        throw new Error("Revisá el excedente e indicá el motivo del pago.");
      }
      moneda = saldo.moneda;
    }
    const entry = await tx.accountingEntry.create({ data: { ...input, currency: moneda } });
    await recordAudit(tx, {
      actor,
      action: "CREATE",
      entity: "ACCOUNTING_ENTRY",
      entityId: entry.id,
      entityLabel: etiquetaDeCategoria(entry.category),
      summary: "Pago de sueldo registrado.",
      changes: diffRecords(null, camposDelEgreso(entry))
    });

    const aplicado = entry.userId && entry.salaryPeriod
      ? await aplicarAdelantosAlPago(tx, {
          driverId: entry.userId,
          currency: entry.currency,
          salaryPeriod: entry.salaryPeriod,
          montoCents: entry.amountCents
        })
      : { adelantos: 0, aplicadoCents: 0 };

    return { entry, ...aplicado };
  }, { isolationLevel: "Serializable" });
}


/**
 * Corregir un adelanto (7-dic): el importe mal tipeado, la fecha o el medio. Se mueven juntos el egreso
 * —la plata que salió— y el registro del adelanto —lo que se descuenta del sueldo—, y queda auditado.
 * Un adelanto ya descontado no se edita: eso cambiaría una liquidación cerrada.
 */
export async function updateDriverAdvance(id: string, input: DriverAdvanceInput, actor?: AuditActor | null) {
  if (!Number.isFinite(input.amountCents) || input.amountCents <= 0) {
    throw new Error("El adelanto tiene que ser mayor a cero.");
  }
  return prisma.$transaction(async (tx) => {
    const antes = await tx.driverAdvance.findUnique({ where: { id }, include: { entry: true } });
    if (!antes) throw new Error("Ese adelanto ya no existe.");
    if (antes.voidedAt) throw new Error("Ese adelanto está anulado: no se puede corregir.");
    if (antes.settledAt) {
      throw new Error(`Ese adelanto ya se descontó del sueldo de ${antes.settledPeriod ?? "ese mes"}: no se edita una liquidación cerrada.`);
    }
    // Corregir el importe o la fecha mueve totales: el mes de destino y el de origen tienen que estar
    // abiertos, igual que en cualquier egreso (#645).
    await assertMesAbierto(input.occurredAt, tx);
    if (mesDeFecha(antes.occurredAt) !== mesDeFecha(input.occurredAt)) await assertMesAbierto(antes.occurredAt, tx);
    const entry = await tx.accountingEntry.update({
      where: { id: antes.entryId },
      data: {
        amountCents: input.amountCents,
        currency: input.currency,
        occurredAt: input.occurredAt,
        method: input.method,
        notes: input.notes
      }
    });
    const advance = await tx.driverAdvance.update({
      where: { id },
      data: {
        amountCents: input.amountCents,
        currency: input.currency,
        occurredAt: input.occurredAt,
        method: input.method,
        notes: input.notes
      }
    });
    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "ACCOUNTING_ENTRY",
      entityId: entry.id,
      entityLabel: etiquetaDeCategoria("DRIVER_ADVANCE"),
      summary: "Adelanto corregido.",
      changes: diffRecords(camposDelEgreso(antes.entry), camposDelEgreso(entry))
    });
    return { entry, advance };
  });
}

/**
 * Anular un adelanto: sale de los totales y deja de descontarse del sueldo, con su motivo. Si ya se
 * descontó, la plata ya se movió en una liquidación: hay que corregir el pago del sueldo, no borrar
 * el rastro del adelanto.
 */
export async function voidDriverAdvance(id: string, razon: string, actor?: AuditActor | null) {
  const motivo = razon.trim().slice(0, 120);
  if (motivo.length < 3) throw new Error("Contá por qué se anula (al menos 3 letras).");
  return prisma.$transaction(async (tx) => {
    const antes = await tx.driverAdvance.findUnique({ where: { id }, include: { entry: true } });
    if (!antes) throw new Error("Ese adelanto ya no existe.");
    if (antes.voidedAt) throw new Error("Ese adelanto ya estaba anulado.");
    if (antes.settledAt) {
      throw new Error(`Ese adelanto ya se descontó del sueldo de ${antes.settledPeriod ?? "ese mes"}: para corregirlo hay que tocar el pago del sueldo.`);
    }
    // Anular mueve el total del mes en que se cargó (#645).
    await assertMesAbierto(antes.occurredAt, tx);
    const ahora = new Date();
    const entry = await tx.accountingEntry.update({
      where: { id: antes.entryId },
      data: { voidedAt: ahora, voidedReason: motivo }
    });
    const advance = await tx.driverAdvance.update({
      where: { id },
      data: { voidedAt: ahora, voidedReason: motivo }
    });
    await recordAudit(tx, {
      actor,
      action: "CANCEL",
      entity: "ACCOUNTING_ENTRY",
      entityId: entry.id,
      entityLabel: etiquetaDeCategoria("DRIVER_ADVANCE"),
      summary: `Adelanto anulado: ${motivo}`,
      changes: diffRecords(camposDelEgreso(antes.entry), camposDelEgreso(entry))
    });
    return { entry, advance };
  });
}

/**
 * Sueldo pactado de una persona (7-dic): se carga desde Contabilidad, en la fila de Sueldos, sin ir a
 * Usuarios. Es el número contra el que se mide lo pagado y lo adelantado, así que cada cambio queda
 * auditado con el antes y el después.
 */
export async function updateUserSalary(userId: string, amount: string, currency: string, actor?: AuditActor | null) {
  const user = await prisma.user.findFirst({
    where: { id: userId, role: { in: ["DRIVER", "SECRETARY"] } },
    select: { id: true, name: true, monthlySalaryCents: true, salaryCurrency: true }
  });
  if (!user) throw new Error("Esa persona no es chofer ni secretaria: no tiene sueldo mensual.");

  const limpio = amount.trim();
  const amountCents = limpio === "" ? null : parseCurrencyToCents(limpio);
  if (amountCents !== null && (!Number.isFinite(amountCents) || amountCents <= 0)) {
    throw new Error("Poné un sueldo mayor a cero, o dejalo vacío para sacarle el sueldo.");
  }
  const moneda = currency === "USD" ? "USD" : "ARS";

  return prisma.$transaction(async (tx) => {
    const after = await tx.user.update({
      where: { id: user.id },
      data: { monthlySalaryCents: amountCents, salaryCurrency: moneda }
    });
    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "USER",
      entityId: user.id,
      entityLabel: user.name,
      summary: amountCents === null ? "Sueldo quitado desde Contabilidad." : "Sueldo actualizado desde Contabilidad.",
      changes: diffRecords(
        { monthlySalaryCents: user.monthlySalaryCents, salaryCurrency: user.salaryCurrency },
        { monthlySalaryCents: after.monthlySalaryCents, salaryCurrency: after.salaryCurrency }
      )
    });
    return after;
  });
}

/**
 * Anular: el gasto sale de los totales pero queda la fila con su motivo. Borrarla perdería el rastro
 * de una plata que sí salió de la cuenta, y el contador no podría explicar el hueco.
 */
export async function voidAccountingEntry(id: string, razon: string, actor?: AuditActor | null) {
  const motivo = razon.trim().slice(0, 120);
  if (motivo.length < 3) throw new Error("Contá por qué se anula (al menos 3 letras).");
  return prisma.$transaction(async (tx) => {
    const antes = await tx.accountingEntry.findUnique({ where: { id } });
    if (!antes) throw new Error("Ese egreso ya no existe.");
    if (await mesCerradoEnTransaccion(tx, antes.occurredAt)) {
      throw new Error(`${nombreDelMes(mesDeFecha(antes.occurredAt))} está cerrado: no se anula un egreso de un mes cerrado.`);
    }
    if (antes.voidedAt) throw new Error("Ese egreso ya estaba anulado.");
    const entry = await tx.accountingEntry.update({ where: { id }, data: { voidedAt: new Date(), voidedReason: motivo } });
    await recordAudit(tx, {
      actor,
      action: "CANCEL",
      entity: "ACCOUNTING_ENTRY",
      entityId: id,
      entityLabel: etiquetaDeCategoria(entry.category),
      summary: `Egreso anulado: ${motivo}`,
      changes: diffRecords(camposDelEgreso(antes), camposDelEgreso(entry))
    });
    return entry;
  });
}

export async function getAccountingReport(options: {
  period: AccountingPeriod;
  vehicleId?: string;
  cashView?: "summary" | "detail";
}) {
  // Las cargas de YPF y las reservas (instantes reales) se consultan en hora argentina; los egresos y
  // los cobros de viajes especiales son fechas sin hora y van con el mes tal cual.
  const limiteCombustible = instantesEnHusoArgentino(options.period);
  const limiteReservas = enHoraArgentina(options.period);
  const [tripPayments, excursions, reservations, expenses, combustible] = await Promise.all([
    cobrosDeViajes(options.period, options.vehicleId),
    options.vehicleId ? [] : prisma.excursionBooking.findMany({
      where: { paidAt: { gte: limiteReservas.from, lt: limiteReservas.to } },
      select: { id: true, excursionId: true, code: true, shortCode: true, status: true, departureAt: true, paidAt: true,
        paidAmountCents: true, paidCurrency: true, paymentMethod: true, excursion: { select: { name: true } } }
    }),
    prisma.reservation.findMany({
      // Sólo las del período, con la misma fecha que usa reservationToIncome: la aprobación del pago
      // o, si se confirmó sin pago aprobado, la creación. Antes traía todas las reservas confirmadas
      // de la historia y filtraba acá: crece con cada temporada. El filtro de buildAccountingReport sigue.
      where: {
        OR: [
          {
            payment: {
              status: "APPROVED",
              OR: [
                { approvedAt: { gte: limiteReservas.from, lt: limiteReservas.to } },
                { approvedAt: null, updatedAt: { gte: limiteReservas.from, lt: limiteReservas.to } }
              ]
            }
          },
          {
            status: "CONFIRMED",
            createdAt: { gte: limiteReservas.from, lt: limiteReservas.to },
            OR: [{ payment: { is: null } }, { payment: { status: { not: "APPROVED" } } }]
          }
        ],
        ...(options.vehicleId ? { schedule: { vehicleId: options.vehicleId } } : {})
      },
      include: {
        airportDetails: Boolean(options.cashView) && { select: { id: true } },
        chapelcoDetails: Boolean(options.cashView) && { select: { id: true } },
        passenger: options.cashView === "detail" && { select: { firstName: true, lastName: true } },
        payment: {
          select: {
            status: true,
            approvedAt: true,
            updatedAt: true,
            currency: true,
            amountCents: true,
            method: true
          }
        },
        route: {
          select: {
            from: true,
            to: true
          }
        },
        schedule: {
          include: {
            vehicle: {
              select: {
                id: true,
                name: true
              }
            },
            route: {
              select: {
                from: true,
                to: true
              }
            },
            driver: {
              select: {
                id: true,
                name: true,
                email: true
              }
            }
          }
        }
      }
    }),
    prisma.accountingEntry.findMany({
      where: {
        occurredAt: {
          gte: options.period.from,
          lt: options.period.to
        },
        // Los anulados quedan en la base pero no son parte de la plata del período.
        voidedAt: null,
        ...(options.vehicleId ? { vehicleId: options.vehicleId } : {})
      },
      orderBy: {
        occurredAt: "desc"
      },
      include: {
        vehicle: {
          select: {
            id: true,
            name: true
          }
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        }
      }
    }),
    // El gasoil del reporte de YPF entra como egreso del período: Contabilidad, Reportes y el Excel
    // salen del mismo informe, así que el total cierra en las tres superficies. No se copia a
    // `AccountingEntry` (la próxima importación del mismo reporte lo volvería a sumar). El rango se
    // consulta en hora argentina: la carga de las 22:30 del último día es de ese mes en el calendario
    // del cliente aunque su instante ya caiga en el siguiente.
    prisma.fuelLoad.findMany({
      where: {
        occurredAt: {
          gte: limiteCombustible.desde,
          lt: limiteCombustible.hasta
        },
        ...(options.vehicleId ? { vehicleId: options.vehicleId } : {})
      },
      orderBy: {
        occurredAt: "desc"
      },
      select: {
        id: true,
        vehicleId: true,
        plate: true,
        occurredAt: true,
        station: true,
        liters: true,
        amountArs: true,
        driverName: true,
        vehicle: {
          select: {
            id: true,
            name: true
          }
        }
      }
    })
  ]);

  const excursionPayments: AccountingIncomeItem[] = excursions.flatMap(venta => {
    if (!venta.paidAt || !venta.paidCurrency || !venta.paidAmountCents) return [];
    const name = venta.excursion.name;
    return [{
      id: venta.id, source: "excursion", excursionId: venta.excursionId, code: venta.code, shortCode: venta.shortCode,
      description: `${venta.shortCode} · ${name}`, routeFrom: "Excursión", routeTo: name, routeLabel: name,
      amountCents: venta.paidAmountCents, currency: venta.paidCurrency, occurredAt: venta.paidAt, departureAt: venta.departureAt,
      vehicleId: "sin-nave", vehicleName: "Sin nave asignada", driverId: null, driverName: null,
      status: venta.status, paymentStatus: "APPROVED", method: venta.paymentMethod
    }];
  });
  return buildAccountingReport({
    reservations, tripPayments, excursionPayments,
    expenses: [...expenses, ...cargasAEgresos(combustible)],
    period: options.period
  });
}
