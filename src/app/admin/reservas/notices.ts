/**
 * Volver al listado con un aviso, conservando los filtros con los que se venía (19-nov): validar
 * varios comprobantes seguidos no puede obligar a rearmar la cola después de cada uno.
 *
 * El `query` sale del `listQuery` que mandan los formularios del listado, nunca de la URL.
 */
export function reservationNotice(path: string, message: string, query = "") {
  const params = new URLSearchParams(query);
  params.set("notice", message);
  return `${path}?${params.toString()}`;
}

/** Reconstruye el destino interno a partir de los filtros de la pantalla contable. */
export function volverACobros(contexto: unknown, aviso?: string) {
  if (typeof contexto !== "string" || contexto.length > 4096) return null;
  const filtros = new URLSearchParams(contexto);
  const month = filtros.get("month") ?? "";
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) return null;
  const query = new URLSearchParams({ month });
  const seccion = filtros.get("seccion");
  if (seccion === "dia" || (seccion === "resumen" && !filtros.has("pendientes"))) {
    if (seccion === "dia") {
      const fecha = filtros.get("fecha") ?? "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !fecha.startsWith(month + "-")) return null;
      query.set("seccion", "dia");
      query.set("fecha", fecha);
    }
    if (aviso) query.set("notice", aviso);
    return "/admin/contabilidad?" + query + (seccion === "dia" ? "#cont-d-ingresos" : "#cont-r-ingresos");
  }
  const ingresos = seccion === "ingresos";
  if (ingresos) {
    query.set("seccion", "ingresos");
    for (const clave of ["vista", "semana", "dia", "desde", "hasta", "qIngresos", "driverId", "servicioIngreso", "estadoIngreso", "pageIngresos", "pageSize", "ordenIngresos", "dirIngresos", "colsIngresos"]) {
      for (const valor of filtros.getAll(clave)) query.append(clave, valor);
    }
  } else {
    const servicio = filtros.get("pendientes");
    if (!servicio || !["aeropuerto", "publico", "chapelco"].includes(servicio)) return null;
    query.set("pendientes", servicio);
    const pagina = filtros.get("paginaCobros");
    if (pagina && /^[1-9]\d{0,5}$/.test(pagina)) query.set("paginaCobros", pagina);
  }
  if (aviso) query.set("notice", aviso);
  return `/admin/contabilidad?${query}#${ingresos ? "ingresos" : "pendientes-de-cobro"}`;
}
