import Link from "next/link";
import { ChipsDeFiltro, SelectorDeVista } from "@/components/modulo/modulo";
import { tituloMes } from "@/components/service-agenda/calendar";
import { ListPeriods } from "@/components/service-agenda/list-periods";
import { MonthToolbar } from "@/components/service-agenda/month-toolbar";
import { TemporalField } from "@/components/temporal/temporal-field";
import type { calendarMonth } from "@/lib/admin/monthly-calendar";
import { resumenDeSalidas, TERMINALES } from "@/lib/public-service/board";
import type { loadPublicAgenda } from "./agenda-data";
import { base, departureCount, monthPath, publicHref, publicQuery, statuses, type PublicFilters } from "./view";
import agenda from "@/components/service-agenda/agenda.module.css";
import calendar from "@/components/service-agenda/month.module.css";
import styles from "./agenda.module.css";

export function PublicActions() {
  return <div className={styles.actions}>
    <Link className="ghost-button" href="/admin/salidas-del-dia" aria-label="Salidas del día" title="Salidas del día">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 10h18M8 15h8" /></svg>
      <span>Salidas del día</span>
    </Link>
    <Link className="button" href="/admin/reservas/nueva?servicio=regular">Vender pasaje</Link>
  </div>;
}

function FilterForm({ filters, month }: { filters: PublicFilters; month?: string }) {
  const { terminal, agrupar, estado, q, fecha, referencia, vista } = filters;
  const clear = publicHref(filters, { fecha: null, q: "", estado: "", pagina: 1 }, month);
  return <form action={month ? monthPath : base} role="search" className="admin-form-grid plain-card" key={publicHref(filters, {}, month)}>
    {!month && vista !== "todos" && <input type="hidden" name="vista" value={vista} />}
    {terminal && <input type="hidden" name="terminal" value={terminal} />}
    {agrupar && <input type="hidden" name="agrupar" value={agrupar} />}
    {month && <input type="hidden" name="mes" value={month} />}
    {!month && referencia && <input type="hidden" name="referencia" value={referencia} />}
    <label>Recorrido, nave o chofer<input type="search" name="q" placeholder="Buscar…" maxLength={120} defaultValue={q} /></label>
    {!month && <TemporalField label="Fecha de salida" kind="date" name="fecha" defaultValue={fecha ?? ""} />}
    <label>Estado<select name="estado" defaultValue={estado}>
      <option value="">Todos</option>
      {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      <option value="sin-asignar">Falta asignar</option>
    </select></label>
    <div className="inline-actions">
      <button type="submit" className="ghost-button">Filtrar</button>
      {(q || fecha || estado) && <Link href={clear}>Limpiar filtros</Link>}
    </div>
  </form>;
}

type Controls = {
  filters: PublicFilters; today: string; month?: ReturnType<typeof calendarMonth>;
  result: Awaited<ReturnType<typeof loadPublicAgenda>>;
};
const dayName = new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: "UTC" });
export function PublicControls({ filters, today, month, result }: Controls) {
  const { fecha, agrupar, q, estado, terminal } = filters;
  const { days, total, totalPages, offset, size } = result;
  const key = month?.key;
  const url = (changes: Partial<PublicFilters>) => publicHref(filters, changes, key);
  const focus = (fecha ?? filters.referencia ?? today).slice(0, 7);
  const count = Number(!!q) + Number(!!estado) + Number(!!fecha);
  const form = <FilterForm filters={filters} month={key} />;
  const query = publicQuery(filters, true).toString();
  const rows = [...days.values()].flat();
  const summary = resumenDeSalidas(rows);
  const forSale = rows.reduce((total, row) => total + (row.vendible ? row.libres : 0), 0);
  const paged = !month && totalPages > 1;
  return <>
    <div className={agenda.views}>
      <SelectorDeVista actual={month ? "mes" : "listado"} opciones={[
        { id: "listado", etiqueta: "Listado", href: publicHref(filters, { fecha: null, pagina: 1, referencia: null }) },
        { id: "mes", etiqueta: "Mes", href: publicHref(filters, {}, key ?? focus) }
      ]} />
      <ChipsDeFiltro etiqueta="Agrupar" actual={agrupar || "dia"} filtros={[
        { id: "dia", etiqueta: "Por día", href: url({ agrupar: "" }) },
        { id: "chofer", etiqueta: "Por chofer", href: url({ agrupar: "chofer" }) }
      ]} />
    </div>
    <div className={styles.shortcuts}>
      <div className={month ? undefined : agenda.listShortcuts}>
        {!month && <ListPeriods active={fecha ? null : filters.vista} allLabel="Todas las fechas"
          href={vista => url({ vista, fecha: null, referencia: null, pagina: 1 })} />}
        <nav className={styles.terminals} aria-label="Terminal">
          <Link href={url({ terminal: null, pagina: 1 })} aria-current={!terminal ? "page" : undefined}>Todas</Link>
          {TERMINALES.map(t => <Link key={t.clave} href={url({ terminal: t.clave, pagina: 1 })}
            title={t.nombre} aria-current={terminal === t.clave ? "page" : undefined}>{t.corto}</Link>)}
        </nav>
      </div>
      {!month && <details className={styles.filters} key={url({})} open={!!q || estado === "sin-asignar" || undefined}>
        <summary className={agenda.toggle} aria-label="Filtros">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4m4 0h10M3 17h10m4 0h4" /><circle cx="9" cy="7" r="2" /><circle cx="15" cy="17" r="2" /></svg>
          Filtros{count > 0 && <span>{count}</span>}
        </summary>
        <div className={calendar.filters}>{form}</div>
      </details>}
    </div>
    {month && <MonthToolbar key={query} month={month.key} path={monthPath} previous={month.previous} next={month.next}
      label={tituloMes(month.range.gte)} current={today.slice(0, 7)} query={query} filterCount={count} showFilters={!!q || estado === "sin-asignar"}>
      <div className={styles.monthForm}>{form}</div>
    </MonthToolbar>}
    <div className={calendar.overview} id="listado-del-dia">
      <div className={calendar.totals} aria-live="polite">
        <strong>{paged && (offset + 1) + "–" + (offset + size) + " de "}{departureCount(total)}</strong>
        {fecha ? <Link className={styles.dateFilter} href={url({ fecha: null, pagina: 1 })} aria-label="Ver todas las fechas">
          {dayName.format(new Date(fecha))} ×
        </Link> : total > 0 && !paged && <span>en {days.size} {days.size === 1 ? "día" : "días"}</span>}
        {!!total && <span className={styles.capacity}>
          {summary.pasajeros} {summary.pasajeros === 1 ? "pasajero" : "pasajeros"} · {forSale} {forSale === 1 ? "lugar" : "lugares"} a la venta{paged && " en esta página"}
        </span>}
      </div>
      <nav className={calendar.legend} aria-label="Filtrar por estado">
        {Object.entries(statuses).map(([status, label]) => {
          const active = status === estado;
          return <Link key={status} href={url({ estado: active ? "" : status, pagina: 1 })} scroll={false} prefetch={false}
            aria-current={active ? "true" : undefined} data-status={status} title={active ? "Quitar filtro de estado" : label}>
            <i className={calendar.dot} />{label}
            {!paged && (!estado || active) && <b>{rows.filter(row => row.estado === status).length}</b>}
            {active && <span aria-hidden="true">×</span>}
          </Link>;
        })}
      </nav>
    </div>
    {!total && <div className={calendar.empty} role="status">
      {q || estado || terminal ? "No hay salidas con esos filtros." : month ? "No hay salidas de Servicio público este mes."
        : fecha || filters.vista === "hoy" ? "No hay salidas de Servicio público para este día."
        : filters.vista === "pasados" ? "No hay salidas anteriores a hoy." : filters.vista === "proximos" ? "No hay salidas desde hoy."
        : "No hay salidas de Servicio público."}
      {(q || estado || terminal || fecha) && <Link href={url({ terminal: null, fecha: null, pagina: 1, q: "", estado: "" })}>Limpiar filtros</Link>}
    </div>}
  </>;
}
