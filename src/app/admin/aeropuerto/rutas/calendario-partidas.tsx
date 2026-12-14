import { AvisosAeropuerto } from "@/components/avisos-aeropuerto";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import type { CSSProperties } from "react";
import { calendarConnections } from "@/lib/airport/calendar-connections";
import { AirlineBadge } from "@/components/airline-badge";
import { airlineName, flightAirlineCode } from "@/lib/airport/airlines";
import { ImprimirInOut, VistasAeropuerto } from "../vistas";
import { DriverMonth } from "@/components/service-agenda/driver-month";
import { vuelosPorChofer } from "@/lib/airport/driver-agenda";
import { MonthToolbar } from "@/components/service-agenda/month-toolbar";
import { bordesMes, tituloMes, weekdays } from "@/components/service-agenda/calendar";
import agenda from "@/components/service-agenda/agenda.module.css";
import styles from "@/components/service-agenda/month.module.css";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { aeropuertoLabel, extremoDelVuelo } from "@/lib/airport/airports";
import { corrioElHorario, horaEfectivaDelVuelo, horarioVisibleDelVuelo } from "@/lib/airport/effective-time";
import { airportLocalDay } from "@/lib/airport/data-quality";
import { statusLabel } from "@/lib/airport/flights";
import { VUELOS_QUE_NO_SE_OFRECEN } from "@/lib/airport/offered-flights";
import { prisma } from "@/lib/db/prisma";
import { DetalleVuelo } from "./detalle-vuelo";
import "./calendario-partidas.css";

const path = "/admin/aeropuerto/rutas";
const connectionColors = ["var(--primary)", "#805293", "#845218", "#265e92"];
const hour = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function directionLabel(direction: string) {
  return direction === "ARRIVAL" ? "IN · Llegada" : "OUT · Salida";
}

function FlightDirectionBadge({ direction, compact = false }: { direction: string; compact?: boolean }) {
  return <span className="airport-direction-badge" data-direction={direction}>{compact ? (direction === "ARRIVAL" ? "IN" : "OUT") : directionLabel(direction)}</span>;
}

export async function CalendarioPartidas({ date: focus, mes, editar, notice, panel, porChofer = false }: { porChofer?: boolean; date?: string; mes?: string; editar?: string; notice?: string; panel?: string }) {
  const today = airportLocalDay(new Date());
  const month = calendarMonth(mes, today, focus);
  // Las reservas y el tablero identifican cada vuelo por su día programado en Argentina.
  const query = {
    where: {
      direction: { in: ["ARRIVAL", "DEPARTURE"] }, source: { notIn: ["RETIRADO", "ESTIMADO"] }, number: { notIn: [...VUELOS_QUE_NO_SE_OFRECEN] },
      scheduledAt: { gte: new Date(`${month.key}-01T00:00:00-03:00`), lt: new Date(`${month.next}-01T00:00:00-03:00`) }
    },
    select: {
      pickupGroupId: true,
      id: true, number: true, airline: true, direction: true, origin: true, destination: true, scheduledAt: true, estimatedAt: true, source: true, status: true, updatedAt: true
    },
    orderBy: [{ scheduledAt: "asc" }, { number: "asc" }]
  } satisfies Prisma.FlightFindManyArgs;
  const flights = porChofer
    ? await prisma.flight.findMany({
      ...query,
      select: {
        ...query.select,
        assignments: { select: {
          driverId: true, vehicleId: true, privateReservationId: true,
          vehicle: { select: { name: true } }, driver: { select: { name: true, email: true } }
        } },
        reservations: { select: {
          isPrivate: true, reservationId: true, reservation: { select: { status: true } }
        } }
      }
    })
    : (await prisma.flight.findMany(query)).map(flight => ({ ...flight, assignments: [], reservations: [] }));
  const selected = flights.find(flight => flight.id === editar);
  const byDay = new Map<string, typeof flights>();
  for (const flight of flights) {
    const date = airportLocalDay(flight.scheduledAt);
    const day = byDay.get(date) ?? [];
    day.push(flight);
    byDay.set(date, day);
  }

  for (const rows of byDay.values()) rows.sort((a, b) => +horaEfectivaDelVuelo(a) - +horaEfectivaDelVuelo(b));
  const pairsByDay = new Map(Array.from(byDay, ([date, rows]) => [date, calendarConnections(rows)]));
  const partner = new Map<string, typeof flights[number]>();
  let maxLanes = 0;
  for (const [date, pairs] of pairsByDay) {
    const rows = byDay.get(date)!;
    for (const { incoming, outgoing, lane } of pairs) {
      partner.set(rows[incoming].id, rows[outgoing]);
      partner.set(rows[outgoing].id, rows[incoming]);
      maxLanes = Math.max(maxLanes, lane + 1);
    }
  }
  const selectedPartner = selected && partner.get(selected.id);

  const arrivals = flights.filter(flight => flight.direction === "ARRIVAL").length;
  const borders = bordesMes(month.range.gte, month.days);
  const outside = (date: string) => <span aria-hidden="true" key={date} className={styles.outside}>{Number(date.slice(-2))}</span>;

  return <section className={`airport-month ${agenda.week} ${styles.month}`} aria-label="Vuelos de Chapelco">
    {porChofer && <AvisosAeropuerto tablero vuelos={flights.map(v => v.id)}
      reservas={flights.flatMap(v => v.reservations.map(r => r.reservationId))} />}
    <VistasAeropuerto vista="mes" fecha={month.selected} porChofer={porChofer} />
    <MonthToolbar path={path} month={month.key} previous={month.previous} next={month.next}
      label={tituloMes(month.range.gte)} current={today.slice(0, 7)} query={porChofer ? "agrupar=chofer" : ""} filterCount={0} showFilters={false}
      action={<a className={styles.current} href="#tarifas">Rutas y tarifas ↓</a>} />
    <div className={styles.overview}>
      <div className={styles.totals} aria-live="polite">
        <strong>{flights.length} {flights.length === 1 ? "vuelo" : "vuelos"}</strong>
        {byDay.size > 0 && <span>en {byDay.size} {byDay.size === 1 ? "día" : "días"}</span>}
      </div>
      <div className={styles.legend}>
        <span className="airport-direction-badge" data-direction="ARRIVAL">IN · Llegadas {arrivals}</span>
        <span className="airport-direction-badge" data-direction="DEPARTURE">OUT · Salidas {flights.length - arrivals}</span>
        {!porChofer && partner.size > 0 && <small className="airport-connection-key">↳ Conexión sugerida IN → OUT</small>}
      </div>
    </div>
    {porChofer ? <DriverMonth dates={month.days} today={today} drivers={vuelosPorChofer(byDay)}
      monthLabel={`Mes por chofer · ${tituloMes(month.range.gte)}`} singular="vuelo" plural="vuelos"
      href={date => `/admin/aeropuerto?date=${date}&agrupar=chofer`}
      alwaysShow={({ flight }) => flight.id === editar}
      renderDayAction={(chofer, date, trips) => trips.some(({ flight }) => !["CANCELLED", "DIVERTED"].includes(flight.status)) &&
        <ImprimirInOut chofer={chofer} fecha={date} compacta />}
      renderService={({ flight, units, first }) => {
        const href = `${path}?mes=${month.key}&agrupar=chofer&editar=${encodeURIComponent(flight.id)}`;
        const naves = units.map(u => u.vehicle).join(" + ");
        const operable = !["CANCELLED", "DIVERTED"].includes(flight.status);
        return <div key={flight.id} className={styles.service} data-status={!operable ? "CANCELLED" : units[0].driverId ? "AEROPUERTO" : "PENDING"}>
          <Link id={first ? `partida-${flight.id}` : undefined} prefetch={false} replace scroll={false} aria-haspopup="dialog" href={href}>
            <strong>{horarioVisibleDelVuelo(flight)} · {flight.direction === "ARRIVAL" ? "IN" : "OUT"} · {flight.number}</strong>
          </Link>
          {operable ? <Link className="airport-month-crew" prefetch={false} replace scroll={false} aria-haspopup="dialog"
            aria-label={`Asignar nave al ${flight.number} · ${naves}`} href={href + "&panel=naves"}>
            {units.map(u => u.vehicleId ? u.vehicle : "Asignar nave").join(" + ")}
          </Link> : <span>{naves}</span>}
        </div>;
      }} /> : <div className="airport-month-scroll">
      <div className={`${styles.grid} airport-month-grid`} style={{ "--month-lanes": maxLanes } as CSSProperties}>
        {weekdays.map(label => <strong className={styles.weekday} key={label}>{label}</strong>)}
        {borders.antes.map(outside)}
        {month.days.map((date, index) => {
          const weekday = (month.range.gte.getUTCDay() + 6 + index) % 7;
          const rows = byDay.get(date) ?? [];
          const pairs = pairsByDay.get(date) ?? [];
          const lanes = pairs.reduce((count, pair) => Math.max(count, pair.lane + 1), 0);
          return <section key={date} className={`${styles.day} airport-month-day`} aria-label={date}
            data-busy={rows.length > 0 || undefined} aria-current={today === date ? "date" : undefined}>
            <Link className={styles.date} prefetch={false} href={`/admin/aeropuerto?date=${date}`} aria-label={`Ver día ${date}`}>
              <time dateTime={date}>{Number(date.slice(-2))}</time>
              <strong className="airport-day-name">{weekdays[weekday]}</strong>
              {today === date && <span>Hoy</span>}
            </Link>
            <div className="airport-day-flights" style={{ "--lanes": lanes } as CSSProperties}>
              {pairs.map(({ incoming, outgoing, lane }) =>
                <span aria-hidden="true" key={incoming} className="airport-connection"
                  style={{ gridRow: `${incoming + 1} / ${outgoing + 2}`, "--lane": lane, color: connectionColors[lane % connectionColors.length] } as CSSProperties} />
              )}
              {rows.map((flight, row) => {
                const revised = corrioElHorario(flight);
                const vigente = horarioVisibleDelVuelo(flight);
                const remote = aeropuertoLabel(extremoDelVuelo(flight));
                const airline = flightAirlineCode(flight);
                const airport = remote?.match(/\(([A-Z]{3})\)$/)?.[1] ?? remote;
                const peer = partner.get(flight.id);
                const details = [
                  airlineName(airline), directionLabel(flight.direction), remote,
                  peer && `Conexión sugerida con ${peer.number} a las ${horarioVisibleDelVuelo(peer)}`,
                  revised && `Est. ${vigente} · programado ${hour.format(flight.scheduledAt)}`,
                  flight.source === "ITINERARIO" && "Itinerario",
                  flight.source === "REVISAR" && "Por verificar",
                  flight.status !== "SCHEDULED" && statusLabel(flight.status)
                ].filter(Boolean).join(" · ");
                return <Link key={flight.id} id={`partida-${flight.id}`} prefetch={false}
                  href={`${path}?mes=${month.key}&editar=${encodeURIComponent(flight.id)}`} replace scroll={false} aria-haspopup="dialog"
                  className={`${styles.event} airport-month-flight`} data-direction={flight.direction} style={{ gridRow: row + 1 }} title={details} aria-label={`Ver vuelo ${flight.number}, ${vigente}, ${details}`}>
                  <AirlineBadge code={airline} size={17} />
                  <b>{vigente}</b>
                  <span className="airport-month-number">{flight.number}</span>
                  <FlightDirectionBadge direction={flight.direction} compact />
                  {airport && <small className="airport-month-code">({airport})</small>}
                  {(revised || flight.source === "REVISAR" || flight.status !== "SCHEDULED") &&
                    <strong className="airport-month-alert" aria-hidden="true">!</strong>}
                </Link>;
              })}
            </div>
          </section>;
        })}
        {borders.despues.map(outside)}
      </div>
    </div>}
    {editar && !selected && <p role="status">El vuelo ya no figura en este mes.</p>}
    {selected && <DetalleVuelo porChofer={porChofer} id={selected.id} mes={month.key} panel={panel} notice={notice}
      connection={selectedPartner && `${selectedPartner.number} · ${directionLabel(selectedPartner.direction)} · ${horarioVisibleDelVuelo(selectedPartner)}`} />}
  </section>;
}
