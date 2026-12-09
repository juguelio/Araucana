/**
 * Las pestañas de la web: aeropuerto y transporte público se reservan; el viaje especial (combi privada)
 * se pide y la oficina lo cotiza. Las excursiones se consultan.
 */
export const serviciosWeb = {
  aeropuerto: { es: "Aeropuerto", en: "Airport", pt: "Aeroporto" },
  transporte: { es: "Transporte público", en: "Public transport", pt: "Transporte público" },
  especial: { es: "Viaje especial", en: "Private trip", pt: "Viagem especial" }
} as const;

export type ServicioWeb = keyof typeof serviciosWeb;

/**
 * Qué pestaña abre `/reservar`. El viaje especial se abre sólo si el link lo pide. Sin tarifa del
 * aeropuerto, esa pestaña no está y abre el transporte público. La pestaña
 * pedida en el link manda; si no hay, un tramo por horario en el link (desde la portada o desde el
 * aeropuerto) abre el transporte público, y si no, arranca por el aeropuerto, igual que «Reservar» del panel.
 */
export function servicioDeRutas({ pedido, hayAeropuerto, query }: {
  pedido?: string; hayAeropuerto: boolean;
  query: { from?: string; to?: string; tramos?: string; scheduleId?: string };
}): ServicioWeb {
  if (pedido === "especial") return pedido;
  if (!hayAeropuerto) return "transporte";
  if (pedido === "aeropuerto" || pedido === "transporte") return pedido;
  return [query.from, query.to, query.tramos, query.scheduleId].some(valor => valor?.trim()) ? "transporte" : "aeropuerto";
}
