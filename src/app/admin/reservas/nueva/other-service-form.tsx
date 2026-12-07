import Link from "next/link";
import { createReservationCode } from "@/lib/booking/codes";
import { listAdminExcursions } from "@/lib/excursions/repository";
import { fechaInicialDeAlta } from "@/lib/special-trips/dia";
import { SchoolEditPage } from "../../escolares/edit-page";
import { VentaDeExcursionForm } from "../../excursiones/ventas/nueva/venta-form";
import { TripEditPage } from "../../viajes-especiales/trip-edit-page";
import type { CreatorPlace } from "./creator-places";

type Props = {
  service: "especial" | "excursion" | "concesion";
  from?: CreatorPlace;
  to?: CreatorPlace;
  params: Record<string, string | undefined>;
};

export async function OtherServiceForm({ service, from, to, params }: Props) {
  const date = fechaInicialDeAlta(params.fecha ?? params.date);
  if (service === "concesion") {
    return <SchoolEditPage embedded fecha={date} tipo={params.tipo} />;
  }
  if (service === "especial") {
    const time = params.hora && /^([01]\d|2[0-3]):[0-5]\d$/.test(params.hora) ? params.hora : "";
    const salida = date && time ? `${date}T${time}` : "";
    const desde = params.desde?.trim().slice(0, 500);
    const hacia = params.hacia?.trim().slice(0, 500);
    const regreso = salida && desde && hacia
      ? { origen: desde, destino: hacia, salida, nave: params.nave ?? "", chofer: params.chofer ?? "" } : undefined;
    const origen = regreso?.origen ?? from?.name ?? params.origenEspecial?.trim().slice(0, 500) ?? "";
    const destino = regreso?.destino ?? to?.name ?? params.destinoEspecial?.trim().slice(0, 500) ?? "";
    return <TripEditPage embedded initialDate={date} clienteInicial={params.cliente?.trim().slice(0, 500)}
      regreso={regreso} initialLeg={{ origin: origen, destination: destino, departure: salida,
        originPoint: from?.kind === "private-stop" ? from.point : undefined,
        destinationPoint: to?.kind === "private-stop" ? to.point : undefined }} />;
  }

  const excursions = await listAdminExcursions();
  if (!excursions.length) return <section className="plain-card admin-section">
    <p>Todavía no hay excursiones cargadas. <Link href="/admin/excursiones/nueva">Crear excursión</Link></p>
  </section>;
  return <VentaDeExcursionForm excursiones={excursions.map(({ id, name, priceCents }) => ({ id, name, priceCents }))}
    bookingCode={createReservationCode()} porDefecto={{ excursionId: params.excursion, date, referredBy: params.agencia?.trim().slice(0, 120) }} />;
}
