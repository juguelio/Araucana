import type { BoardArea, BoardRow } from "@/lib/operations/day-board";

export const AREA_LABEL: Record<BoardArea, string> = { RUTA: "Ruta", AEROPUERTO: "Aeropuerto", CHAPELCO: "Chapelco", ESPECIAL: "Viaje especial" };

const hour = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function boardTime(row: BoardRow) {
  return row.at ? hour.format(row.at) : row.timeText ?? row.atLabel;
}

export function boardStatus(row: BoardRow) {
  if (row.programmed) return "Programada sin pasajeros";
  if (row.overbooked) return "Sobrecupo";
  if (row.missingVehicle) return "Sin nave";
  if (row.missingDriver) return "Sin chofer";
  return row.status ?? "Asignada";
}

export function boardCard(row: BoardRow, date: string, admin: boolean, publicRoute: boolean) {
  const special = row.area === "ESPECIAL";
  const query = new URLSearchParams({ date, key: row.key });
  const time = boardTime(row);
  return {
    id: row.key, title: row.title, hour: time, statusKey: row.area,
    href: row.area === "RUTA" && !admin ? row.href + "/planilla" : row.href,
    detailHref: special ? row.href + "/detalle?fecha=" + date :
      publicRoute ? "/admin/servicio-publico/" + row.serviceId + "/detalle" :
      "/admin/salidas-del-dia/detalle?" + query,
    detail: [AREA_LABEL[row.area], time, row.title, row.detail, boardStatus(row), row.passengers + " pax",
      ...row.units.flatMap(u => [u.vehicleName, u.driverName])].filter(Boolean).join(" · ")
  };
}
