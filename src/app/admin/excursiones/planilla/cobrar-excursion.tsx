import { FormaDePagoCampo } from "@/components/forma-de-pago-campo";
import { MonedaDelCobro } from "@/components/moneda-del-cobro";
import type { ExcursionSheetPassenger } from "@/lib/excursions/sheet";
import { cancelarReservaWebExcursion, cobrarExcursionAction } from "./payment-action";

export function CobrarExcursion({ booking, query }: { booking: ExcursionSheetPassenger; query: string }) {
  return <>
  <details>
    <summary>Registrar cobro</summary>
    <form className="admin-form-grid orden-cobro-excursion" action={cobrarExcursionAction.bind(null, booking.code, booking.amountCents, query)}>
      <MonedaDelCobro currency={booking.currency} />
      <FormaDePagoCampo />
      <button className="button" type="submit">Registrar cobro</button>
    </form>
  </details>
  {booking.onlineId && <details>
    <summary>Cancelar reserva web</summary>
    <p>Se liberarán los lugares y el cupón asociado.</p>
    <form action={cancelarReservaWebExcursion.bind(null, booking.onlineId, query)}>
      <button className="ghost-button">Confirmar cancelación</button>
    </form>
  </details>}
  </>;
}
