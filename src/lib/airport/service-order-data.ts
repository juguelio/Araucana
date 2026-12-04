import { getAirportOfficePickup } from "./office-pickup";
import { routeServiceOrder } from "./service-order-roads";
import { retiroPaihuen, buildServiceOrderBlocks } from "./service-order";
import { getAirportServiceOrderInputs } from "./service-order-repository";

/** Una sola configuración de origen para panel, Excel, enlace del chofer y acciones de edición. */
export async function getAirportServiceOrder(date: string, flightId?: string | null, { incluirVacias = true, soloVuelosOperativos = false, vuelos, soloRecorrido = false }: { incluirVacias?: boolean; soloVuelosOperativos?: boolean; vuelos?: string[]; soloRecorrido?: boolean } = {}) {
  const [{ reservations, vuelosAsignados }, oficina] = await Promise.all([
    getAirportServiceOrderInputs(date, flightId, { soloVuelosOperativos, vuelos, soloRecorrido }),
    getAirportOfficePickup()
  ]);
  const punto = oficina.point ? { latitude: oficina.point[0], longitude: oficina.point[1] } : null;
  const blocks = buildServiceOrderBlocks(reservations, { vuelosAsignados, incluirVacias, oficina: punto });
  return { oficina, blocks: blocks.map(block => routeServiceOrder(block, punto, retiroPaihuen, oficina.address)) };
}
