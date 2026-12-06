export const ACCOUNTING_CATEGORIES = [
  "SECRETARY_SALARY",
  "DRIVER_SALARY",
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

export type AccountingPeriod = {
  from: Date;
  to: Date;
  label: string;
};

export type AccountingReservationRecord = {
  id: string;
  code: string;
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
  } | null;
  route?: {
    from: string;
    to: string;
  } | null;
  schedule: {
    id: string;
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
  notes: string | null;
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
  /** De dónde salió el egreso: cargado a mano en Contabilidad o derivado del reporte de YPF. */
  source?: "manual" | "ypf";
  /** Patente de la carga, cuando el egreso viene del reporte de combustible. */
  plate?: string | null;
};

export type AccountingIncomeItem = {
  id: string;
  source: "reservation" | "special-trip";
  tripId?: string;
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
  notes?: string;
};
