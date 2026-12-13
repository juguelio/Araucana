/**
 * Cómo se puede cobrar una reserva, en un solo lugar.
 *
 * `valores` son las variantes que pueden venir guardadas en `Payment.method`: texto libre de
 * versiones anteriores, con abreviaturas y mayúsculas mezcladas.
 */
export const MEDIOS_DE_PAGO = [
  { nombre: "Efectivo", abreviatura: "EF", valores: ["efectivo", "ef"] },
  { nombre: "Transferencia", abreviatura: "TR", valores: ["transferencia", "tr"] },
  { nombre: "Tarjeta", abreviatura: "TJ", valores: ["tarjeta", "tj"] }
] as const;

export type MedioDePago = (typeof MEDIOS_DE_PAGO)[number]["nombre"];

/** Los nombres, como tupla, para `z.enum`. */
export const MEDIOS_DE_PAGO_NOMBRES = MEDIOS_DE_PAGO.map(({ nombre }) => nombre) as [
  MedioDePago,
  ...MedioDePago[]
];

/** Medios que el chofer puede registrar desde su enlace de cobro. */
export const MEDIOS_DE_COBRO_DEL_CHOFER = ["Efectivo", "Transferencia"] as const;

/** El nombre canónico del medio, o `null` si no se reconoce. */
export function normalizarMedioDePago(metodo: string): MedioDePago | null {
  const buscado = metodo.trim().toLocaleLowerCase("es-AR");
  if (!buscado) return null;
  return MEDIOS_DE_PAGO.find(({ valores }) => (valores as readonly string[]).includes(buscado))?.nombre ?? null;
}

export function esMedioDeCobroDelChofer(valor: string) {
  return MEDIOS_DE_COBRO_DEL_CHOFER.some(nombre => nombre === valor);
}

export function esMedioDePago(valor: string): valor is MedioDePago {
  return normalizarMedioDePago(valor) === valor;
}
