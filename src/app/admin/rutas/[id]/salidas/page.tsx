import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { ServicePublicNav } from "@/components/service-public-nav";
import { SelectorDeVista } from "@/components/modulo/modulo";
import { AgendaDate } from "@/components/service-agenda/agenda-date";
import { MonthGrid } from "@/components/service-agenda/month-grid";
import { MonthToolbar } from "@/components/service-agenda/month-toolbar";
import agenda from "@/components/service-agenda/agenda.module.css";
import calendar from "@/components/service-agenda/month.module.css";
import { ScheduleDialog } from "./schedule-dialog";
import { Paginador } from "@/components/admin-list/paginador";
import { alternarOrden, flechaDeOrden, hrefConOrden, hrefDePagina, leerOrden, leerPagina, paginar } from "@/lib/admin/list-order";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { listAdminSchedules } from "@/lib/booking/repository";
import { vehicleLabel } from "@/lib/booking/schedule-vehicle";
import { publicServiceRouteWhere } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { ScheduleCard, statusLabel } from "./schedule-card";
import {
  COLUMNAS_SALIDAS,
  ORDEN_INICIAL_SALIDAS,
  ordenarSalidas,
  vistaDeSalidas,
  vistasDeSalidas,
  type VistaSalidas,
  type ColumnaSalida
} from "./lista";
import "./salidas.css";


/** Salidas por página de la lista (issue #192): la ruta más cargada tiene 124 en un mes. */
const POR_PAGINA = 50;

/** Cómo se nombra cada columna en el resumen de la lista («ordenada por…»). */
const etiquetasDeOrden: Record<ColumnaSalida, string> = {
  fecha: "fecha y hora",
  nave: "nave",
  estado: "estado",
  cupo: "lugares libres"
};

type RouteSchedulesPageProps = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ month?: string; mes?: string; dia?: string; salida?: string; notice?: string; vista?: string; orden?: string; dir?: string; page?: string }>;
};

const shortDateFormatter = new Intl.DateTimeFormat("es-AR", {
  weekday: "short",
  day: "2-digit",
  month: "short",
  timeZone: "America/Argentina/Salta"
});

const timeFormatter = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "America/Argentina/Salta"
});

function todayKey() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Salta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function dateKey(value: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Salta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(value);
}

function validMonth(value?: string) {
  return value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : todayKey().slice(0, 7);
}

function monthTitle(month: string) {
  return new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "America/Argentina/Salta" })
    .format(new Date(`${month}-15T12:00:00-03:00`));
}

function calendarDays(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const count = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

function monthOffset(month: string, offset: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1, 12));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default async function RouteSchedulesPage({ params, searchParams }: RouteSchedulesPageProps) {
  const sessionUser = await getCurrentAdminOrRedirect();
  const { id } = await params;
  const query = await searchParams;
  const [route, schedules] = await Promise.all([
    prisma.travelRoute.findUnique({ where: { id, ...publicServiceRouteWhere }, select: { id: true, from: true, to: true, via: true, category: true } }),
    // Sólo las salidas de esta ruta: antes traía las de todas las rutas y filtraba acá.
    listAdminSchedules({ routeId: id })
  ]);

  if (!route) {
    notFound();
  }

  const routeSchedules = schedules.filter((schedule) => schedule.routeId === route.id);
  const today = todayKey();
  const upcomingSchedules = routeSchedules.filter((schedule) => dateKey(schedule.departureAt) >= today);
  const nextSchedule = upcomingSchedules[0];
  const openSchedules = routeSchedules.filter((schedule) => schedule.status === "OPEN" || schedule.status === "DOCUMENTATION").length;
  const availableSeats = routeSchedules.reduce((total, schedule) => total + schedule.availableSeats, 0);
  const totalSeats = routeSchedules.reduce((total, schedule) => total + schedule.totalSeats, 0);
  const month = validMonth(query?.mes ?? query?.month);
  const days = calendarDays(month);
  const schedulesByDay = new Map<string, typeof routeSchedules>();

  for (const schedule of routeSchedules) {
    const key = dateKey(schedule.departureAt);
    const daySchedules = schedulesByDay.get(key) ?? [];
    daySchedules.push(schedule);
    schedulesByDay.set(key, daySchedules);
  }

  // Issue #192: la misma lista de salidas, en calendario (programar) o en lista paginada (encontrar).
  const urlParams = { vista: query?.vista, orden: query?.orden, dir: query?.dir, mes: month };
  const texto = (valor: string | undefined) => (typeof valor === "string" ? valor : undefined);
  const base = `/admin/rutas/${route.id}/salidas`;
  const vista = vistaDeSalidas(texto(urlParams.vista));
  const orden = leerOrden(COLUMNAS_SALIDAS, ORDEN_INICIAL_SALIDAS, { orden: texto(urlParams.orden), dir: texto(urlParams.dir) });
  const rango = paginar(ordenarSalidas(routeSchedules, orden), leerPagina(query?.page), POR_PAGINA);
  const hrefVista = (destino: VistaSalidas) =>
    hrefDePagina(base, { ...urlParams, vista: destino === "calendario" ? "" : destino }, 1);

  const groups: { date: string; items: typeof routeSchedules }[] = [];
  // Agrupar sólo fechas contiguas para respetar también el orden por nave, estado o cupo.
  for (const item of rango.items) {
    const date = dateKey(item.departureAt);
    const last = groups.at(-1);
    if (last?.date === date) last.items.push(item);
    else groups.push({ date, items: [item] });
  }
  const monthHref = `${base}?mes=${month}`;
  const dayHref = (date: string) => `${monthHref}&dia=${date}`;
  const selected = days.find(date => date === query?.dia);
  const selectedItems = selected ? schedulesByDay.get(selected) ?? [] : [];
  const focused = selectedItems.find(item => item.id === query?.salida);
  const monthDays = days.map(date => ({
    date, href: dayHref(date),
    cards: (schedulesByDay.get(date) ?? []).map(item => {
      const hour = timeFormatter.format(item.departureAt);
      const title = `${item.availableSeats}/${item.totalSeats} libres · ${item.vehicleName}`;
      return { id: item.id, hour, title, statusKey: item.status,
        detail: `${hour} · ${title} · ${statusLabel(item.status)}`, href: `${dayHref(date)}&salida=${item.id}` };
    })
  }));
  const busyDays = monthDays.filter(day => day.cards.length).length;
  const monthCount = monthDays.reduce((sum, day) => sum + day.cards.length, 0);
  return (
    <AdminShell role={sessionUser.role}
      title={`${route.from} → ${route.to}`}
      eyebrow="Servicio público · Salidas"
      notice={query?.notice}
      action={
        <div className="inline-actions">
          <Link className="ghost-button" href="/admin/rutas">Volver a rutas</Link>
          <Link className="button" href={`/admin/rutas/${route.id}/salidas/nueva?date=${today}`}>Agregar salida</Link>
        </div>
      }
    >
      <ServicePublicNav actual="rutas" />
      <section className={`${agenda.week} ${calendar.month}`} aria-label="Salidas de la ruta">
        <div className={agenda.views}>
          <SelectorDeVista actual={vista} opciones={(Object.keys(vistasDeSalidas) as VistaSalidas[]).map(id =>
            ({ id, etiqueta: vistasDeSalidas[id], href: hrefVista(id) }))} />
          <span className="salidas-ruta-meta">{[route.category, route.via].filter(Boolean).join(" · ")}</span>
        </div>
        {vista === "lista" ? <>
          <nav className="salidas-orden" aria-label="Ordenar salidas">
            Ordenar por
            {COLUMNAS_SALIDAS.map(col => <Link key={col} className={`dia-chip${orden.columna === col ? " activo" : ""}`}
              aria-current={orden.columna === col || undefined} href={hrefConOrden(base, urlParams, alternarOrden(orden, col))}>
              {etiquetasDeOrden[col]} {flechaDeOrden(orden, col) ?? "↕"}
            </Link>)}
          </nav>
          <div className="salidas-resumen">
            <strong>{routeSchedules.length} salidas</strong>
            <span>{upcomingSchedules.length} desde hoy</span>
            <span>{openSchedules} disponibles</span>
            <span>{availableSeats}/{totalSeats} lugares libres</span>
            {nextSchedule && <Link href={`${base}/${nextSchedule.id}`}>Próxima salida · {shortDateFormatter.format(nextSchedule.departureAt)} · {timeFormatter.format(nextSchedule.departureAt)}</Link>}
          </div>
          {!groups.length && <div className={agenda.empty}>Todavía no hay salidas cargadas para esta ruta.</div>}
          <div className={agenda.agenda}>
            <FilasContinuas pagina={rango.page}>{groups.map(({ date, items }) => <article key={items[0].id} className={agenda.day} data-date={date}>
              <AgendaDate date={date} today={today} count={`${items.length} ${items.length === 1 ? "salida" : "salidas"}`} />
              <div className={agenda.trips}>
                {items.map(item => <div key={item.id} className={agenda.trip}>
                  <Link className={agenda.tripLink} href={`${base}/${item.id}`} prefetch={false}>
                    <span className={agenda.time}><time dateTime={item.departureAt.toISOString()}>{timeFormatter.format(item.departureAt)}</time></span>
                    <span className={agenda.route}>
                      <strong>{vehicleLabel({ name: item.vehicleName, licensePlate: item.vehiclePlate, internalNumber: item.vehicleInternalNumber })}</strong>
                      <span className={agenda.description}>{!!item.extraVehicleNames?.length && <small>+ {item.extraVehicleNames.join(" + ")}</small>}
                      <small>Ver salida →</small></span>
                    </span>
                  </Link>
                  <span className={agenda.fleet}>{item.availableSeats}/{item.totalSeats} lugares libres</span>
                  <span className="salidas-estado" data-status={item.status}><i className={calendar.dot} />{statusLabel(item.status)}</span>
                </div>)}
              </div>
            </article>)}</FilasContinuas>
          </div>
          <Paginador {...rango} hrefPagina={numero => hrefDePagina(base, urlParams, numero)} etiqueta="salidas de la ruta" />
        </> : <>
          <MonthToolbar path={base} month={month} previous={monthOffset(month, -1)} next={monthOffset(month, 1)}
            label={monthTitle(month)} current={today.slice(0, 7)} query="" filterCount={0} showFilters={false} />
          <div className={calendar.overview}>
            <div className={calendar.totals}><strong>{monthCount} {monthCount === 1 ? "salida" : "salidas"}</strong>
              <span>{busyDays === 1 ? "en 1 día" : `en ${busyDays} días`}</span>
            </div>
            <div className="salidas-leyenda">{["OPEN", "DOCUMENTATION", "CLOSED"].map(status =>
              <span key={status} data-status={status}><i className={calendar.dot} />{statusLabel(status)}</span>)}</div>
          </div>
          <MonthGrid days={monthDays} start={new Date(`${month}-01T12:00:00Z`)} today={today}
            label={monthTitle(month)} singular="salida" plural="salidas" pageDialogs />
          {selected && <ScheduleDialog title={new Date(`${selected}T12:00:00Z`).toLocaleDateString("es-AR", { dateStyle: "full" })}
            route={`${route.from} → ${route.to}`} closeHref={monthHref}>
            {(focused ? [focused] : selectedItems).map(item => <ScheduleCard key={item.id} schedule={item}
              routeId={route.id} timeLabel={timeFormatter.format(item.departureAt)} />)}
            {!selectedItems.length && <p>No hay salidas programadas para este día.</p>}
            <div className="inline-actions">
              <Link className="button" href={`${base}/nueva?date=${selected}`}>Agregar salida</Link>
              {focused && selectedItems.length > 1 && <Link href={dayHref(selected)} scroll={false}>Ver todas las salidas del día</Link>}
            </div>
          </ScheduleDialog>}
        </>}
      </section>
    </AdminShell>
  );
}
