import { CopiarVoucher } from "@/components/copiar-voucher";
import { formatShortCode } from "@/lib/booking/codes";
import { comprobanteMessage, comprobantePath, type ComprobanteKind } from "@/lib/booking/comprobante";
import type { ReservationDetailDto } from "@/lib/booking/types";
import { absoluteUrl, whatsappShareUrl } from "@/lib/booking/voucher";
import { siteOrigin } from "@/lib/site-origin";

export async function CompartirComprobante({ reservation, kind }: {
  reservation: Pick<ReservationDetailDto, "code" | "shortCode" | "passenger">;
  kind: ComprobanteKind;
}) {
  const url = absoluteUrl(comprobantePath(reservation.code, kind), await siteOrigin());
  const message = comprobanteMessage({
    firstName: reservation.passenger.firstName, shortCode: formatShortCode(reservation.shortCode), kind, url
  });
  const whatsapp = whatsappShareUrl(reservation.passenger.phone, message) ?? `https://wa.me/?text=${encodeURIComponent(message)}`;
  return (
    <>
      <CopiarVoucher url={url} kind={kind} />
      <a className="ghost-button" href={whatsapp} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
    </>
  );
}
