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
  const location = (place?: CreatorPlace) => place ? {
    name: (place.kind === "lodging" ? place.label : place.name).slice(0, 500), point: place.point ?? null
  } : undefined;
  const origin = location(from);
  const destination = location(to);

  if (service === "concesion") {
    return <SchoolEditPage embedded fecha={date} tipo={params.tipo} />;
  }
  if (service === "especial") {
    const time = params.hora && /^([01]\d|2[0-3]):[0-5]\d$/.test(params.hora) ? params.hora : "";
    const origen = origin?.name ?? params.desde?.trim().slice(0, 500) ?? "";
    const destino = destination?.name ?? params.hacia?.trim().slice(0, 500) ?? "";
    const salida = date && time ? `${date}T${time}` : "";
    const regreso = salida && origen && destino && (params.nave || params.chofer || (params.desde && params.hacia))
      ? { origen, destino, salida, nave: params.nave ?? "", chofer: params.chofer ?? "" } : undefined;
    return <TripEditPage embedded initialDate={date} clienteInicial={params.cliente?.trim().slice(0, 500)}
      regreso={regreso} initialLeg={{ origin: origen, originPoint: from?.point, destination: destino, destinationPoint: to?.point, departure: salida }} />;
  }

  const excursions = await listAdminExcursions();
  if (!excursions.length) return <section className="plain-card admin-section">
    <p>Todavía no hay excursiones cargadas. <Link href="/admin/excursiones/nueva">Crear excursión</Link></p>
  </section>;
  return <VentaDeExcursionForm excursiones={excursions.map(({ id, name, priceCents }) => ({ id, name, priceCents }))}
    bookingCode={createReservationCode()} porDefecto={{ excursionId: params.excursion, date, referredBy: params.agencia?.trim().slice(0, 120), origin, destination }} />;
}
