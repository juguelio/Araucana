import { firmaDeAvisos } from "@/lib/airport/order-events";
import { ActualizarReservas } from "./actualizar-reservas";

// Sólo el servidor arma el alcance de la pantalla, también en enlaces de chofer.
export function AvisosAeropuerto({ vuelos, reservas, dia, tablero = false }: {
  vuelos: string[];
  reservas: string[];
  dia?: string;
  tablero?: boolean;
}) {
  const ids = [...new Set([
    ...reservas,
    ...vuelos.map(id => `vuelo:${id}`),
    ...(dia ? [`dia:${dia}`] : [])
  ])].sort();
  if (!ids.length) return null;
  const hora = 3_600_000;
  const vence = (Math.floor(Date.now() / hora) + 2) * hora;
  return <ActualizarReservas tablero={tablero} suscripcion={JSON.stringify({ ids, vence, firma: firmaDeAvisos(ids, vence) })} />;
}
