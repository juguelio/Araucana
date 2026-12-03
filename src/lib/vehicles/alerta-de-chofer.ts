import { diasHasta } from "./compliance";
import type { AlertaDeNave } from "./alerta-de-nave";

/**
 * Red flag del chofer en el momento de asignarlo, igual que la de la nave (#505).
 *
 * El pedido fue explícito: la advertencia tiene que verse donde se asigna, y desde ahí poder ir a la
 * ficha. Para un chofer lo que vence son dos papeles: la licencia profesional (con su categoría) y el
 * certificado de antecedentes. Devuelve el más urgente en una línea y `null` si está al día o si la
 * fecha no está cargada: no se inventa lo que el sistema no sabe.
 */

export type PapelesDeChofer = {
  licenseCategory?: string | null;
  licenseExpiresAt?: Date | string | null;
  criminalRecordExpiresAt?: Date | string | null;
};

export type AlertaDeChofer = AlertaDeNave;

/** Mismo umbral que la flota: 90 días para avisar. */
const DIAS_AVISO = 90;

function aFecha(valor: Date | string | null | undefined): Date | null {
  if (!valor) return null;
  const fecha = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

export function alertaDeChofer(chofer: PapelesDeChofer, hoy: Date = new Date()): AlertaDeChofer | null {
  const categoria = chofer.licenseCategory?.trim();
  const papeles: Array<[string, Date | null]> = [
    [`Licencia${categoria ? ` ${categoria}` : ""}`, aFecha(chofer.licenseExpiresAt)],
    ["Antecedentes", aFecha(chofer.criminalRecordExpiresAt)]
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
    // «venció» y no «vencida»: sirve igual para Licencia (femenino) y Antecedentes (masculino).
    return { label: `${peor.tipo} venció hace ${dias} ${dias === 1 ? "día" : "días"}`, level: "vencido" };
  }
  if (peor.dias === 0) return { label: `${peor.tipo} vence hoy`, level: "proximo" };
  if (peor.dias <= DIAS_AVISO) return { label: `${peor.tipo} vence en ${peor.dias} días`, level: "proximo" };
  return null;
}
