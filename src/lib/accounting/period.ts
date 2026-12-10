import type { AccountingPeriod } from "./types";

const MONTH_NAMES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre"
];

export function createMonthPeriod(monthValue?: string): AccountingPeriod {
  const fallback = new Date();
  const match = monthValue?.match(/^(\d{4})-(\d{2})$/);
  const year = match ? Number(match[1]) : fallback.getUTCFullYear();
  const monthIndex = match ? Number(match[2]) - 1 : fallback.getUTCMonth();

  const from = new Date(Date.UTC(year, monthIndex, 1));
  const to = new Date(Date.UTC(year, monthIndex + 1, 1));

  return {
    from,
    to,
    label: `${MONTH_NAMES[monthIndex] ?? MONTH_NAMES[0]} ${year}`
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dateFromKey(value?: string) {
  const date = value ? new Date(`${value}T00:00:00.000Z`) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function startOfUtcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function formatShort(date: Date) {
  return `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`;
}

/** La semana empieza el lunes y termina el domingo, con fechas UTC como el resto de Contabilidad. */
export function createWeekPeriod(dayValue?: string): AccountingPeriod {
  const base = startOfUtcDay(dateFromKey(dayValue));
  const offset = (base.getUTCDay() + 6) % 7;
  const from = new Date(base.getTime() - offset * DAY_MS);
  const to = new Date(from.getTime() + 7 * DAY_MS);
  return {
    from,
    to,
    label: `Semana del ${formatShort(from)} al ${formatShort(new Date(to.getTime() - DAY_MS))}`
  };
}

export function createDayPeriod(dayValue?: string): AccountingPeriod {
  const from = startOfUtcDay(dateFromKey(dayValue));
  return {
    from,
    to: new Date(from.getTime() + DAY_MS),
    label: formatShort(from)
  };
}

export function createRangePeriod(fromValue?: string, toValue?: string): AccountingPeriod {
  if (!fromValue || !toValue) {
    return createMonthPeriod();
  }

  const from = new Date(`${fromValue}T00:00:00.000Z`);
  const rawTo = new Date(`${toValue}T00:00:00.000Z`);
  const to = new Date(rawTo.getTime() + 24 * 60 * 60 * 1000);

  if (Number.isNaN(from.getTime()) || Number.isNaN(rawTo.getTime()) || from > rawTo) {
    return createMonthPeriod();
  }

  return {
    from,
    to,
    label: `${fromValue} a ${toValue}`
  };
}

export function isWithinPeriod(date: Date, period: AccountingPeriod) {
  return date >= period.from && date < period.to;
}

/** Argentina está en UTC−3 todo el año (sin horario de verano). */
const DESFASE_ARGENTINO_MS = 3 * 60 * 60 * 1000;

/**
 * El período con los bordes en hora argentina (8-dic). Los períodos de Contabilidad son fechas a las
 * 00:00 UTC, que es como se guardan los egresos y los cobros de viajes especiales (una fecha, sin hora).
 * La reserva, en cambio, guarda un instante real (la aprobación del pago o la creación): un pago
 * aprobado el 30/11 a las 23:30 es del 30/11 para el cliente, aunque en UTC ya sea el 1/12. Sin esto
 * caía en diciembre en el mes, el Excel y el cierre, mientras la vista Día lo mostraba el 30/11.
 */
export function enHoraArgentina(period: AccountingPeriod): AccountingPeriod {
  return {
    ...period,
    from: new Date(period.from.getTime() + DESFASE_ARGENTINO_MS),
    to: new Date(period.to.getTime() + DESFASE_ARGENTINO_MS)
  };
}

/**
 * La fecha (AAAA-MM-DD) con la que el cliente reconoce un ingreso: la reserva es un instante y se lee
 * en hora argentina; el cobro de viaje especial ya es una fecha guardada a las 00:00 UTC.
 */
export function fechaDelIngreso(ingreso: { source: string; occurredAt: Date }): string {
  const instante = new Date(ingreso.occurredAt);
  const corrido = ingreso.source !== "special-trip" ? new Date(instante.getTime() - DESFASE_ARGENTINO_MS) : instante;
  return corrido.toISOString().slice(0, 10);
}
