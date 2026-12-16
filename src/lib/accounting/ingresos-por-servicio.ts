import { servicioDeCaja, servicios } from "./caja-detalle";
import type { AccountingIncomeItem } from "./types";

export const estadosDeIngreso = {
  cobrado: "Cobrado", confirmado: "Confirmado sin cobro", cancelado: "Cancelado"
};

export function estadoDeIngreso(i: AccountingIncomeItem): keyof typeof estadosDeIngreso {
  if (i.status === "CANCELLED") return "cancelado";
  return i.source !== "reservation" || i.paymentStatus === "APPROVED" ? "cobrado" : "confirmado";
}

export function cobrosPorServicio(ingresos: AccountingIncomeItem[]) {
  const grupos = new Map<keyof typeof servicios, { cantidad: number; monedas: Map<string, number> }>();
  for (const ingreso of ingresos) {
    if (estadoDeIngreso(ingreso) !== "cobrado") continue;
    const servicio = servicioDeCaja(ingreso);
    const grupo = grupos.get(servicio) ?? { cantidad: 0, monedas: new Map<string, number>() };
    const moneda = ingreso.currency || "ARS";
    grupo.cantidad++;
    grupo.monedas.set(moneda, (grupo.monedas.get(moneda) ?? 0) + ingreso.amountCents);
    grupos.set(servicio, grupo);
  }
  return grupos;
}
