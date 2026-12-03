import { diasHasta } from "./compliance";

/**
 * Red flag de la unidad en el momento de asignarla.
 *
 * El cliente lo pidió así (audio 3-dic): no quiere un módulo aparte de vencimientos, quiere ver el
 * problema donde ya está trabajando — al elegir la combi para un vuelo. Esta función devuelve el
 * papel más urgente de la nave en una línea, o `null` si está al día o no tiene fechas cargadas:
 * no se inventa una alerta que el sistema no sabe.
 */

export type PapelesDeNave = {
  technicalInspectionDueAt?: Date | string | null;
  rtoDueAt?: Date | string | null;
  policyDueAt?: Date | string | null;
};

export type AlertaDeNave = { label: string; level: "vencido" | "proximo" };

/** Mismo umbral que el resto de la flota: 90 días para avisar. */
const DIAS_AVISO = 90;

function aFecha(valor: Date | string | null | undefined): Date | null {
  if (!valor) return null;
  const fecha = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

export function alertaDeNave(nave: PapelesDeNave, hoy: Date = new Date()): AlertaDeNave | null {
  const papeles: Array<[string, Date | null]> = [
    ["Técnica", aFecha(nave.technicalInspectionDueAt)],
    ["RTO", aFecha(nave.rtoDueAt)],
    ["Póliza", aFecha(nave.policyDueAt)]
  ];

  let peor: { tipo: string; dias: number } | null = null;
  for (const [tipo, fecha] of papeles) {
    const dias = diasHasta(fecha, hoy);
    if (dias === null) continue;
    if (peor === null || dias < peor.dias) peor = { tipo, dias };
  }
  if (!peor) return null;

  if (peor.dias < 0) {
    const dias = Math.abs(peor.dias);
    return { label: `${peor.tipo} vencida hace ${dias} ${dias === 1 ? "día" : "días"}`, level: "vencido" };
  }
  if (peor.dias === 0) return { label: `${peor.tipo} vence hoy`, level: "proximo" };
  if (peor.dias <= DIAS_AVISO) return { label: `${peor.tipo} vence en ${peor.dias} días`, level: "proximo" };
  return null;
}
