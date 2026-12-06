export const serviceKinds = ["AIRPORT_TRANSFER", "OUR_SERVICE", "AGENCY_SERVICE"] as const;
export const settlementKinds = ["RECEIVED_FROM_AGENCY", "PAID_TO_AGENCY"] as const;
export const airportNetUnitCents = 1_200_000;
export const currencies = ["ARS", "USD"] as const;

type MovementAmounts = {
  kind: string;
  totalCents: number;
  collectedHereCents: number;
  collectedThereCents: number;
  commissionBps: number;
  pendingWithAgency: boolean;
  netUnitCents: number | null;
  passengerCount: number | null;
};

export class AccountInputError extends Error {}

/** Decimal exacto, tanto para dinero en centavos como para porcentajes en puntos básicos. */
export function hundredths(value: string, label: string, max = 2_147_483_647) {
  if (!/^\d{1,10}([.,]\d{1,2})?$/.test(value)) {
    throw new AccountInputError(`Revisá ${label}. Usá hasta dos decimales.`);
  }
  const [whole, fraction = ""] = value.split(/[.,]/);
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (result > max) throw new AccountInputError(`El valor de ${label} supera el máximo.`);
  return result;
}

export function checkCollections(total: number, here: number, there: number) {
  if (here + there > total) throw new AccountInputError("La suma de los dos cobros supera el precio del servicio.");
}

/** Positivo si la agencia le debe a Araucana. La comisión la gana quien deriva. */
export function movementAmounts(m: MovementAmounts) {
  if (m.kind === "PAID_TO_AGENCY" || m.kind === "RECEIVED_FROM_AGENCY") {
    return { balance: m.kind === "PAID_TO_AGENCY" ? m.totalCents : -m.totalCents, pending: 0, commission: 0 };
  }
  const collected = m.collectedHereCents + m.collectedThereCents;
  const commission = Math.round(m.totalCents * m.commissionBps / 10_000);
  let entitledHere = m.kind === "OUR_SERVICE" ? m.totalCents - commission : commission;
  if (m.kind === "AIRPORT_TRANSFER") {
    if (!m.passengerCount || !m.netUnitCents) throw new Error("Falta el neto del traslado.");
    entitledHere = m.passengerCount * m.netUnitCents;
  }
  const pending = m.totalCents - collected;
  const dueFromPassengersHere = m.pendingWithAgency ? 0 : pending;
  return { balance: entitledHere - m.collectedHereCents - dueFromPassengersHere, pending, commission };
}

export function accountTotals(rows: readonly (MovementAmounts & { currency: string })[]) {
  const totals = new Map<string, { balance: number; pending: number }>();
  for (const row of rows) {
    const { balance, pending } = movementAmounts(row);
    const prev = totals.get(row.currency) ?? { balance: 0, pending: 0 };
    totals.set(row.currency, { balance: prev.balance + balance, pending: prev.pending + pending });
  }
  return totals;
}

/** Saldo histórico aplicable en ARS. Las hojas antiguas aprobadas usan la suma de movimientos. */
export function historicalBalance(sheet: { status: string; calculatedCents: number | null; agreedCents: number | null }) {
  if (sheet.status === "PROVISIONAL") return sheet.agreedCents;
  if (sheet.status === "CONFIRMED" || sheet.status === "RECONCILED") return sheet.agreedCents ?? sheet.calculatedCents;
  return null;
}
