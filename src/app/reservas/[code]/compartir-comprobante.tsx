import { CompartirDocumento } from "@/components/compartir-comprobante";
import { formatShortCode } from "@/lib/booking/codes";
import { comprobanteMessage, comprobantePath, type ComprobanteKind } from "@/lib/booking/comprobante";
import type { ReservationDetailDto } from "@/lib/booking/types";
import { absoluteUrl } from "@/lib/booking/voucher";
import { siteOrigin } from "@/lib/site-origin";

export async function CompartirComprobante({ reservation, kind }: {
  reservation: Pick<ReservationDetailDto, "code" | "shortCode" | "passenger">;
  kind: ComprobanteKind;
}) {
  const url = absoluteUrl(comprobantePath(reservation.code, kind), await siteOrigin());
  const message = comprobanteMessage({
    firstName: reservation.passenger.firstName, shortCode: formatShortCode(reservation.shortCode), kind, url
  });
  return <CompartirDocumento url={url} phone={reservation.passenger.phone} message={message} kind={kind} />;
}
