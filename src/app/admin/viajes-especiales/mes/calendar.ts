export const estadosMes = {
  CONFIRMED: "Confirmados",
  PENDING: "Pendientes",
  COMPLETED: "Realizados",
  CANCELLED: "Cancelados"
} as const;

type Evento = { id: string; status: string };

// Un mismo viaje puede ocupar varias fechas y figurar bajo más de un chofer.
export function resumenMes(dias: Iterable<readonly [string, readonly Evento[]]>) {
  const viajes = new Set<string>();
  const fechas = new Set<string>();
  const porEstado = new Map<string, number>();
  for (const [fecha, eventos] of dias) {
    if (eventos.length) fechas.add(fecha);
    for (const { id, status } of eventos) {
      if (viajes.has(id)) continue;
      viajes.add(id);
      porEstado.set(status, (porEstado.get(status) ?? 0) + 1);
    }
  }
  return { total: viajes.size, dias: fechas.size, porEstado };
}

export function ordenarSalidas<T extends { hour: string; title: string }>(cards: T[]) {
  return [...cards].sort((a, b) => (a.hour || "24:00").localeCompare(b.hour || "24:00") || a.title.localeCompare(b.title, "es"));
}
