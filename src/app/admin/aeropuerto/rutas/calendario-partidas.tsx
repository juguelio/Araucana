import Link from "next/link";
import type { CSSProperties } from "react";
import { calendarConnections } from "@/lib/airport/calendar-connections";
import { AirlineBadge } from "@/components/airline-badge";
import { airlineName, flightAirlineCode } from "@/lib/airport/airlines";
import { SelectorDeVista } from "@/components/modulo/modulo";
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
import { localInput } from "@/lib/special-trips/data";
import { FlightEditFields } from "../flight-edit-fields";
import { updateFlightAction } from "../actions";
import { EditarPartidaModal } from "./editar-partida-modal";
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

export async function CalendarioPartidas({ mes, editar, notice }: { mes?: string; editar?: string; notice?: string }) {
  const today = airportLocalDay(new Date());
  const month = calendarMonth(mes, today);
  // Las reservas y el tablero identifican cada vuelo por su día programado en Argentina.
  const flights = await prisma.flight.findMany({
    where: {
      direction: { in: ["ARRIVAL", "DEPARTURE"] }, source: { notIn: ["RETIRADO", "ESTIMADO"] }, number: { notIn: [...VUELOS_QUE_NO_SE_OFRECEN] },
      scheduledAt: { gte: new Date(`${month.key}-01T00:00:00-03:00`), lt: new Date(`${month.next}-01T00:00:00-03:00`) }
    },
    select: { id: true, number: true, airline: true, direction: true, origin: true, destination: true, scheduledAt: true, estimatedAt: true, source: true, status: true, updatedAt: true },
    orderBy: [{ scheduledAt: "asc" }, { number: "asc" }]
  });
  const selected = flights.find(flight => flight.id === editar);
  const selectedAirline = selected && flightAirlineCode(selected);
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
    <div className={agenda.views}>
      <SelectorDeVista actual="mes" opciones={[
        { id: "dia", etiqueta: "Día", href: "/admin/aeropuerto" },
        { id: "mes", etiqueta: "Mes", href: path + "?mes=" + month.key }
      ]} />
      <a className={styles.current} href="#tarifas">Rutas y tarifas ↓</a>
    </div>
    <MonthToolbar path={path} month={month.key} previous={month.previous} next={month.next}
      label={tituloMes(month.range.gte)} current={today.slice(0, 7)} query="" filterCount={0} showFilters={false} />
    <div className={styles.overview}>
      <div className={styles.totals} aria-live="polite">
        <strong>{flights.length} {flights.length === 1 ? "vuelo" : "vuelos"}</strong>
        {byDay.size > 0 && <span>en {byDay.size} {byDay.size === 1 ? "día" : "días"}</span>}
      </div>
      <div className={styles.legend}>
        <span className="airport-direction-badge" data-direction="ARRIVAL">IN · Llegadas {arrivals}</span>
        <span className="airport-direction-badge" data-direction="DEPARTURE">OUT · Salidas {flights.length - arrivals}</span>
        {partner.size > 0 && <small className="airport-connection-key">↳ Conexión sugerida IN → OUT</small>}
      </div>
    </div>
    <div className="airport-month-scroll">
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
                  className={`${styles.event} airport-month-flight`} data-direction={flight.direction} style={{ gridRow: row + 1 }} title={details} aria-label={`Editar ${flight.number}, ${vigente}, ${details}`}>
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
    </div>
    {editar && !selected && <p role="status">El vuelo ya no figura en este mes.</p>}
    {selected && <EditarPartidaModal flightId={selected.id} mes={month.key} number={selected.number}>
      <div className="airport-month-flight-heading">
        <AirlineBadge code={selectedAirline} />
        <strong>{airlineName(selectedAirline) ?? "Aerolínea sin identificar"}</strong>
      </div>
      <FlightDirectionBadge direction={selected.direction} />
      {selectedPartner && <p>Conexión sugerida con <strong>{selectedPartner.number}</strong> · {directionLabel(selectedPartner.direction)} · {horarioVisibleDelVuelo(selectedPartner)}</p>}
      {corrioElHorario(selected) && <p>Horario estimado {localInput(horaEfectivaDelVuelo(selected)).replace("T", " ")}</p>}
      <p>Programado para {localInput(selected.scheduledAt).replace("T", " ")} · {aeropuertoLabel(extremoDelVuelo(selected))}</p>
      {selected.source === "ITINERARIO" && <p>Itinerario</p>}
      {selected.source === "REVISAR" && <p className="airport-month-alert">Por verificar</p>}
      {notice && <p role="alert">{notice}</p>}
      <form id="airport-edit-form" action={updateFlightAction} key={selected.updatedAt.toISOString()} className="admin-form-grid">
        <input type="hidden" name="origen" value="modal-calendario" />
        <input type="hidden" name="mes" value={month.key} />
        <FlightEditFields flight={selected} />
      </form>
      <Link href={`/admin/aeropuerto/${selected.id}/editar?origen=calendario`}>Ver ficha completa</Link>
    </EditarPartidaModal>}
  </section>;
}
