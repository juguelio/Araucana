/**
 * Las cuentas del IVA informativo, sin dependencias de servidor.
 *
 * Vive aparte de `iva.ts` a propósito: el formulario de egresos es un componente de cliente, y si
 * importara de `iva.ts` se llevaría el cliente de Prisma al navegador y la pantalla no carga.
 */

/** Alícuotas que se usan en Argentina. La etiqueta es lo que ve el admin. */
export const IVA_RATES = [
  { value: "21", label: "21%" },
  { value: "10.5", label: "10,5%" },
  { value: "27", label: "27%" },
  { value: "0", label: "Sin IVA" }
] as const;

export function esAlícuotaValida(valor: string) {
  return IVA_RATES.some((alicuota) => alicuota.value === valor);
}

/**
 * El IVA que está **adentro** de un importe con IVA incluido: `importe × alícuota / (100 + alícuota)`.
 * Se redondea al centavo: el contador necesita que la suma de los IVA cierre con el total, no que
 * cada fila tenga decimales infinitos.
 */
export function ivaDeImporte(cents: number, alicuota: string) {
  const tasa = Number(alicuota);
  if (!Number.isFinite(tasa) || tasa <= 0) return 0;
  return Math.round((cents * tasa) / (100 + tasa));
}

/** El neto (importe sin IVA) del mismo importe. */
export function netoDeImporte(cents: number, alicuota: string) {
  return cents - ivaDeImporte(cents, alicuota);
}
