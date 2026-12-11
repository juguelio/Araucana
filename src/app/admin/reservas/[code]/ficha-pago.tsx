import Link from "next/link";
import { formatShortCode } from "@/lib/booking/codes";
import { MonedaDelCobro } from "@/components/moneda-del-cobro";
import { formatPrice } from "@/app/reservas/[code]/presentation";
import { canCorrectManualPayment, canEditReservationTotal, canRegisterManualPayment } from "@/lib/booking/admin-price";
import { DISABILITY_DOCUMENT_PROVIDER, DISABILITY_PENDING_STATUS } from "@/lib/booking/disability-fare";
import { normalizarMedioDePago } from "@/lib/booking/payment-methods";
import type { ReservationDetailDto } from "@/lib/booking/types";
import { aceptaComprobantePendiente, politicaDeComprobante } from "@/lib/payments/receipt-policy";
import { approveDisabilityDocumentAction, approveManualPaymentAction, manageReservationAction, rejectDisabilityDocumentAction, rejectManualPaymentAction } from "../actions";
import { ComprobanteViewer, fechaDeSubida } from "../comprobante-viewer";
import { ReceiptUploadForm } from "../receipt-upload-form";
import { Dato } from "./ficha-layout";
import { QuitarPago } from "./quitar-pago";
import { RegistrarPagoForm } from "./registrar-pago-form";

export function pagoDeFicha(reserva: ReservationDetailDto, esAdmin: boolean) {
  const pago = reserva.payment;
  const documentacion = pago?.provider === DISABILITY_DOCUMENT_PROVIDER || reserva.status === DISABILITY_PENDING_STATUS;
  const visible = !documentacion || esAdmin;
  const archivo = Boolean(pago?.receiptBlobPathname);
  const pagada = pago?.status === "APPROVED" && !documentacion;
  const revision = archivo && visible && pago?.status === "PENDING" && (documentacion
    ? reserva.status === DISABILITY_PENDING_STATUS && Boolean(pago.receiptUploadedAt)
    : aceptaComprobantePendiente(reserva.status, "MANUAL", Boolean(reserva.offlineConfirmedAt)));
  const politica = visible && pago ? politicaDeComprobante(reserva.status, { ...pago, hasReceipt: archivo }, Boolean(reserva.offlineConfirmedAt)) : "bloqueado";
  const registrar = !revision && canRegisterManualPayment(reserva.status, reserva.totalCents, pago);
  const corregir = canCorrectManualPayment(reserva.status, pago);
  const precioEditable = canEditReservationTotal(reserva.status, pago);
  const metodo = normalizarMedioDePago(pago?.method ?? "") ?? pago?.method ?? "";
  const etiqueta = documentacion ? "Sin cargo" : pagada ? "Pago registrado" : pago?.status === "REJECTED" ? "Comprobante rechazado"
    : revision ? "Comprobante por validar" : reserva.totalCents === 0 ? "Sin saldo por cobrar" : "Por cobrar";
  return { documentacion, visible, archivo, pagada, revision, politica, registrar, corregir, precioEditable, metodo, etiqueta };
}

type PagoProps = { reserva: ReservationDetailDto & { sharedTransfer?: boolean; paidTogether?: { code: string; shortCode: string; hasReceipt: boolean }[] }; estado: ReturnType<typeof pagoDeFicha> };

export function ResumenDePago({ reserva, estado, editar }: PagoProps & { editar: boolean }) {
  const camposEditables = editar && (estado.precioEditable || estado.corregir);
  return <>
    <div className="ficha-importe">
      {!camposEditables && <strong>{formatPrice(reserva.totalCents, reserva.currency)}</strong>}
      <span className="pill pill-estado" data-tono={estado.pagada ? "ok" : estado.documentacion || !reserva.totalCents ? "normal" : "atencion"}>{estado.etiqueta}</span>
    </div>
    {!estado.documentacion && !(editar && estado.corregir) && (estado.pagada || estado.metodo || reserva.payment?.externalRef) && <dl className="ficha-datos">
      {estado.pagada && reserva.payment && <Dato titulo="Importe recibido">{formatPrice(reserva.payment.amountCents, reserva.payment.currency)}</Dato>}
      {estado.metodo && <Dato titulo="Forma de pago">{estado.metodo}</Dato>}
      {reserva.payment?.externalRef && <Dato titulo="Referencia">{reserva.payment.externalRef}</Dato>}
    </dl>}
  </>;
}

export function OperacionesDePago({ reserva, estado, cobros, editar }: PagoProps & { cobros?: string; editar: boolean }) {
  const { code, payment } = reserva;
  const others = reserva.paidTogether ?? [];
  const sharedReceipt = others.find((member) => member.hasReceipt);
  const contexto = cobros ? `?${new URLSearchParams({ cobros })}` : "";
  const total = formatPrice(reserva.totalCents, reserva.currency);
  const ocultos = <><input type="hidden" name="code" value={code} />
    {cobros && <input type="hidden" name="cobros" value={cobros} />}</>;
  const visor = estado.archivo && estado.visible ? <ComprobanteViewer href={`/admin/reservas/${code}/comprobante`}
    fileName={payment?.receiptFileName} subido={fechaDeSubida(payment?.receiptUploadedAt)} /> : null;
  return <div className="ficha-operaciones" id={estado.revision ? "revisar-pago" : undefined}>
    {visor && (estado.revision ? visor : <details className="ficha-desplegable"><summary>{estado.documentacion ? "Ver documentación" : "Ver comprobante"}</summary>{visor}</details>)}
    {others.length > 0 && <p className="muted">Transferencia compartida con{" "}
      {others.map((member, index) => <span key={member.code}>{index > 0 && " · "}<Link className="table-link"
        href={`/admin/reservas/${member.code}${contexto}`}>{formatShortCode(member.shortCode)}</Link></span>)}
      {sharedReceipt && !estado.archivo && <> · <a className="table-link" href={`/admin/reservas/${sharedReceipt.code}/comprobante`}
        target="_blank" rel="noreferrer">Ver comprobante compartido</a></>}
    </p>}
    {reserva.bookingMode === "AIRPORT" && (estado.registrar || (estado.revision && !estado.documentacion)) &&
      <Link className="ghost-button" href={`/admin/reservas/${code}/pago${contexto}`}>Agrupar en una transferencia</Link>}
    {estado.revision && <form className="ficha-botones" action={estado.documentacion ? approveDisabilityDocumentAction : approveManualPaymentAction}>
      {ocultos}
      {estado.documentacion ? <input type="hidden" name="receiptVersion" value={payment!.receiptUploadedAt!.toISOString()} />
        : <MonedaDelCobro currency={reserva.currency} />}
      <button className="button" type="submit">{estado.documentacion ? "Aprobar documentación" : "Validar pago"}</button>
      <button className="ghost-button" type="submit" formAction={estado.documentacion ? rejectDisabilityDocumentAction : rejectManualPaymentAction} formNoValidate>
        {estado.documentacion ? "Rechazar documentación" : "Rechazar comprobante"}
      </button>
    </form>}
    {estado.registrar ? <div className="ficha-subseccion">
      <h3>Registrar pago</h3>
      <RegistrarPagoForm code={code} totalCents={reserva.totalCents} currency={reserva.currency} cobros={cobros} tarjetas={editar}
        mostrarArchivo={!estado.archivo || estado.politica === "reemplazar"} soloArchivo={estado.politica === "subir" || estado.politica === "reemplazar"} />
    </div> : estado.politica !== "bloqueado" && !sharedReceipt ? <details className="ficha-desplegable" id="adjuntar-comprobante">
      <summary>{estado.documentacion ? "Adjuntar documentación" : estado.politica === "reemplazar" ? "Reemplazar comprobante" : "Adjuntar comprobante"}</summary>
      <ReceiptUploadForm code={code} replace={estado.politica === "reemplazar"} documentacion={estado.documentacion} />
    </details> : null}
    {reserva.status === "PENDING_PAYMENT" && !estado.documentacion && <form action={manageReservationAction}>
      {ocultos}<input type="hidden" name="operation" value="confirm" />
      <button className="ghost-button" type="submit" disabled={!estado.pagada && reserva.totalCents > 0}>Confirmar reserva</button>
    </form>}
    {estado.corregir && !reserva.sharedTransfer && <QuitarPago reservation={reserva} total={total} cobros={cobros} />}
  </div>;
}
