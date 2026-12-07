/**
 * Cómo se puede cobrar una reserva, en un solo lugar.
 *
 * Estaba repetido en tres archivos (el select del cobro rápido, la hoja impresa y el `z.enum` del
 * servidor): agregar «Tarjeta» obligaba a tocar los tres y era fácil dejar uno atrás (pedido del
 * cliente, 7-dic).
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

/** El nombre canónico del medio, o `null` si no se reconoce. */
export function normalizarMedioDePago(metodo: string): MedioDePago | null {
  const buscado = metodo.trim().toLocaleLowerCase("es-AR");
  if (!buscado) return null;
  return MEDIOS_DE_PAGO.find(({ valores }) => (valores as readonly string[]).includes(buscado))?.nombre ?? null;
}

export function esMedioDePago(valor: string): valor is MedioDePago {
  return normalizarMedioDePago(valor) === valor;
}
