import { redirect } from "next/navigation";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { publicFilters, publicHref, type PublicParams } from "../view";

// Los enlaces guardados conservan terminal y fecha de referencia para volver al mes.
export default async function ServicioPublicoSemanaPage({ searchParams }: { searchParams: Promise<PublicParams> }) {
  await getCurrentReservationsUserOrRedirect();
  redirect(publicHref(publicFilters(await searchParams)));
}
