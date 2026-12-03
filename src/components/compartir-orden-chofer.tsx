import Link from "next/link";
import { whatsappShareUrl } from "@/lib/booking/voucher";

type Props = { url: string; driverId: string; name: string; phone?: string | null };

export function CompartirOrdenChofer({ url, driverId, name, phone }: Props) {
  const href = whatsappShareUrl(phone, `Hola, te enviamos tu orden de servicio de La Araucana Viajes.\n\n${url}`);
  if (!href) {
    return <Link className="ghost-button" href={`/admin/choferes/${driverId}`}>Cargar WhatsApp de {name}</Link>;
  }
  return <a className="button" href={href} target="_blank" rel="noreferrer">Enviar por WhatsApp a {name}</a>;
}
