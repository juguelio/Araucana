import { airlineName, flightAirlineCode } from "./airlines";
import { numeroCanonico } from "./observation-match";
import { horaEfectivaDelVuelo, type HorarioDeVuelo } from "./effective-time";

type CalendarFlight = HorarioDeVuelo & {
  airline: string | null;
  number: string;
  direction: string;
  status: string;
};

type Connection = { incoming: number; outgoing: number; lane: number };

/** Índices sobre las filas de un día local, ya ordenadas por horario vigente. */
export function calendarConnections(flights: CalendarFlight[]): Connection[] {
  const arrivals = new Map<string, number[]>();
  const departures = new Map<string, number[]>();
  flights.forEach((flight, index) => {
    if (flight.status === "CANCELLED" || flight.status === "DIVERTED") return;
    const carrier = airlineName(flightAirlineCode(flight));
    const parts = /^([A-Z][A-Z0-9]{1,2}?)(\d{1,4})$/.exec(numeroCanonico(flight.number));
    if (!carrier || !parts) return;
    const incoming = flight.direction === "ARRIVAL";
    const numbers = incoming ? arrivals : departures;
    const series = parts[1] === "AJB" ? "AJ" : parts[1];
    const key = JSON.stringify([carrier, series, Number(parts[2]) + (incoming ? 1 : 0)]);
    numbers.set(key, [...numbers.get(key) ?? [], index]);
  });

  const pairs: Connection[] = [];
  const laneEnds: number[] = [];
  for (const [key, starts] of arrivals) {
    const ends = departures.get(key);
    if (starts.length !== 1 || ends?.length !== 1) continue;
    const [incoming] = starts;
    const [outgoing] = ends;
    if (horaEfectivaDelVuelo(flights[outgoing]) <= horaEfectivaDelVuelo(flights[incoming])) continue;
    let lane = laneEnds.findIndex(lastRow => lastRow < incoming);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = outgoing;
    pairs.push({ incoming, outgoing, lane });
  }
  return pairs;
}
