import type { MovimientoDelBanco } from "./statement";

/**
 * Conciliación: dado un movimiento del banco y las reservas que todavía esperan cobro, decidir a
 * cuál corresponde y con qué confianza.
 *
 * El orden de las señales es el que usa la oficina a mano: primero la referencia que el pasajero
 * escribió en la transferencia, después importe y fecha. Nada se concilia solo: esto sólo sugiere.
 */

export type CandidatoDeCobro = {
  code: string;
  shortCode: string;
  /** Lo que todavía falta cobrar de la reserva. */
  saldoCents: number;
  currency: string;
  /** Fecha del servicio (la que se ve en Pendientes). */
  fecha: Date;
  nombre: string;
};

export type Sugerencia = {
  candidato: CandidatoDeCobro;
  puntaje: number;
  motivo: string;
};

const DIA_MS = 24 * 60 * 60 * 1000;

function diasDeDiferencia(a: Date, b: Date): number {
  const dia = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round(Math.abs(dia(a) - dia(b)) / DIA_MS);
}

/** Puntaje de una reserva contra un movimiento. 0 = no es candidata. */
export function puntuarCandidato(movimiento: MovimientoDelBanco, candidato: CandidatoDeCobro): { puntaje: number; motivo: string } {
  if (movimiento.amountCents <= 0) return { puntaje: 0, motivo: "" };
  if (movimiento.currency !== candidato.currency) return { puntaje: 0, motivo: "" };

  const texto = `${movimiento.reference ?? ""} ${movimiento.description}`.toUpperCase();
  const porReferencia = texto.includes(candidato.code.toUpperCase()) || texto.includes(candidato.shortCode.toUpperCase());
  const porImporte = movimiento.amountCents === candidato.saldoCents;
  const dias = diasDeDiferencia(movimiento.postedAt, candidato.fecha);

  if (porReferencia) {
    return {
      puntaje: 100 + (porImporte ? 10 : 0),
      motivo: porImporte ? "La referencia y el importe coinciden" : "La referencia del detalle coincide"
    };
  }

  if (!porImporte) return { puntaje: 0, motivo: "" };

  if (dias === 0) return { puntaje: 70, motivo: "Mismo importe y misma fecha" };
  if (dias <= 3) return { puntaje: 55, motivo: `Mismo importe, ${dias} día${dias === 1 ? "" : "s"} de diferencia` };
  if (dias <= 7) return { puntaje: 45, motivo: `Mismo importe, ${dias} días de diferencia` };
  return { puntaje: 30, motivo: "Mismo importe" };
}

/**
 * Mejor candidata para el movimiento, o `null` si ninguna llega al mínimo (importe igual).
 * Con empate gana la más cercana en fecha: es la que la oficina elegiría.
 */
export function sugerirCobro(movimiento: MovimientoDelBanco, candidatos: CandidatoDeCobro[]): Sugerencia | null {
  let mejor: Sugerencia | null = null;
  for (const candidato of candidatos) {
    const { puntaje, motivo } = puntuarCandidato(movimiento, candidato);
    if (puntaje < 30) continue;
    if (
      !mejor ||
      puntaje > mejor.puntaje ||
      (puntaje === mejor.puntaje && diasDeDiferencia(movimiento.postedAt, candidato.fecha) < diasDeDiferencia(movimiento.postedAt, mejor.candidato.fecha))
    ) {
      mejor = { candidato, puntaje, motivo };
    }
  }
  return mejor;
}

/** Un movimiento positivo es plata que entró; negativo, plata que salió. */
export function esIngreso(movimiento: MovimientoDelBanco): boolean {
  return movimiento.amountCents > 0;
}

/**
 * Importe en el formato que espera `parseCurrencyToCents`: puntos de miles y coma decimal.
 *
 * No es cosmético: con `"12500.50"` el parser de Contabilidad lee un millón doscientos cincuenta mil
 * pesos, porque ahí el punto separa miles. Un extracto de $ 12.500,50 tiene que entrar como
 * `"12.500,50"`.
 */
export function importeArgentino(cents: number): string {
  const abs = Math.abs(cents);
  const entero = Math.trunc(abs / 100).toLocaleString("es-AR", { maximumFractionDigits: 0 });
  const decimales = abs % 100;
  return decimales === 0 ? entero : `${entero},${String(decimales).padStart(2, "0")}`;
}
