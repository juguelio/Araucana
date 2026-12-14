export const ACCOUNTING_CATEGORIES = [
  "SECRETARY_SALARY",
  "DRIVER_SALARY",
  /// Adelanto a un chofer: lo crea el módulo de Sueldos, no el formulario de egresos.
  "DRIVER_ADVANCE",
  "REPAIR",
  "FUEL",
  "INSURANCE",
  "TOLL",
  "CLEANING",
  "OTHER"
] as const;

export type AccountingCategory = (typeof ACCOUNTING_CATEGORIES)[number];

export const ACCOUNTING_CATEGORY_LABELS: Record<AccountingCategory, string> = {
  SECRETARY_SALARY: "Sueldo secretaria",
  DRIVER_SALARY: "Sueldo chofer",
  /// No se carga como egreso suelto: nace del módulo de adelantos y se descuenta del sueldo del mes.
  DRIVER_ADVANCE: "Adelanto a chofer",
  REPAIR: "Arreglo",
  FUEL: "Combustible",
  INSURANCE: "Seguro",
  TOLL: "Peaje",
  CLEANING: "Limpieza",
  OTHER: "Otros"
};

export const EXPENSE_CATEGORIES = [
  "REPAIR",
  "FUEL",
  "INSURANCE",
  "TOLL",
  "CLEANING",
  "OTHER"
] as const satisfies AccountingCategory[];

/**
 * Con qué se pagó un egreso cargado a mano. Es un dato contable, no una nota: sin esto no se puede
 * decir cuánta plata salió en efectivo (la que después se rinde a la caja) ni cruzarla con el banco.
 */
export const EXPENSE_METHODS = ["CASH", "TRANSFER", "CARD", "OTHER"] as const;

export type ExpenseMethod = (typeof EXPENSE_METHODS)[number];

export const EXPENSE_METHOD_LABELS: Record<ExpenseMethod, string> = {
  CASH: "Efectivo",
  TRANSFER: "Transferencia",
  CARD: "Tarjeta",
  OTHER: "Otro"
};

export type AccountingPeriod = {
  from: Date;
  to: Date;
  label: string;
};

export type AccountingReservationRecord = {
  id: string;
  code: string;
  shortCode?: string;
  bookingMode?: string;
  airportDetails?: { id: string } | null;
  chapelcoDetails?: { id: string } | null;
  passenger?: { firstName: string; lastName: string };
  status: string;
  totalCents: number;
  currency: string;
  createdAt: Date;
  payment: {
    status: string;
    approvedAt: Date | null;
    updatedAt: Date;
    amountCents: number;
    currency: string;
    /** CASH / TRANSFER / CARD / OTHER, tal como se registró el cobro. */
    method?: string | null;
  } | null;
  route?: {
    from: string;
    to: string;
  } | null;
  schedule: {
    id: string;
    departureAt?: Date;
    vehicle: {
      id: string;
      name: string;
    } | null;
    route: {
      from: string;
      to: string;
    };
    driver?: {
      id: string;
      name: string | null;
      email: string;
    } | null;
  } | null;
};

export type AccountingExpenseRecord = {
  id: string;
  category: string;
  amountCents: number;
  currency: string;
  occurredAt: Date;
  salaryPeriod: string | null;
  /** A quién se le pagó (taller, aseguradora, proveedor). Nulo en el gasoil del reporte de YPF. */
  vendor: string | null;
  /** `EXPENSE_METHODS`; nulo en egresos que no pasan por el formulario (YPF) o cargados antes. */
  method: string | null;
  notes: string | null;
  /** IVA informativo discriminado al cargar el egreso (nulo si no se discriminó). */
  ivaRate?: string | null;
  ivaCents?: number | null;
  vehicle: {
    id: string;
    name: string;
  } | null;
  user: {
    id: string;
    name: string | null;
    email: string;
    role: string;
  } | null;
  /** Cuándo se anuló y por qué. Anulado no suma en ningún total, pero sigue en la lista para auditarlo. */
  voidedAt?: Date | null;
  voidedReason?: string | null;
  /** De dónde salió el egreso: cargado a mano en Contabilidad o derivado del reporte de YPF. */
  source?: "manual" | "ypf";
  /** Patente de la carga, cuando el egreso viene del reporte de combustible. */
  plate?: string | null;
};

export type AccountingIncomeItem = {
  id: string;
  source: "reservation" | "special-trip" | "excursion";
  excursionId?: string;
  bookingMode?: string;
  shortCode?: string;
  passengerName?: string;
  tripId?: string;
  scheduleId?: string;
  departureAt?: Date;
  endDate?: Date | null;
  code: string;
  description: string;
  amountCents: number;
  currency: string;
  occurredAt: Date;
  vehicleId: string;
  vehicleName: string;
  /** Chofer asignado a la salida; null si la reserva no tiene horario o la salida no tiene chofer. */
  driverId: string | null;
  driverName: string | null;
  routeLabel: string;
  /** Origen y destino por separado, para mostrar la ruta corta en la tabla. */
  routeFrom: string;
  routeTo: string;
  status: string;
  paymentStatus: string | null;
  /**
   * Con qué se cobró (CASH / TRANSFER / CARD / OTHER / null si no se registró). Es el dato que
   * permite armar el arqueo de caja: ingresos y egresos se cruzan por el mismo medio de pago.
   * Es opcional a propósito: hay cobros históricos sin medio y no se pueden inventar.
   */
  method?: string | null;
};

export type AccountingGroup = {
  id: string;
  label: string;
  amountCents: number;
  /** Los importes de monedas distintas no se suman: cada grupo lleva la suya. */
  currency: string;
};

export type AccountingReport = {
  incomes: AccountingIncomeItem[];
  expenses: AccountingExpenseRecord[];
  totals: {
    incomeCents: number;
    expenseCents: number;
    balanceCents: number;
  };
  incomeByVehicle: AccountingGroup[];
  expensesByVehicle: AccountingGroup[];
  expensesByCategory: AccountingGroup[];
  salariesByPerson: AccountingGroup[];
};

export type AccountingEntryInput = {
  category: AccountingCategory;
  amountCents: number;
  currency: string;
  occurredAt: Date;
  vehicleId?: string;
  userId?: string;
  salaryPeriod?: string;
  vendor?: string;
  method?: ExpenseMethod;
  notes?: string;
  /** Alícuota de IVA **informativo** incluida en el importe («21», «10.5», «27»). Sólo con el modo prendido. */
  ivaRate?: string;
  /** Se calcula al guardar: `amountCents × alícuota / (100 + alícuota)`. */
  ivaCents?: number;
};
