import { redirect } from "next/navigation";
import { listadoHref, type TripParams } from "../view";

// Los marcadores de la antigua semana conservan la búsqueda y la agrupación, sin limitar el listado a siete días.
export default async function SpecialTripsWeekPage({ searchParams }: { searchParams: Promise<TripParams> }) {
  redirect(listadoHref(await searchParams));
}
