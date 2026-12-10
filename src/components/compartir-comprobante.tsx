import { CopiarVoucher } from "./copiar-voucher";
import type { ComprobanteKind } from "@/lib/booking/comprobante";
import { whatsappShareUrl } from "@/lib/booking/voucher";

export function CompartirDocumento({ url, message, phone, kind = "voucher" }: {
  url: string;
  message: string;
  phone?: string | null;
  kind?: ComprobanteKind;
}) {
  const whatsapp = whatsappShareUrl(phone, message) ?? `https://wa.me/?text=${encodeURIComponent(message)}`;
  return (
    <>
      <CopiarVoucher url={url} kind={kind} />
      <a className="ghost-button" href={whatsapp} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
    </>
  );
}
