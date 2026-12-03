import { whatsappLink } from "@/lib/airport/route-order";

export function AvisoLlegadaOrden({ telefono }: { telefono: string | null }) {
  const href = whatsappLink(telefono);
  if (!href) return null;
  return <span className="no-print"> · <a href={href} target="_blank" rel="noreferrer">Avisar llegada por WhatsApp</a></span>;
}
