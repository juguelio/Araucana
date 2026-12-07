import { routeStopMapUrl } from "@/lib/booking/route-stops";
import { lugarDeTerminal } from "@/lib/booking/terminals";

type Tramo = {
  bookingMode: string;
  boardingStop?: string | null;
  dropoffStop?: string | null;
  route: { from: string; to: string; stops?: unknown };
};

export function ParadasDeLaReserva({ reservation }: { reservation: Tramo }) {
  function enlace(nombre: string) {
    return (
      <a className="table-link" target="_blank" rel="noreferrer" href={routeStopMapUrl(nombre, reservation.route.stops)}>
        {reservation.bookingMode === "SEATED" ? lugarDeTerminal(nombre) : nombre}
      </a>
    );
  }
  return <>{enlace(reservation.boardingStop ?? reservation.route.from)}{" → "}{enlace(reservation.dropoffStop ?? reservation.route.to)}</>;
}
