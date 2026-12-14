export const specialTripsPath = "/admin/viajes-especiales";
export type TripParams = Record<string, string | string[] | undefined>;

const filtrosCompartidos = ["q", "estado", "nave"] as const;
const claves = ["vista", "agrupar", "mes", ...filtrosCompartidos, "semana", "pagina", "orden", "dir", "pedido"] as const;
type Cambios = Partial<Record<typeof claves[number], string>>;

export function porChofer(params: TripParams) {
  // Los enlaces de calendario anteriores usaban «vista» para agrupar.
  return params.agrupar === "chofer" || params.vista === "chofer";
}

export function listadoQuery(params: TripParams, cambios: Cambios = {}) {
  const query = new URLSearchParams();
  for (const key of claves) {
    const raw = params[key];
    const value = cambios[key] ?? (key === "agrupar" && porChofer(params) ? "chofer" : typeof raw === "string" ? raw.trim() : "");
    if (value && !(key === "vista" && (value === "chofer" || value === "todos"))) query.set(key, value);
  }
  return query;
}

export function listadoHref(params: TripParams, cambios: Cambios = {}) {
  const query = listadoQuery(params, cambios);
  return query.size ? `${specialTripsPath}?${query}` : specialTripsPath;
}

export function enlacesDeVista(active: "listado" | "mes" | "dia", params: TripParams, fecha: string) {
  const compartidos: Record<string, string> = {};
  for (const key of filtrosCompartidos) {
    const value = params[key];
    if (typeof value === "string" && value.trim()) compartidos[key] = value.trim();
  }
  const listado = (chofer: boolean) => listadoHref(active === "listado" ? params : compartidos, { agrupar: chofer ? "chofer" : "" });
  const mes = (chofer: boolean) => {
    const query = new URLSearchParams({ mes: fecha.slice(0, 7), fecha, ...compartidos });
    if (chofer) query.set("vista", "chofer");
    return `${specialTripsPath}/mes?${query}`;
  };
  const agrupar = active === "mes" ? mes : listado;
  const chofer = porChofer(params);
  return { listado: listado(chofer), mes: mes(chofer), porDia: agrupar(false), porChofer: agrupar(true) };
}

export function agendaHref(trip: { id: string; reservationCode?: string | null }) {
  return trip.reservationCode ? `/admin/reservas/${trip.reservationCode}` : `${specialTripsPath}/${trip.id}`;
}
