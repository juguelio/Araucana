/**
 * Los pasos para pagar una reserva por transferencia (4-dic): qué monto, con qué referencia y qué subir.
 *
 * Antes el panel decía «realizá la transferencia con estos datos y conservá el comprobante» y mostraba
 * la cuenta. Faltaban el monto, la referencia para encontrar el pago y qué pasa después de subirlo, y
 * eso terminaba en consultas por WhatsApp («¿cuánto transfiero?», «¿les llegó?»).
 */
export type Paso = { titulo: string; detalle: string };

export function pasosDePago({ total, codigo, conAlias }: { total: string; codigo: string; conAlias: boolean }): Paso[] {
  return [
    { titulo: `Transferí ${total}`, detalle: `Es el total de la reserva. Hacelo desde la app o el home banking de tu banco${conAlias ? "; con el alias es más rápido" : ""}.` },
    { titulo: `En el concepto, poné ${codigo}`, detalle: "Es el código de tu reserva: así encontramos tu pago enseguida." },
    { titulo: "Subí el comprobante acá abajo", detalle: "Sirve una captura de pantalla, una foto o el PDF que te da el banco." }
  ];
}

/** Qué pasa después de subirlo: lo que más se pregunta por WhatsApp. */
export const DESPUES_DE_SUBIR = "La oficina lo revisa y, cuando lo aprueba, el estado de pago de esta página pasa a «Pagado» y se emite tu ticket. Guardá este link para volver a verlo. No hace falta mandar el comprobante por WhatsApp.";
