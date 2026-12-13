import { RangoContinuo } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import { ConcesionesNav } from "@/components/concesiones-nav";
import { ChipsDeFiltro, SelectorDeVista } from "@/components/modulo/modulo";
import { TemporalField } from "@/components/temporal/temporal-field";
import { ListPeriods } from "@/components/service-agenda/list-periods";
import { MonthToolbar } from "@/components/service-agenda/month-toolbar";
import { tituloMes } from "@/components/service-agenda/calendar";
import type { calendarMonth } from "@/lib/admin/monthly-calendar";
import agenda from "@/components/service-agenda/agenda.module.css";
import calendar from "@/components/service-agenda/month.module.css";
import { base, monthPath, schoolHref, schoolQuery, statuses, type SchoolFilters } from "./view";
import { matchesStatus, type ServiceDays } from "./agenda-data";
import styles from "./agenda.module.css";

const dayName = new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: "UTC" });
const names = { listo: "Listos", falta: "Falta asignar", revisar: "Para revisar", choque: "Choques" } as const;

export function SchoolActions({ date, tipo }: { date: string; tipo: SchoolFilters["tipo"] }) {
  return <div className={styles.actions}>
    <Link className="ghost-button" href={base + "/importar"} aria-label="Importar" title="Importar">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5" /></svg>
      <span>Importar</span>
    </Link>
    <Link className="button" href={base + "/nuevo?fecha=" + date + (tipo ? "&tipo=" + tipo : "")}>Nuevo servicio</Link>
  </div>;
}

function FilterForm({ filters, month }: { filters: SchoolFilters; month?: string }) {
  const { tipo, agrupar, filtro, q, fecha, referencia } = filters;
  const clear = schoolHref(filters, { fecha: null, q: "", filtro: "todos", pagina: 1 }, month);
  return <form action={month ? monthPath : base} role="search" className="admin-form-grid plain-card" key={schoolHref(filters, {}, month)}>
    {!month && filters.vista !== "todos" && <input type="hidden" name="vista" value={filters.vista} />}
    {tipo && <input type="hidden" name="tipo" value={tipo} />}
    {agrupar && <input type="hidden" name="agrupar" value={agrupar} />}
    {month && <input type="hidden" name="mes" value={month} />}
    {!month && referencia && <input type="hidden" name="referencia" value={referencia} />}
    <label>Recorrido, chofer, nave o acompañante<input type="search" name="q" placeholder="Buscar…" defaultValue={q} /></label>
    {!month && <TemporalField kind="date" name="fecha" label="Fecha del servicio" defaultValue={fecha ?? ""} />}
    <label>Estado<select name="filtro" defaultValue={filtro}>
      <option value="todos">Todos</option>
      {Object.entries(statuses).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select></label>
    <div className="inline-actions">
      <button type="submit" className="ghost-button">Filtrar</button>
      {(q || fecha || filtro !== "todos") && <Link href={clear}>Limpiar filtros</Link>}
    </div>
  </form>;
}

type ControlsProps = {
  filters: SchoolFilters;
  today: string;
  month?: ReturnType<typeof calendarMonth>;
  days: ServiceDays;
  total: number;
  totalPages: number;
  offset: number;
  size: number;
};
export function SchoolControls({ filters, today, month, days, total, totalPages, offset, size }: ControlsProps) {
  const { fecha, tipo, q, filtro, agrupar } = filters;
  const key = month?.key;
  const focus = (fecha || filters.referencia || today).slice(0, 7);
  const url = (changes: Partial<SchoolFilters>) => schoolHref(filters, changes, key);
  const query = schoolQuery(filters, { pagina: 1 });
  const filterCount = Number(!!q) + Number(!!fecha) + Number(filtro !== "todos");
  const showCounts = !!month || totalPages === 1;
  const rows = [...days.values()].flat();
  const form = <FilterForm filters={filters} month={key} />;
  return <>
    <div className={agenda.views}>
      <SelectorDeVista actual={month ? "mes" : "listado"} opciones={[
        { id: "listado", etiqueta: "Listado", href: schoolHref(filters, { fecha: null, pagina: 1, referencia: null }) },
        { id: "mes", etiqueta: "Mes", href: schoolHref(filters, {}, key ?? focus) }
      ]} />
      <ChipsDeFiltro etiqueta="Agrupar" actual={agrupar || "dia"} filtros={[
        { id: "dia", etiqueta: "Por día", href: url({ agrupar: "" }) },
        { id: "chofer", etiqueta: "Por chofer", href: url({ agrupar: "chofer" }) }
      ]} />
    </div>
    <div className={styles.types}>
      <div className={month ? undefined : agenda.listShortcuts}>
        {!month && <ListPeriods active={fecha ? null : filters.vista} allLabel="Todas las fechas"
          href={vista => url({ vista, fecha: null, referencia: null, pagina: 1 })} />}
        <ConcesionesNav actual={tipo ?? "todos"} mes={key} query={query.toString()} />
      </div>
      {!month && <details className={styles.filters} key={url({})} open={!!q || undefined}>
        <summary className={agenda.toggle} aria-label="Filtros">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4m4 0h10M3 17h10m4 0h4" /><circle cx="9" cy="7" r="2" /><circle cx="15" cy="17" r="2" /></svg>
          Filtros{filterCount > 0 && <span>{filterCount}</span>}
        </summary>
        <div className={calendar.filters}>{form}</div>
      </details>}
    </div>
    {month && <MonthToolbar key={query.toString()} month={month.key} path={monthPath} previous={month.previous} next={month.next}
      label={tituloMes(month.range.gte)} current={today.slice(0, 7)} query={query.toString()} filterCount={filterCount} showFilters={!!q}>
      <div className={styles.monthForm}>{form}</div>
    </MonthToolbar>}
    <div className={calendar.overview} id="listado-del-dia">
      <div className={calendar.totals} aria-live="polite">
        <strong>{!showCounts && <><RangoContinuo pagina={filters.pagina} desde={offset + 1} hasta={offset + size} /> de </>}{total} {total === 1 ? "servicio" : "servicios"}</strong>
        {fecha ? <Link className={styles.dateFilter} href={url({ fecha: null, pagina: 1 })} aria-label="Ver todas las fechas" title="Ver todas las fechas">
          {dayName.format(new Date(fecha))} ×
        </Link> : total > 0 && showCounts && <span>en {days.size} {days.size === 1 ? "día" : "días"}</span>}
      </div>
      <nav className={calendar.legend} aria-label="Filtrar por estado">
        {(Object.keys(names) as (keyof typeof names)[]).map(status => {
          const active = status === filtro;
          return <Link key={status} href={url({ filtro: active ? "todos" : status, pagina: 1 })} scroll={false} prefetch={false}
            aria-current={active ? "true" : undefined} data-status={status} title={active ? "Quitar filtro de estado" : names[status]}>
            <i className={calendar.dot} />{names[status]}
            {showCounts && (filtro === "todos" || active) && <b>{active ? total : rows.filter(row => matchesStatus(row, status)).length}</b>}
            {active && <span aria-hidden="true">×</span>}
          </Link>;
        })}
      </nav>
    </div>
    {!total && <div className={calendar.empty} role="status">
      {q || filtro !== "todos" ? "No hay servicios con esos filtros." : fecha || filters.vista === "hoy" ? "No hay servicios de Concesiones para este día."
        : filters.vista === "pasados" ? "No hay servicios anteriores a hoy." : filters.vista === "proximos" ? "No hay servicios programados desde hoy."
        : month ? "No hay servicios de Concesiones este mes." : "No hay servicios de Concesiones."}
      {(q || filtro !== "todos" || fecha || tipo) && <Link href={url({ fecha: null, tipo: null, pagina: 1, q: "", filtro: "todos" })}>Limpiar filtros</Link>}
    </div>}
  </>;
}
