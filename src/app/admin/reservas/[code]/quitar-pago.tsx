import { canCorrectManualPayment } from "@/lib/booking/admin-price";
import type { ReservationDetailDto } from "@/lib/booking/types";
import { manageReservationAction } from "../actions";
import { RowModal } from "../row-modal";

type Props = {
  reservation: Pick<ReservationDetailDto, "code" | "shortCode" | "status" | "payment">;
  total: string;
  cobros?: string;
};

export function QuitarPago({ reservation, total, cobros }: Props) {
  const { code, shortCode, status, payment } = reservation;
  if (!payment?.updatedAt || !canCorrectManualPayment(status, payment)) return null;

  return (
    <RowModal trigger="Quitar pago" triggerLabel="Quitar pago" triggerClassName="ghost-button"
      eyebrow={shortCode} title="¿Quitar el pago registrado?">
      <ConfirmarQuitarPago code={code} total={total} updatedAt={payment.updatedAt}
        hasReceipt={Boolean(payment.receiptBlobPathname)} cobros={cobros} />
    </RowModal>
  );
}

type ConfirmacionProps = {
  code: string;
  total: string;
  updatedAt: Date;
  hasReceipt: boolean;
  cobros?: string;
  listQuery?: string;
};

export function ConfirmarQuitarPago({ code, total, updatedAt, hasReceipt, cobros, listQuery }: ConfirmacionProps) {
  return (
    <form className="reservas-modal-form" action={manageReservationAction}>
      <p>El saldo de <strong>{total}</strong> volverá a quedar pendiente de cobro. La reserva conserva su lugar.</p>
      {hasReceipt && <p>El comprobante seguirá adjunto a la reserva.</p>}
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="operation" value="undoPayment" />
      <input type="hidden" name="expectedPaymentUpdatedAt" value={updatedAt.toISOString()} />
      {listQuery !== undefined && <input type="hidden" name="listQuery" value={listQuery} />}
      {cobros && <input type="hidden" name="cobros" value={cobros} />}
      <button type="submit" className="danger-button">Confirmar y dejar pendiente</button>
    </form>
  );
}
