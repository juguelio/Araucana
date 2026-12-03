import Link from "next/link";
import { AirlineBadge } from "@/components/airline-badge";
import { airlineName, flightAirlineCode } from "@/lib/airport/airlines";
import { MonthCalendarFrame } from "@/components/monthly-calendar/monthly-calendar";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { aeropuertoLabel, extremoDelVuelo } from "@/lib/airport/airports";
import { airportLocalDay, reliableEstimate } from "@/lib/airport/data-quality";
import { statusLabel } from "@/lib/airport/flights";
import { VUELOS_QUE_NO_SE_OFRECEN } from "@/lib/airport/offered-flights";
import { prisma } from "@/lib/db/prisma";
import { localInput } from "@/lib/special-trips/data";
import { FlightEditFields } from "../flight-edit-fields";
import { updateFlightAction } from "../actions";
import { EditarPartidaModal } from "./editar-partida-modal";
import "./calendario-partidas.css";

const path = "/admin/aeropuerto/rutas";
const weekdays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const hour = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const shortDay = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", day: "2-digit", month: "2-digit" });

function directionLabel(direction: string) {
  return direction === "ARRIVAL" ? "IN · Llegada" : "OUT · Salida";
}

function FlightDirectionBadge({ direction }: { direction: string }) {
  return <span className="airport-direction-badge" data-direction={direction}>{directionLabel(direction)}</span>;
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

  return <section className="airport-month" aria-label="Vuelos de Chapelco">
    <header className="airport-month-heading"><h2>Vuelos de Chapelco</h2>
      <span>{flights.length} {flights.length === 1 ? "vuelo" : "vuelos"} en el mes</span>
    </header>
    <MonthCalendarFrame month={month} today={today} path={path} filters={{}}>
      <div className="monthly-grid airport-month-grid">
        {weekdays.map(label => <strong className="monthly-weekday" key={label}>{label}</strong>)}
        {month.days.map((date, index) => {
          const weekday = (month.range.gte.getUTCDay() + 6 + index) % 7;
          return <section key={date} className="monthly-day airport-month-day" aria-label={date}
            aria-current={today === date ? "date" : undefined} style={index === 0 ? { gridColumnStart: weekday + 1 } : undefined}>
            <h3><span>{weekdays[weekday]} </span>{Number(date.slice(-2))}</h3>
            {!byDay.has(date) && <small>Sin vuelos</small>}
            {byDay.get(date)?.map(flight => {
              const estimate = reliableEstimate(flight);
              const revised = estimate && +estimate !== +flight.scheduledAt;
              const remote = aeropuertoLabel(extremoDelVuelo(flight));
              const airline = flightAirlineCode(flight);
              return <Link key={flight.id} id={`partida-${flight.id}`} prefetch={false}
                href={`${path}?mes=${month.key}&editar=${encodeURIComponent(flight.id)}`} replace scroll={false} aria-haspopup="dialog"
                className="airport-month-flight" title={airlineName(airline) ?? undefined} aria-label={`Editar ${flight.number}, ${directionLabel(flight.direction)}, ${airlineName(airline) ?? "aerolínea sin identificar"}, ${hour.format(flight.scheduledAt)}${remote ? ", " + remote : ""}`}>
                <span className="airport-month-flight-heading">
                  <AirlineBadge code={airline} size={26} />
                  <span><b>{hour.format(flight.scheduledAt)}</b> {flight.number}</span>
                </span>
                <FlightDirectionBadge direction={flight.direction} />
                {remote && <small>{flight.direction === "ARRIVAL" ? "Desde" : "Hacia"} {remote}</small>}
                {revised && <small>Est. {airportLocalDay(estimate) !== date && shortDay.format(estimate) + " "}{hour.format(estimate)}</small>}
                {flight.source === "ITINERARIO" && <small>Itinerario</small>}
                {flight.source === "REVISAR" && <strong className="airport-month-alert">Por verificar</strong>}
                {flight.status !== "SCHEDULED" && <strong className="airport-month-alert">{statusLabel(flight.status)}</strong>}
              </Link>;
            })}
          </section>;
        })}
      </div>
    </MonthCalendarFrame>
    {editar && !selected && <p role="status">El vuelo ya no figura en este mes.</p>}
    {selected && <EditarPartidaModal flightId={selected.id} mes={month.key} number={selected.number}>
      <div className="airport-month-flight-heading">
        <AirlineBadge code={selectedAirline} />
        <strong>{airlineName(selectedAirline) ?? "Aerolínea sin identificar"}</strong>
      </div>
      <FlightDirectionBadge direction={selected.direction} />
      <p>Programado para {localInput(selected.scheduledAt).replace("T", " ")} · {aeropuertoLabel(extremoDelVuelo(selected))}</p>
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
