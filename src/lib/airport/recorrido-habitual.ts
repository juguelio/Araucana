import { airportSearchBounds, normalizePlaceText } from "./place-search-area";
import { bloqueSinNaveAsignada, retiroPaihuen, type ServiceOrderBlock, type ServiceOrderPassenger } from "./service-order";

// Recorrida OUT indicada por la agencia. Cada fila identifica una misma entrada en San Martín.
const paradas = [
  ["Mariano Moreno 829", "Moreno 829"],
  ["Le Châtelet", "Le Châtelet Hotel", "Hotel Le Châtelet", "General Villegas 650", "Villegas 650"],
  ["Latitud 40", "Cap. Drury 841", "Capitán Drury 841", "Drury 841"],
  ["Mariano Moreno 701", "Moreno 701"],
  ["Rukalhue", "Rukalhue Apart Hotel", "Rukalhue Hostel", "Juez del Valle 682"],
  ["Bernardino Rivadavia 1244", "Rivadavia 1244"],
  ["Plaza Mayor", "Piaza Mayor", "Piazza Mayor", "Tte. Cnel. Pérez 1189", "Teniente Coronel Pérez 1189"]
];
const posicionPorNombre = new Map(paradas.flatMap((nombres, indice) =>
  nombres.map(nombre => [normalizePlaceText(nombre), indice] as const)));
const contextoLocal = new Set(["san martin de los andes", "centro", "cantera", "calderon", "tiro federal",
  "hotel", "hostel", "hosterias", "albergues hostel", "apart hoteles"]);

function posicionHabitual({ lodging, lodgingDetail, pickup }: ServiceOrderPassenger) {
  const { north, south, west, east } = airportSearchBounds;
  if (pickup && (pickup.latitude < south || pickup.latitude > north || pickup.longitude < west || pickup.longitude > east)) return null;

  const posiciones = new Set<number>();
  for (const texto of [lodging, lodgingDetail]) {
    if (!texto) continue;
    const partes = texto.split(/[,·\n]/).map(normalizePlaceText).filter(Boolean);
    // Un domicilio escrito en otra localidad puede tener la misma calle y altura.
    if (!pickup && partes.slice(1).some(parte => !posicionPorNombre.has(parte) && !contextoLocal.has(parte))) return null;
    for (const parte of partes) {
      const posicion = posicionPorNombre.get(parte);
      if (posicion !== undefined) posiciones.add(posicion);
    }
  }
  return posiciones.size === 1 ? [...posiciones][0] : null;
}

/** Reordena sólo los lugares de la referencia. Las paradas nuevas conservan su lugar en la recorrida. */
export function sugerirRecorridoHabitual(block: ServiceOrderBlock) {
  if (block.direction !== "DEPARTURE" || block.privateOrderId || !block.flightId || bloqueSinNaveAsignada(block)) return null;
  const paradasConocidas = block.passengers.flatMap((pasajero, indice) => {
    const posicion = retiroPaihuen(pasajero) ? null : posicionHabitual(pasajero);
    return posicion === null ? [] : [{ pasajero, indice, posicion }];
  });
  const ordenadas = [...paradasConocidas].sort((a, b) => a.posicion - b.posicion);
  if (ordenadas.every((parada, i) => parada.indice === paradasConocidas[i].indice)) return null;

  const propuesta = [...block.passengers];
  paradasConocidas.forEach(({ indice }, i) => { propuesta[indice] = ordenadas[i].pasajero; });
  return propuesta;
}
