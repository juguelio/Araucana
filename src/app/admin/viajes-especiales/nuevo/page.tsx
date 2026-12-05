import { fechaInicialDeAlta } from "@/lib/special-trips/dia";
import { TripEditPage } from "../trip-edit-page";

/**
 * Alta de un viaje especial. Desde la vista «Día» se llega con `?fecha=YYYY-MM-DD` y el formulario abre en
 * ese día: antes abría siempre en hoy y el viaje se guardaba en la fecha equivocada (issue #443).
 */
export default async function NewTripPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const fecha = fechaInicialDeAlta(params.fecha);
  const texto = (key: string) => typeof params[key] === "string" ? params[key].trim().slice(0, 500) : "";
  const hora = texto("hora");
  const regreso = fecha && texto("desde") && texto("hacia") && /^([01]\d|2[0-3]):[0-5]\d$/.test(hora)
    ? { origen: texto("desde"), destino: texto("hacia"), salida: fecha + "T" + hora, nave: texto("nave"), chofer: texto("chofer") } : undefined;
  // `?cliente=` viene de la ficha del corporativo: el alta abre con el cliente ya cargado (5-dic).
  return <TripEditPage initialDate={fecha} regreso={regreso} clienteInicial={texto("cliente")} />;
}
