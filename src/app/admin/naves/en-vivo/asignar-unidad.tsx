import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import { parseServicioId } from "@/lib/driver/servicio-id";

export function AsignarUnidad({
  servicioId,
  titulo,
  subtitulo,
  triggerClassName = "srv-asignar", trigger = "Asignar nave y chofer"
}: {
  servicioId: string;
  titulo: string;
  subtitulo?: string;
  triggerClassName?: string;
  trigger?: string;
}) {
  const parsed = parseServicioId(servicioId);
  if (!parsed || (parsed.area !== "RUTA" && parsed.area !== "AEROPUERTO")) return null;
  return <ServiceCrewButton kind={parsed.area} id={parsed.id} title={titulo} subtitle={subtitulo} trigger={trigger} className={triggerClassName} />;
}
