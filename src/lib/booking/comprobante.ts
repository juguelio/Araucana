import { voucherMessage, voucherPath } from "./voucher";

/** Qué comprobante corresponde a la reserva: boleto numerado o voucher. */
export type ComprobanteKind = "boleto" | "voucher";

/**
 * El servicio público se compra con boleto numerado; aeropuerto, Chapelco y charter se compran con
 * voucher. La diferencia no es cosmética: el boleto es el documento que se controla en la salida y no
 * se puede reemplazar por el voucher de la agencia.
 */
export function comprobanteDe(bookingMode: string | null | undefined): ComprobanteKind {
  return bookingMode === "SEATED" ? "boleto" : "voucher";
}

export function boletoPath(code: string) {
  return `/reservas/${code}/boleto`;
}

export function comprobantePath(code: string, kind: ComprobanteKind) {
  return kind === "boleto" ? boletoPath(code) : voucherPath(code);
}

export function comprobanteLabel(kind: ComprobanteKind) {
  return kind;
}

export function comprobanteTitle(kind: ComprobanteKind) {
  return kind === "boleto" ? "Boleto" : "Voucher";
}

/** Mensaje de WhatsApp. No dice «voucher» cuando el comprobante es un boleto. */
export function comprobanteMessage(input: {
  firstName?: string | null;
  shortCode: string;
  kind: ComprobanteKind;
  url: string;
}) {
  if (input.kind === "voucher") {
    return voucherMessage({ firstName: input.firstName, shortCode: input.shortCode, url: input.url });
  }
  const saludo = input.firstName ? `Hola ${input.firstName}, ` : "Hola, ";
  return [
    `${saludo}te enviamos el boleto de tu reserva ${input.shortCode} de La Araucana Viajes.`,
    "",
    input.url,
    "",
    "Podés mostrarlo desde el celular o imprimirlo."
  ].join("\n");
}
