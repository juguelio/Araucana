import { FilasContinuas, RangoContinuo } from "@/components/admin-list/scroll-continuo";
import { DriverGroup } from "@/components/service-agenda/driver-group";
import { ListPeriods } from "@/components/service-agenda/list-periods";
import { TemporalField } from "@/components/temporal/temporal-field";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TripAgenda, type AgendaDay } from "./semana/trip-agenda";
import { tripCard } from "./semana/data";
import styles from "@/components/service-agenda/agenda.module.css";
import { ROTULO_DE_SERVICIOS } from "@/components/modulo/modulo";
import type { Prisma } from "@prisma/client";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { dateOnly, horaDeMinutos, localInput, statuses, tripContactLabel } from "@/lib/special-trips/data";
import { PREFIJO_PEDIDO_WEB, wherePedidoWebPendiente } from "@/lib/special-trips/pedido-web";
import { dayInterval } from "@/lib/special-trips/conflicts";
import { cantidadDias, esDeVariosDias, estadoDelDia, etiquetaRango, whereNoTerminado, whereSolapa } from "@/lib/special-trips/rango";
import {
  agruparPorMes, claveDia, condicionVista, etiquetaFecha, etiquetaGrupo, fechaDeListado, mesesConViajes, rangoMes, sumarDias,
  tonoFila, vistaDe, vistas, vistasRapidas, type Vista
} from "./listado";
import { OrdenOculto } from "@/components/admin-list/encabezado-ordenable";
import { Paginador } from "@/components/admin-list/paginador";
import { alternarOrden, flechaDeOrden, leerOrden, type OrdenDeListado } from "@/lib/admin/list-order";
import { agruparPorChofer, sinChofer } from "./por-chofer";
import { listadoHref, listadoQuery, porChofer, agendaHref, specialTripsPath as base, type TripParams } from "./view";
import { SpecialTripsViewTabs } from "./view-tabs";
import "./listado.css";

const porPagina = 50;
const listFormat = new Intl.ListFormat("es-AR");
const driverFields = { select: { id: true, name: true, email: true } } as const;

/** Columnas ordenables (issue #192). «Nave» no: un viaje puede tener varias asignadas. */
const COLUMNAS = ["fecha", "cliente", "destino", "pax", "estado"] as const;
type Columna = (typeof COLUMNAS)[number];
const ETIQUETAS: Record<Columna, string> = { fecha: "Fecha", cliente: "Cliente", destino: "Destino", pax: "Pasajeros", estado: "Estado" };

/** `orderBy` de Prisma; a igual valor sigue la fecha de la vista y, al final, el id (las páginas no se pisan). */
function orderByDe({ columna, direccion }: OrdenDeListado<Columna>, porFecha: "asc" | "desc"): Prisma.SpecialAgendaOrderByWithRelationInput[] {
  const despues: Prisma.SpecialAgendaOrderByWithRelationInput[] = [{ serviceDate: porFecha }, { client: "asc" }, { id: "asc" }];
  switch (columna) {
    case "fecha": return [{ serviceDate: direccion }, { startMinutes: { sort: "asc", nulls: "last" } }, { client: "asc" }, { id: "asc" }];
    case "cliente": return [{ client: direccion }, ...despues];
    case "destino": return [{ destinationSearch: direccion }, ...despues];
    case "pax": return [{ passengers: { sort: direccion, nulls: "last" } }, ...despues];
    case "estado": return [{ status: direccion }, ...despues];
  }
}

/** Lo que todavía no está cargado en el viaje, para verlo desde el listado sin abrir la ficha. */
function pendientesDe(trip: Parameters<typeof tripContactLabel>[0] & {
  status: string; totalCents: number | null; billingMode: string; passengers: number | null; legs: unknown;
}) {
  if (trip.status === "CANCELLED" || trip.status === "COMPLETED") return [];
  return [
    trip.totalCents === null && !["INCLUDED", "AIRPORT"].includes(trip.billingMode) ? "precio" : null,
    !tripContactLabel(trip) ? "contacto" : null,
    trip.passengers === null ? "pasajeros" : null,
    !Array.isArray(trip.legs) || trip.legs.length === 0 ? "itinerario" : null
  ].filter((x): x is string => x !== null);
}

function duration(start: Date, end: Date) {
  const minutes = Math.floor((+end - +start) / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  const remainder = minutes % 60;
  return [days && `${days} d`, hours && `${hours} h`, remainder && `${remainder} min`].filter(Boolean).join(" ");
}

export default async function SpecialTripsPage({ searchParams }: { searchParams: Promise<TripParams> }) {
  const params = await searchParams;
  const user = await getCurrentReservationsUserOrRedirect();
  const value = (key: string) => typeof params[key] === "string" ? params[key].trim() : "";
  const hoy = dateOnly(localInput(new Date()).slice(0, 10))!;
  const vista: Vista = vistaDe(value("vista"));
  const byDriver = porChofer(params);
  const mes = rangoMes(value("mes")) ? value("mes") : "";
  const q = value("q");
  const status = Object.hasOwn(statuses, value("estado")) ? value("estado") : "";
  const vehicleId = value("nave");
  /** Chip «Pedidos web»: sólo los que entraron desde /reservar y esperan cotización. */
  const soloPedidosWeb = value("pedido") === "web";
  const week = dateOnly(value("semana")) ?? hoy;
  const weekKey = (days: number) => claveDia(sumarDias(week, days));
  const { startsAt } = dayInterval(weekKey(0));
  const { startsAt: endsAt } = dayInterval(weekKey(7));
  const semanaFin = sumarDias(hoy, 7);

  // La vista fija el filtro base; un mes elegido la reemplaza por el mes completo en orden cronológico.
  const condicion = condicionVista(vista, hoy);
  const filtroMes = rangoMes(mes);
  // En AND: la vista y el mes usan su propio OR (un viaje de varios días toca más de un día) y no se pisan con la búsqueda.
  const where: Prisma.SpecialAgendaWhereInput = {
    AND: [
      filtroMes ? whereSolapa(filtroMes.gte, filtroMes.lt) : condicion.where,
      ...(status ? [{ status }] : []),
      ...(q ? [{ OR: [
        { client: { contains: q, mode: "insensitive" as const } },
        { destinationSearch: { contains: q, mode: "insensitive" as const } },
        { contactName: { contains: q, mode: "insensitive" as const } },
        { contactPhone: { contains: q } },
        { contact: { contains: q, mode: "insensitive" as const } }
      ] }] : []),
      ...(vehicleId ? [{ assignments: { some: { vehicleId } } }] : []),
      ...(soloPedidosWeb ? [wherePedidoWebPendiente()] : [])
    ]
  };
  // La vista (o el mes) fija el sentido de la fecha; un encabezado clickeado lo reemplaza.
  const porFecha = filtroMes ? "asc" : condicion.orden;
  const orden = leerOrden(COLUMNAS, { columna: "fecha", direccion: porFecha }, { orden: value("orden"), dir: value("dir") });
  const ordenElegido = Boolean(value("orden")) && orden.columna === value("orden");
  const desdeHoy = !ordenElegido && !filtroMes && (vista === "todos" || vista === "pendientes");
  const page = Math.min(10000, Math.max(1, Number.parseInt(value("pagina"), 10) || 1));
  const skip = (page - 1) * porPagina;
  function buscar(filtro: Prisma.SpecialAgendaWhereInput, offset: number, take: number, criterio = orden) {
    return prisma.specialAgenda.findMany({
      where: filtro, skip: offset, take, orderBy: orderByDe(criterio, porFecha),
      include: { assignments: {
        select: { vehicleId: true, startsAt: true, endsAt: true, driver: byDriver && driverFields, coDriver: byDriver && driverFields },
        orderBy: { startsAt: "asc" }
      } }
    });
  }
  async function viajesDePagina() {
    if (!desdeHoy) return buscar(where, skip, porPagina);
    // La página puede cruzar de los próximos viajes al historial. Se leen como máximo 50 viajes.
    const vigentes = { AND: [where, whereNoTerminado(hoy)] };
    const proximos = await buscar(vigentes, skip, porPagina);
    if (proximos.length === porPagina) return proximos;
    const saltarPasados = skip && !proximos.length ? Math.max(0, skip - await prisma.specialAgenda.count({ where: vigentes })) : 0;
    const pasados = await buscar({ AND: [where, condicionVista("pasados", hoy).where] },
      saltarPasados, porPagina - proximos.length, { columna: "fecha", direccion: "desc" });
    return [...proximos, ...pasados];
  }
  const [vehicles, trips, count, dias, agenda, conteos] = await Promise.all([
    prisma.vehicle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    viajesDePagina(),
    prisma.specialAgenda.count({ where }),
    prisma.specialAgenda.groupBy({ by: ["serviceDate"], _count: { _all: true } }),
    prisma.specialAgendaAssignment.findMany({
      where: { startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, trip: { status: { not: "CANCELLED" } }, ...(vehicleId && { vehicleId }) },
      orderBy: { startsAt: "asc" }, include: { trip: { select: { id: true, reservationCode: true, client: true, status: true } } }
    }),
    // Los números de las vistas, en una sola consulta: cada count suelto es otro viaje de ida y vuelta a la base.
    prisma.$queryRaw<{ hoy: number; semana: number; pendientes: number; sinnave: number; total: number; pedidosweb: number }[]>`
      select
        count(*) filter (where t."serviceDate" <= ${claveDia(hoy)}::date and coalesce(t."endDate", t."serviceDate") >= ${claveDia(hoy)}::date)::int as hoy,
        count(*) filter (where t."serviceDate" < ${claveDia(semanaFin)}::date and coalesce(t."endDate", t."serviceDate") >= ${claveDia(hoy)}::date)::int as semana,
        count(*) filter (where t.status = 'PENDING')::int as pendientes,
        count(*) filter (where t.status = 'PENDING' and t."notes" like ${PREFIJO_PEDIDO_WEB + "%"})::int as pedidosweb,
        count(*) filter (where t.status = 'CONFIRMED' and coalesce(t."endDate", t."serviceDate") >= ${claveDia(hoy)}::date
          and not exists (select 1 from "SpecialAgendaAssignment" a where a."tripId" = t.id))::int as sinnave,
        count(*)::int as total
      from "SpecialAgenda" t`
  ]);
  const naves = new Map(vehicles.map((v) => [v.id, v.name]));
  const meses = mesesConViajes(dias.map((d) => ({ serviceDate: d.serviceDate, count: d._count._all })));
  const n = conteos[0] ?? { hoy: 0, semana: 0, pendientes: 0, sinnave: 0, total: 0, pedidosweb: 0 };
  const numeros: Partial<Record<Vista, number>> = { hoy: n.hoy, semana: n.semana, pendientes: n.pendientes, sinNave: n.sinnave, todos: n.total };
  const url = listadoHref.bind(null, params);
  const activa = filtroMes || soloPedidosWeb ? null : vista;
  const vistaHref = (v: Vista) => url({ vista: v, mes: "", pagina: "", pedido: "" });
  const totalPages = Math.max(1, Math.ceil(count / porPagina));
  // Un cambio de estado puede quitar de la vista el último viaje de la última página.
  if (page > totalPages) redirect(url({ pagina: totalPages > 1 ? String(totalPages) : "" }));
  const desde = count ? (page - 1) * porPagina + 1 : 0;
  const hasta = Math.min(page * porPagina, count);
  const titulo = filtroMes ? `Viajes de ${meses.find((m) => m.clave === mes)?.label ?? mes}` : soloPedidosWeb ? "Pedidos web" : vistas[vista];
  const porMes = !byDriver && orden.columna === "fecha";
  const inicio = desdeHoy ? hoy : undefined;
  const grupos = byDriver ? [] : porMes ? agruparPorMes(trips, inicio) : [{ clave: "todos", fecha: hoy, items: trips }];
  const ordenChofer = orden.columna === "fecha" ? inicio ?? orden.direccion : undefined;
  const choferes = byDriver ? agruparPorChofer(trips, vehicleId, ordenChofer) : [];
  const filtros = [q, status, vehicleId, mes].filter(Boolean).length;

  // Sólo se agrupan fechas consecutivas para respetar también los órdenes por cliente, destino, pasajeros y estado.
  function diasDelListado(items: (typeof trips[number] & { fechaAsignacion?: string })[]) {
    const days: AgendaDay[] = [];
    for (const trip of items) {
      const sale = claveDia(trip.serviceDate);
      const date = trip.fechaAsignacion ?? claveDia(fechaDeListado(trip, inicio));
      if (days.at(-1)?.date !== date) days.push({ date, href: `${base}/dia?fecha=${date}#listado-del-dia`, cards: [] });
      const vehicles = trip.assignments.map(a => naves.get(a.vehicleId) ?? "Nave");
      const { startsAt, endsAt } = dayInterval(date);
      const first = trip.assignments.find(a => a.startsAt >= startsAt && a.startsAt < endsAt);
      const card = tripCard(trip, vehicles, date === sale ? horaDeMinutos(trip.startMinutes) : "", first?.startsAt);
      const state = tonoFila(trip, !!vehicles.length, hoy);
      const missing = pendientesDe(trip);
      const note = [
        trip.status === "PENDING" && state.label !== card.status.label ? state.label : "",
        missing.length ? `Falta${missing.length > 1 ? "n" : ""} ${listFormat.format(missing)}` : ""
      ].filter(Boolean).join(" · ");
      const several = esDeVariosDias(trip);
      days.at(-1)!.cards.push({
        ...card, progress: several ? `${cantidadDias(trip)} días` : "",
        range: several ? [etiquetaRango(trip, hoy), estadoDelDia(trip, hoy)].filter(Boolean).join(" · ") : "",
        contact: tripContactLabel(trip), note
      });
    }
    return days;
  }

  return <AdminShell reservationContext={{ service: "especial" }} title="Viajes especiales" eyebrow={ROTULO_DE_SERVICIOS} role={user.role} notice={value("notice")}>
    <section className={styles.week} aria-label="Listado de viajes especiales">
      <SpecialTripsViewTabs active="listado" fecha={mes ? `${mes}-01` : weekKey(0)} params={params} />
      <div className="vesp-herramientas">
        <div className={styles.listShortcuts}>
          <ListPeriods active={activa} href={vistaHref} counts={numeros} />
          <ul className="vesp-vistas" aria-label="Vistas rápidas">
            {(Object.keys(vistasRapidas) as Vista[]).map((v) => <li key={v}>
              <Link href={vistaHref(v)} className={`dia-chip${v === activa ? " activo" : ""}`}
                aria-current={v === activa ? "page" : undefined} data-alerta={(v === "sinNave" || v === "pendientes") && !!numeros[v]}>
                {vistas[v]}{numeros[v] !== undefined && <small>{numeros[v]}</small>}
              </Link>
            </li>)}
            <li>
              <Link href={url({ pedido: soloPedidosWeb ? "" : "web", vista: "todos", pagina: "", mes: "" })}
                className={`dia-chip${soloPedidosWeb ? " activo" : ""}`} aria-current={soloPedidosWeb ? "page" : undefined}
                data-alerta={!!n.pedidosweb || undefined}>
                Pedidos web <small>{n.pedidosweb}</small>
              </Link>
            </li>
          </ul>
        </div>
        <input className="vesp-filtros-toggle" id="vesp-filtros-toggle" type="checkbox" key={url({})} defaultChecked={!!filtros} />
        <label className={`${styles.toggle} vesp-filtros-summary`} htmlFor="vesp-filtros-toggle" title="Filtros">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M3 7h4m4 0h10M3 17h10m4 0h4" /><circle cx="9" cy="7" r="2" /><circle cx="15" cy="17" r="2" />
          </svg>
          Filtros{filtros > 0 && <span>{filtros}</span>}
        </label>
        <form method="get" className="admin-form-grid vesp-filtros" key={`filtros-${url({})}`}>
          {soloPedidosWeb && <input type="hidden" name="pedido" value="web" />}
          {byDriver && <input type="hidden" name="agrupar" value="chofer" />}
          <input type="hidden" name="vista" value={vista} />
          {value("semana") && <input type="hidden" name="semana" value={value("semana")} />}
          {/* Filtrar no pierde un orden elegido a mano; sin él, manda el sentido de la vista. */}
          {ordenElegido && <OrdenOculto orden={orden} />}
          <TemporalField label="Mes del viaje" kind="month" name="mes" defaultValue={mes} />
          <label>Cliente, destino o contacto<input name="q" defaultValue={q} placeholder="Buscar…" /></label>
          <label>Estado<select name="estado" defaultValue={status}><option value="">Todos</option>{Object.entries(statuses).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
          <label>Nave<select name="nave" defaultValue={vehicleId}><option value="">Todas</option>{vehicles.map((v) => <option value={v.id} key={v.id}>{v.name}</option>)}</select></label>
          <div className="inline-actions">
            <button className="ghost-button">Filtrar</button>
            {(q || status || vehicleId || mes) && <Link href={url({ q: "", estado: "", nave: "", mes: "", pagina: "" })}>Limpiar</Link>}
          </div>
          {!!meses.length && <div className="dia-field vesp-meses">
            <span className="dia-label">Por mes</span>
            <div className="dia-tira">
              {meses.map((m) => <Link key={m.clave} href={url({ mes: m.clave === mes ? "" : m.clave, pagina: "" })} title={`${m.count} viajes`}
                className={`dia-chip${m.clave === mes ? " activo" : ""}`} aria-current={m.clave === mes ? "page" : undefined}>{m.label}</Link>)}
            </div>
          </div>}
        </form>
      </div>
      <div className="vesp-resumen">
        <div><h2>{titulo}</h2>
          <span>{count > porPagina ? <><RangoContinuo pagina={page} desde={desde} hasta={hasta} /> de {count} viajes</> : `${count} ${count === 1 ? "viaje" : "viajes"}`}</span>
        </div>
        <nav aria-label="Ordenar viajes">
          {COLUMNAS.map(columna => {
            const siguiente = alternarOrden(orden, columna);
            return <Link key={columna} prefetch={false} aria-current={orden.columna === columna ? "true" : undefined}
              href={url({ orden: siguiente.columna, dir: siguiente.direccion, pagina: "" })}
              title={`Ordenar por ${ETIQUETAS[columna].toLowerCase()} ${siguiente.direccion === "asc" ? "ascendente" : "descendente"}`}>
              {ETIQUETAS[columna]} {flechaDeOrden(orden, columna)}
            </Link>;
          })}
        </nav>
      </div>
      {!trips.length && <div className={styles.empty} role="status">
        <p>Sin viajes para esta vista.</p>
        <Link href={byDriver ? `${base}?agrupar=chofer` : base}>Ver todos los viajes</Link>
      </div>}
      <FilasContinuas pagina={page}>
      {grupos.map(grupo => <div className="vesp-grupo" key={grupo.items[0]?.id ?? grupo.clave}>
        {porMes && (grupos.length > 1 || filtroMes === null) && <h3>{etiquetaGrupo(grupo.fecha)}</h3>}
        <TripAgenda days={diasDelListado(grupo.items)} today={claveDia(hoy)} />
      </div>)}
      {choferes.map(({ clave, nombre, items }) => (
        <DriverGroup key={clave} name={nombre} unassigned={clave === sinChofer}
          count={`${items.length} ${items.length === 1 ? "viaje" : "viajes"}`}>
          <TripAgenda days={diasDelListado(items)} today={claveDia(hoy)} />
        </DriverGroup>
      ))}
      </FilasContinuas>
      <Paginador page={page} totalPages={totalPages} total={count} desde={desde} hasta={hasta}
        hrefPagina={(n) => url({ pagina: n > 1 ? String(n) : "" })} etiqueta="viajes" />
    </section>

    <section className="plain-card admin-section vesp-agenda">
      <details>
        <summary>Agenda por nave · del {etiquetaFecha(sumarDias(week, 0), hoy)} al {etiquetaFecha(sumarDias(week, 6), hoy)}{agenda.length ? ` · ${agenda.length} ocupaciones` : " · sin ocupaciones"}</summary>
        <p className="muted">Hora argentina. Sólo aparecen las naves con ocupaciones cargadas en el viaje.</p>
        <div className="inline-actions">
          <Link href={url({ semana: weekKey(-7) })}>← Semana anterior</Link>
          <Link href={url({ semana: claveDia(hoy) })}>Esta semana</Link>
          <Link href={url({ semana: weekKey(7) })}>Semana siguiente →</Link>
        </div>
        <form method="get" className="inline-actions">
          <TemporalField label="Empezar la semana el" kind="date" name="semana" defaultValue={weekKey(0)} required />
          {Array.from(listadoQuery(params, { semana: "", pagina: "" }), ([key, value]) =>
            <input key={key} type="hidden" name={key} value={value} />)}
          <button className="ghost-button">Ver semana</button>
        </form>
        {vehicles.filter((v) => agenda.some((a) => a.vehicleId === v.id)).map((vehicle) => <section key={vehicle.id}>
          <h3>{vehicle.name}</h3>
          <ul>{agenda.filter((a) => a.vehicleId === vehicle.id).map((a) => <li key={a.id}>
            <Link href={agendaHref(a.trip)}>{a.trip.client}</Link> · {localInput(a.startsAt).replace("T", " ")} → {localInput(a.endsAt).replace("T", " ")} · {duration(a.startsAt, a.endsAt)} · {statuses[a.trip.status as keyof typeof statuses]}
          </li>)}</ul>
        </section>)}
        {!agenda.length && <p>Sin ocupaciones de naves en esta semana.</p>}
      </details>
    </section>
  </AdminShell>;
}
