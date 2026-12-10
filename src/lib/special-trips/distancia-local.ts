import { streetNetwork } from "@/lib/airport/road-routing";
import red from "@/lib/airport/data/sma-road-network.json";
import tabla from "./distancias-viales.json";
import type { DistanciaLocal } from "./distancia";

// Este módulo se carga sólo para domicilios o pines dentro de la red de San Martín.
const calles = streetNetwork(red.points, red.segments);
// Un hotel puede tener el marcador sobre el edificio, a unos metros de la entrada.
const ubicar = ([latitude, longitude]: number[]) => calles.snap({ latitude, longitude }, 150);
const enlaces = tabla.places.flatMap(({ coords }, i) => {
  const parada = ubicar(coords);
  return parada ? [{ i, parada }] : [];
});

/** Para salir de la ciudad, elegir el enlace con menor distancia total por calles y ruta. */
export const distanciaLocal: DistanciaLocal = (desde, hasta, origen, destino) => {
  const a = ubicar(desde), b = ubicar(hasta);
  if (a && b) return calles.distances(a, [b], "seconds")[0];
  if (a && destino !== undefined) {
    const porCalle = calles.distances(a, enlaces.map(e => e.parada), "seconds");
    return Math.min(...enlaces.map(({ i }, j) => porCalle[j] + tabla.meters[i][destino]));
  }
  if (b && origen !== undefined) {
    return Math.min(...enlaces.map(({ i, parada }) => tabla.meters[origen][i] + calles.distances(parada, [b], "seconds")[0]));
  }
  return null;
};
