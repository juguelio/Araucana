import Link from "next/link";
import { tituloMes } from "@/components/service-agenda/calendar";
import { MonthGrid } from "@/components/service-agenda/month-grid";
import { MonthToolbar } from "@/components/service-agenda/month-toolbar";
import agenda from "@/components/service-agenda/agenda.module.css";
import styles from "@/components/service-agenda/month.module.css";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { normalizarBusqueda } from "@/lib/booking/admin-filters";
import { terminalDe } from "@/lib/public-service/board";
import { BoardViews } from "./board-views";
import { AREA_LABEL, boardCard } from "./board-calendar-data";
import { boardForDate, loadBoardRange } from "./board-data";
import { matchesBoardFilter, type boardFilter } from "./board-filter";

const path = "/admin/salidas-del-dia";

export async function BoardCalendar({ date, today, month, filter, params, admin }: {
  date: string; today: string; month?: string; filter: ReturnType<typeof boardFilter>;
  params: { area?: string; q?: string; nave?: string }; admin: boolean;
}) {
  const period = calendarMonth(month ?? date.slice(0, 7), today, date);
  const label = tituloMes(period.range.gte);
  const area = Object.keys(AREA_LABEL).find(key => key === params.area);
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const search = normalizarBusqueda(q);
  const nave = typeof params.nave === "string" ? params.nave : "";
  const query = new URLSearchParams({ vista: "mes" });
  if (area) query.set("area", area);
  if (filter) query.set("falta", filter);
  if (q) query.set("q", q);
  if (nave) query.set("nave", nave);
  const clear = path + "?vista=mes&mes=" + period.key;
  const data = await loadBoardRange(period.days[0], period.days[period.days.length - 1]);
  const publicIds = new Set(data.schedules.filter(({ route }) =>
    route.isActive && route.bookingMode === "SEATED" && terminalDe(route.from)).map(s => s.id));
  const vehicles = new Map<string, string>();
  const counts = new Map<string, number>();
  const days = period.days.map(date => {
    const rows = boardForDate(data, date).rows;
    for (const row of rows) for (const unit of row.units) vehicles.set(unit.vehicleId, unit.vehicleName);
    const cards = rows.filter(row => {
      if (!matchesBoardFilter(row, filter) || (nave && !row.units.some(u => u.vehicleId === nave))) return false;
      if (search && !normalizarBusqueda([row.title, row.detail, ...row.units.map(u => u.driverName)].join(" ")).includes(search)) return false;
      counts.set(row.area, (counts.get(row.area) ?? 0) + 1);
      return !area || row.area === area;
    }).map(row => boardCard(row, date, admin, row.area === "RUTA" && publicIds.has(row.serviceId)));
    return { date, cards, href: path + "?date=" + date + (filter ? "&falta=" + filter : "") };
  });
  const total = days.reduce((n, day) => n + day.cards.length, 0);
  const busy = days.filter(day => day.cards.length).length;
  const filterCount = query.size - 1;
  return <div className={`${agenda.week} ${styles.month}`}>
    <BoardViews dateKey={period.selected} active="mes" />
    <MonthToolbar path={path} key={query.toString()} month={period.key} previous={period.previous} next={period.next}
      label={label} current={today.slice(0, 7)} query={query.toString()} filterCount={filterCount} showFilters={Boolean(q || nave || filter)}>
      <form action={path} className="admin-form-grid plain-card admin-section">
        <input type="hidden" name="vista" value="mes" />
        <input type="hidden" name="mes" value={period.key} />
        {area && <input type="hidden" name="area" value={area} />}
        <label>Servicio, recorrido o chofer<input type="search" name="q" defaultValue={q} /></label>
        <label>Asignación<select name="falta" defaultValue={filter ?? ""}>
          <option value="">Todas</option><option value="todo">Con pendientes</option>
          <option value="nave">Sin nave</option><option value="chofer">Sin chofer</option><option value="sobrecupo">Sobrecupo</option>
        </select></label>
        <label>Nave<select name="nave" defaultValue={nave}>
          <option value="">Todas</option>
          {nave && !vehicles.has(nave) && <option value={nave}>Sin salidas este mes</option>}
          {[...vehicles].sort((a,b) => a[1].localeCompare(b[1])).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <div className="inline-actions"><button type="submit" className="ghost-button">Filtrar</button>
          {filterCount > 0 && <Link href={clear}>Limpiar filtros</Link>}</div>
      </form>
    </MonthToolbar>
    <div className={styles.overview}>
      <div className={styles.totals} aria-live="polite">
        <strong>{total} {total === 1 ? "salida" : "salidas"}</strong>
        {busy > 0 && <span>en {busy} {busy === 1 ? "día" : "días"}</span>}
      </div>
      <nav className={styles.legend} aria-label="Filtrar por servicio">
        {Object.entries(AREA_LABEL).map(([key, name]) => {
          const url = new URLSearchParams(query);
          url.set("mes", period.key);
          if (area === key) url.delete("area");
          else url.set("area", key);
          return <Link key={key} href={path + "?" + url} scroll={false} prefetch={false} data-status={key}
            aria-current={area === key ? "true" : undefined}>
            <i className={styles.dot} />{name}<b>{counts.get(key) ?? 0}</b>{area === key && <span aria-hidden="true">×</span>}
          </Link>;
        })}
      </nav>
    </div>
    {!total && <div role="status" className={styles.empty}>
      {filterCount ? <>No hay salidas con esos filtros. <Link href={clear}>Limpiar filtros</Link></> : "No hay salidas este mes."}
    </div>}
    <MonthGrid start={period.range.gte} today={today} label={label} singular="salida" plural="salidas" days={days} />
  </div>;
}
