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
      <p>El saldo de <strong>{total}</strong> volverá a quedar pendiente de cobro. La reserva conserva su lugar.</p>
      {payment.receiptBlobPathname && <p>El comprobante seguirá adjunto a la reserva.</p>}
      <form action={manageReservationAction}>
        <input type="hidden" name="code" value={code} />
        <input type="hidden" name="operation" value="undoPayment" />
        <input type="hidden" name="expectedPaymentUpdatedAt" value={payment.updatedAt.toISOString()} />
        {cobros && <input type="hidden" name="cobros" value={cobros} />}
        <button type="submit" className="danger-button">Confirmar y dejar pendiente</button>
      </form>
    </RowModal>
  );
}
