/** Una salida cuenta una sola vez por chofer, aunque comparta varias naves con él. */
export function groupAgendaByDriver<T extends { units: { driverId: string | null }[] }>(
  days: Map<string, T[]>, driverName: (unit: T["units"][number]) => string
) {
  const drivers = new Map<string, { clave: string; nombre: string; total: number; dias: Map<string, T[]> }>();
  for (const [date, services] of days) {
    for (const service of services) {
      const byDriver = new Map<string, T["units"][number][]>();
      for (const unit of service.units) {
        const id = unit.driverId || "sin-chofer";
        if (!byDriver.has(id)) byDriver.set(id, []);
        byDriver.get(id)!.push(unit);
      }
      for (const [clave, units] of byDriver) {
        const group = drivers.get(clave) ?? { clave, nombre: driverName(units[0]), total: 0, dias: new Map<string, T[]>() };
        if (!group.dias.has(date)) group.dias.set(date, []);
        group.dias.get(date)!.push({ ...service, units });
        group.total++;
        drivers.set(clave, group);
      }
    }
  }
  return [...drivers.values()].sort((a, b) => Number(a.clave !== "sin-chofer") - Number(b.clave !== "sin-chofer") || a.nombre.localeCompare(b.nombre, "es"));
}

/** Fechas locales ISO. Primero hoy y lo próximo, después el historial desde ayer hacia atrás. */
export function compareAgendaDates(a: string, b: string, today: string) {
  const pastA = a < today;
  const pastB = b < today;
  if (pastA !== pastB) return pastA ? 1 : -1;
  return pastA ? b.localeCompare(a) : a.localeCompare(b);
}

// Cada página conserva jornadas enteras, incluso si una sola tiene más de 50 servicios.
export function paginateDays(counts: { date: string; count: number }[], page: number, today?: string) {
  const pages: { dates: string[]; size: number; offset: number }[] = [];
  let total = 0;
  const ordered = today ? [...counts].sort((a, b) => compareAgendaDates(a.date, b.date, today)) : counts;
  for (const { date, count } of ordered) {
    if (!count) continue;
    const last = pages.at(-1);
    if (!last || last.size + count > 50) pages.push({ dates: [date], size: count, offset: total });
    else { last.dates.push(date); last.size += count; }
    total += count;
  }
  const totalPages = pages.length || 1;
  const selected = pages[Math.min(page, totalPages) - 1] ?? { dates: [], size: 0, offset: 0 };
  return { ...selected, total, totalPages };
}
