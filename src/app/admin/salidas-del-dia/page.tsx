import { FlightForm } from "../aeropuerto/flight-form";
import { createFlightAction } from "../aeropuerto/actions";
import { FLIGHT_STATUSES } from "@/lib/airport/flights";
import { RowModal } from "../reservas/row-modal";
import { ReservarVuelo } from "../aeropuerto/reservar-vuelo";
import { scheduleSaleHref } from "../servicio-publico/view";
import { ReservationPlus } from "@/components/service-agenda/reservation-plus";
import { listAdminSchedules } from "@/lib/booking/repository";
import { DayToolbar } from "@/components/service-agenda/day-toolbar";
import { TemporalField } from "@/components/temporal/temporal-field";
import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import { ServiceCrewModal } from "@/components/asignar-flota/service-crew-modal";
import { TripCancellation } from "../viajes-especiales/trip-cancellation";
import { CrewDraft } from "@/components/asignar-flota/crew-draft";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/prisma";
import { CHAPELCO_BOOKING_MODE } from "@/lib/chapelco/constants";
import { leerSemana } from "@/lib/school-runs/week";
import { localDateKey, shiftDateKey, type BoardRow } from "@/lib/operations/day-board";
import { cargarOcupacionDelDia } from "@/lib/fleet/cargar-ocupacion";
import { readMapWindow } from "./map-window";
import { FleetAssignmentForm } from "../fleet-assignment-form";
import { removeAssignmentAction } from "../aeropuerto/actions";
import { releaseChapelcoVehicle } from "../chapelco/actions";
import { createBoardScheduleAction, removeBoardScheduleAction, removeSpecialVehicleAction } from "./actions";

import { BOARD_RETURN_FIELD, BOARD_RETURN_VALUE } from "./return-to";
import { boardForDate, loadBoardRange, VEHICLE_SELECT, DRIVER_SELECT } from "./board-data";
import { AREA_LABEL } from "./board-calendar-data";
import { BoardCalendar } from "./board-calendar";
import { boardFilter, matchesBoardFilter } from "./board-filter";
import { BoardViews } from "./board-views";
import { RouteMapView } from "./route-map-view";
import "./salidas-del-dia.css";

type PageProps = {
  searchParams?: Promise<{ date?: string; falta?: string; notice?: string; vista?: string; area?: string; q?: string; nave?: string; mes?: string; hora?: string; salida?: string }>;
};

const hourFormat = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Argentina/Salta" });
const dayFormat = new Intl.DateTimeFormat("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

function dayTitle(dateKey: string, today: string) {
  const label = dayFormat.format(new Date(`${dateKey}T12:00:00Z`));
  const prefix = dateKey === today ? "Hoy" : dateKey === shiftDateKey(today, 1) ? "Mañana" : dateKey === shiftDateKey(today, -1) ? "Ayer" : null;
  return prefix ? `${prefix}, ${label}` : label.charAt(0).toUpperCase() + label.slice(1);
}

export default async function DayBoardPage({ searchParams }: PageProps) {
  const user = await getCurrentReservationsUserOrRedirect();
  const canEditRoutes = isAdminRole(user.role);
  const params = await searchParams;
  const now = new Date();
  const today = localDateKey(now);
  const dateKey = leerSemana(params?.date) ?? today;
  if (params?.vista === "mes") {
    return <AdminShell title="Salidas del día" eyebrow="Operación" role={user.role} notice={params.notice}>
      <BoardCalendar admin={canEditRoutes} params={params} date={dateKey} today={today} month={params.mes} filter={boardFilter(params.falta)} />
    </AdminShell>;
  }
  if (params?.vista === "mapa") {
    const [{ data, occupations, firstDay, lastDay }, fleet, drivers] = await Promise.all([
      readMapWindow(dateKey, canEditRoutes),
      prisma.vehicle.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { ...VEHICLE_SELECT, internalNumber: true, licensePlate: true } }),
      prisma.user.findMany({ where: { isActive: true, role: "DRIVER" }, orderBy: [{ name: "asc" }, { email: "asc" }], select: DRIVER_SELECT })
    ]);
    const crew = {
      canEditRoutes,
      occupations, firstDay, lastDay,
      vehicles: fleet.map(({ _count, ...vehicle }) => ({ ...vehicle, seats: _count.seats })),
      drivers: drivers.map(d => ({ id: d.id, label: d.name || d.email, email: d.email }))
    };
    return (
      <AdminShell title="Salidas del día" eyebrow="Operación" role={user.role}>
        <BoardViews dateKey={dateKey} active="mapa" />
        {params.notice && <p className="admin-notice" role="status">{params.notice}</p>}
        <RouteMapView crew={crew} data={data} dateKey={dateKey} now={now.getTime()} initialTime={params.hora} />
      </AdminShell>
    );
  }
  const requestedFilter = boardFilter(params?.falta);
  const [data, vehicles, drivers, routes, occupations, bookable] = await Promise.all([
    loadBoardRange(dateKey, dateKey),
    prisma.vehicle.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { ...VEHICLE_SELECT, internalNumber: true, licensePlate: true } }),
    prisma.user.findMany({ where: { role: "DRIVER", isActive: true }, orderBy: [{ name: "asc" }, { email: "asc" }], select: DRIVER_SELECT }),
    // Rutas con salidas propias, para crear una desde el tablero (aeropuerto y Chapelco tienen su lógica).
    prisma.travelRoute.findMany({
      where: { bookingMode: { notIn: ["AIRPORT", CHAPELCO_BOOKING_MODE] } },
      orderBy: [{ isActive: "desc" }, { from: "asc" }, { to: "asc" }],
      select: { id: true, from: true, to: true, isActive: true, durationMin: true }
    }), cargarOcupacionDelDia(dateKey),
    listAdminSchedules({ date: dateKey, bookableOnly: true, excludeAirport: true })
  ]);

  const { schedules, specialTrips } = data;
  const board = boardForDate(data, dateKey);
  const firstProgrammed = board.rows.find(row => row.programmed);
  const focusedRow = params?.salida ? board.rows.find((row) => row.area === "RUTA" &&
    (row.serviceId === params.salida || row.units.some((unit) => unit.scheduleId === params.salida))) : undefined;
  const matchesFilter = (row: BoardRow) => matchesBoardFilter(row, requestedFilter);
  const falta = focusedRow && (focusedRow.programmed || !matchesFilter(focusedRow)) ? null : requestedFilter;
  const rows = falta ? board.rows.filter(matchesFilter) : board.rows;
  const emptyMessage = falta && board.rows.length
    ? "No hay servicios con ese faltante para este día."
    : "No hay servicios cargados para este día.";
  const crew = { canEditRoutes, firstDay: dateKey, lastDay: dateKey, occupations,
    vehicles: vehicles.map(({ _count, ...v }) => ({ ...v, seats: _count.seats })),
    drivers: drivers.map(d => ({ id: d.id, label: d.name || d.email, email: d.email })) };
  const routeOptions = routes.map(route => ({ id: route.id, label: `${route.from} → ${route.to}${route.isActive ? "" : " (inactiva)"}` }));
  const dayHref = (key: string) => `/admin/salidas-del-dia?date=${key}${falta ? `&falta=${falta}` : ""}`;

  const flightsById = new Map(data.flights.map(flight => [flight.id, flight]));
  const sales = new Map(bookable.filter(s => s.availableSeats > 0 && s.bookingMode !== "CHAPELCO")
    .map(s => [s.id, scheduleSaleHref(s.id, s.from, s.to, dateKey)]));
  const specialTripsById = new Map(specialTrips.map(trip => [trip.id, trip]));
  const renderRow = (row: BoardRow) => {
    const flight = row.area === "AEROPUERTO" ? flightsById.get(row.serviceId) : undefined;
    const specialTrip = row.area === "ESPECIAL" ? specialTripsById.get(row.serviceId) : undefined;
    return (
    <li
      key={row.key}
      id={row.key}
      className="sd-row"
      data-area={row.area}
      data-sigue={row.continuing || undefined}
      data-falta={row.missingVehicle || row.missingDriver || row.overbooked || undefined}
    >
      <div className="sd-time">
        <strong>{row.at ? hourFormat.format(row.at) : row.timeText ?? "—"}</strong>
        <span>{row.atLabel}</span>
      </div>

      <div className="sd-service">
        <p className="sd-tags">
          <span className="sd-area">{AREA_LABEL[row.area]}</span>
          {row.programmed && <span className="pill" id={row === firstProgrammed ? "programacion" : undefined}>Programada sin pasajeros</span>}
          {row.status ? <span className="pill pill-estado" data-tono={row.status === "Demorado" ? "atencion" : "grave"}>{row.status}</span> : null}
          {row.missingVehicle ? <span className="pill pill-alerta">sin nave</span> : null}
          {row.missingDriver ? <span className="pill pill-alerta">sin chofer</span> : null}
          {row.overbooked ? <span className="pill pill-alerta">sobrecupo</span> : null}
        </p>
        <h3><Link href={row.href}>{row.title}</Link></h3>
        {row.detail ? <p className="muted">{row.detail}</p> : null}
        <p className="sd-links">
          <Link className="sd-gestionar" href={row.href}>Gestionar</Link>
          {row.area !== "RUTA" ? (
            <Link href={row.editHref}>{row.area === "CHAPELCO" ? "Ver el día" : "Editar"}</Link>
          ) : null}
        </p>
      </div>

      <div className="sd-pax">
        <strong>{row.passengers}</strong>
        <span>{row.capacity !== null ? `de ${row.capacity} lugares` : "pasajeros"}</span>
      </div>

      <div className="sd-assign">
        {row.units.map(unit => <div key={unit.id} className="sd-unit">
          <strong>{unit.vehicleName}</strong><span> · {unit.driverName ?? "Sin chofer"} · {unit.seats} lug.
          {unit.from && unit.to && <small>{unit.from.toLocaleString("es-AR", { timeZone: "America/Argentina/Salta" })} → {unit.to.toLocaleString("es-AR", { timeZone: "America/Argentina/Salta" })}</small>}
          {unit.editHref && <Link href={unit.editHref}>Editar</Link>}
          {unit.status && <small>{unit.status}</small>}</span>
          {(row.area !== "RUTA" || (canEditRoutes && unit.removable)) && <form className="sd-remove" action={row.area === "RUTA" ? removeBoardScheduleAction
            : row.area === "AEROPUERTO" ? removeAssignmentAction : row.area === "CHAPELCO" ? releaseChapelcoVehicle : removeSpecialVehicleAction}>
            <input type="hidden" name="id" value={unit.id} /><input type="hidden" name="kind" value={unit.unitKind ?? ""} />
            <input type="hidden" name="date" value={dateKey} /><input type="hidden" name={BOARD_RETURN_FIELD} value={BOARD_RETURN_VALUE} />
            <button type="submit" className="text-button" aria-label={`Quitar ${unit.vehicleName}`}>Quitar</button>
          </form>}
        </div>)}
        <div className="inline-actions">{row.area === "RUTA" && !canEditRoutes ? <small>La asignación de rutas la hace un administrador.</small> :
          row.area === "AEROPUERTO" ? <ServiceCrewButton kind="AEROPUERTO" id={row.serviceId} title={row.title} /> :
          <ServiceCrewModal options={crew} returnTo={dayHref(dateKey) + "#" + encodeURIComponent(row.key)}
            movement={{ area: row.area, title: row.title, start: row.units[0]?.from?.getTime() ?? row.at?.getTime() ?? null,
              end: row.units[0]?.to?.getTime() ?? schedules.find(v => v.id === row.serviceId)?.arrivalAt.getTime() ?? null,
              firstDay: specialTrip?.serviceDate.toISOString().slice(0, 10) ?? dateKey,
              lastDay: specialTrip?.endDate?.toISOString().slice(0, 10) ?? dateKey }}
            assignment={{ serviceId: row.serviceId, units: row.units.map(u => ({ id: u.id, extra: u.unitKind === "EXTRA",
              vehicle: { id: u.vehicleId, label: u.vehicleName }, driver: u.driverId ? { id: u.driverId, label: u.driverName ?? "Chofer" } : null })) }} />}

          {specialTrip && <TripCancellation tripId={specialTrip.id} version={specialTrip.updatedAt.toISOString()} client={specialTrip.client} />}
          {flight && <span className="sd-sale"><ReservarVuelo flight={flight} /></span>}
          {row.area === "RUTA" && row.units.map(unit => {
            const href = unit.unitKind === "PRIMARY" && sales.get(unit.id);
            return href ? <span key={unit.id} className="sd-sale">
              <ReservationPlus href={href} label={`Nueva reserva para ${row.title} · ${unit.vehicleName}`} />
            </span> : null;
          })}
        </div>
      </div>
    </li>
    );
  };

  return (
    <AdminShell
      title="Salidas del día"
      eyebrow="Operación"
      role={user.role}
      notice={params?.notice}
    >
      <BoardViews dateKey={dateKey} active="listado" />
      <DayToolbar path="/admin/salidas-del-dia" date={dateKey} today={today} filters={falta ? { falta } : undefined} />

      <section className="sd-head">
        <div>
          <h2>{dayTitle(dateKey, today)}</h2>
          <p className="muted">Todos los servicios del día con su nave y su chofer: rutas, aeropuerto, Chapelco y viajes especiales, por la hora en que sale la unidad.</p>
        </div>
        <div className="sd-summary">
          <Link className="sd-stat" href={`/admin/salidas-del-dia?date=${dateKey}`} aria-label="Ver todos los servicios del día">
            <span className="sd-stat-label">Servicios</span>
            <strong className="sd-stat-value">{board.summary.services}</strong>
          </Link>
          <Link className="sd-stat" href={`/admin/reservas?date=${dateKey}&until=${dateKey}`} aria-label="Gestionar las reservas y pasajeros del día">
            <span className="sd-stat-label">Pasajeros</span>
            <strong className="sd-stat-value">{board.summary.passengers}</strong>
          </Link>
          <Link className="sd-stat" data-alerta={board.summary.missingVehicle > 0 || undefined} data-activo={falta === "nave" || undefined} href={`/admin/salidas-del-dia?date=${dateKey}&falta=nave#salidas`} aria-label="Ver servicios sin nave">
            <span className="sd-stat-label">Sin nave</span>
            <strong className="sd-stat-value">{board.summary.missingVehicle}</strong>
          </Link>
          <Link className="sd-stat" data-alerta={board.summary.missingDriver > 0 || undefined} data-activo={falta === "chofer" || undefined} href={`/admin/salidas-del-dia?date=${dateKey}&falta=chofer#salidas`} aria-label="Ver servicios sin chofer">
            <span className="sd-stat-label">Sin chofer</span>
            <strong className="sd-stat-value">{board.summary.missingDriver}</strong>
          </Link>
          <Link className="sd-stat" data-alerta={board.summary.overbooked > 0 || undefined} data-activo={falta === "sobrecupo" || undefined} href={`/admin/salidas-del-dia?date=${dateKey}&falta=sobrecupo#salidas`} aria-label="Ver servicios con sobrecupo">
            <span className="sd-stat-label">Sobrecupo</span>
            <strong className="sd-stat-value">{board.summary.overbooked}</strong>
          </Link>
          {board.summary.programmed > 0 ? (
            <Link className="sd-stat" href={`/admin/salidas-del-dia?date=${dateKey}#programacion`} aria-label="Ver la programación del día">
              <span className="sd-stat-label">Programadas</span>
              <strong className="sd-stat-value">{board.summary.programmed}</strong>
            </Link>
          ) : null}
        </div>
        <div className="sd-filter">
          <Link className={`pill${!falta ? " is-active" : ""}`} href={`/admin/salidas-del-dia?date=${dateKey}`}>Todos</Link>
          <Link className={`pill${falta ? " is-active" : ""}`} href={`/admin/salidas-del-dia?date=${dateKey}&falta=todo`}>Sólo lo que falta asignar</Link>
        </div>
      </section>

      {/* Crear desde el tablero: una salida de ruta acá mismo; el resto, a su formulario completo. */}
      <details className="plain-card sd-add">
        <summary>
          <strong>Agregar al día</strong>
          <span className="muted">salida de ruta, vuelo, reserva, viaje especial, nave o chofer</span>
        </summary>
        <div className="sd-add-body">
          {canEditRoutes ? (
            <div className="sd-add-form">
              <h3>Salida de ruta</h3>
              <FleetAssignmentForm action={createBoardScheduleAction}>
                <input type="hidden" name="date" value={dateKey} />
                <label><span>Ruta</span>
                  <select name="routeId" defaultValue="" required>
                    <option value="" disabled>Elegir ruta…</option>
                    {routeOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </label>
                <TemporalField label={<span>Sale</span>} kind="time" name="time" required />
                <CrewDraft title="Nueva salida de ruta" naves={crew.vehicles} choferes={crew.drivers} initial={[]} />
                <button className="button" type="submit">Crear salida</button>
              </FleetAssignmentForm>
              <p className="muted sd-note">La llegada se calcula con la duración de la ruta. Para cambiarla, después tocás «Editar».</p>
            </div>
          ) : null}
          <div className="sd-add-links">
            <h3>Otros</h3>
            <RowModal
              trigger="Cargar vuelo a mano"
              triggerLabel="Cargar vuelo a mano"
              triggerClassName="ghost-button"
              modalClassName="aero-carga-modal"
              eyebrow="Aeropuerto"
              title="Cargar vuelo a mano"
              subtitle={`Para un vuelo que no trae AirLabs ni el tablero. Estados posibles: ${FLIGHT_STATUSES.map((s) => s.label).join(" · ")}.`}
            >
              <div className="aero-carga">
                <FlightForm action={createFlightAction} />
              </div>
            </RowModal>
            <Link className="ghost-button" href={`/admin/reservas/nueva?servicio=aeropuerto&date=${dateKey}`}>Reserva de aeropuerto</Link>
            <Link className="ghost-button" href={`/admin/viajes-especiales/nuevo?fecha=${dateKey}`}>Viaje especial</Link>
            {canEditRoutes ? <Link className="ghost-button" href="/admin/naves/nueva">Nave nueva</Link> : null}
            {canEditRoutes ? <Link className="ghost-button" href="/admin/choferes/nueva">Chofer nuevo</Link> : null}
          </div>
        </div>
      </details>

      {rows.length === 0 ? (
        <p className="plain-card sd-empty">{emptyMessage}</p>
      ) : (
        <ol id="salidas" className="sd-list sd-ancla">{rows.map(renderRow)}</ol>
      )}

      {drivers.length === 0 ? (
        <p className="muted sd-footnote">No hay choferes activos: se cargan en <Link href="/admin/choferes">Choferes</Link>.</p>
      ) : null}
    </AdminShell>
  );
}
