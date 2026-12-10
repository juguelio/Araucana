import { routeStopPoint } from "@/lib/booking/route-stops";
import { distanceMeters } from "@/lib/driver/location";
import { resolveMapPlace } from "@/lib/operations/route-map-places";
import { pointsForLeg, type Leg, type TripCoordinates } from "./data";
import tabla from "./distancias-viales.json";

type Punto = TripCoordinates;
export type DistanciaLocal = (desde: Punto, hasta: Punto, origen?: number, destino?: number) => number | null;
export type DistanciaViaje =
  | { tipo: "pendiente"; mensaje: string }
  | { tipo: "calculando" }
  | { tipo: "ruta"; metros: number }
  | { tipo: "recta"; metros: number; mapa?: string };

// Los índices corresponden a las coordenadas de la tabla, nunca al orden actual del catálogo.
const referencias = new Map(tabla.places.map(({ coords }, i) => [coords.join(), i]));

function coordenadas(nombre: string, punto?: Punto | null) {
  if (punto) return Math.abs(punto[0]) <= 90 && Math.abs(punto[1]) <= 180 ? punto : null;
  return resolveMapPlace(nombre)?.coords ?? routeStopPoint(nombre);
}

// Límites del extracto de scripts/build-sma-road-map.py.
function enZonaLocal([lat, lng]: Punto) {
  return lat >= -40.23 && lat <= -40.025 && lng >= -71.47 && lng <= -71.09;
}

function mapaDelRecorrido(puntos: Punto[]) {
  // Google Maps en el celular admite hasta tres paradas. No abrir un recorrido recortado.
  if (puntos.length > 5) return;
  const params = new URLSearchParams({ api: "1", travelmode: "driving", origin: puntos[0].join(), destination: puntos.at(-1)!.join() });
  if (puntos.length > 2) params.set("waypoints", puntos.slice(1, -1).join("|"));
  return "https://www.google.com/maps/dir/?" + params;
}

/** Suma los recorridos cargados, sin inventar una vuelta ni unir recorridos independientes. */
export function distanciaDelViaje(legs: readonly Leg[], local?: DistanciaLocal | null): DistanciaViaje {
  const recorridos: Punto[][] = [];
  for (const [i, leg] of legs.entries()) {
    const lugares = [
      { name: leg.origin, point: leg.originPoint },
      ...pointsForLeg(leg),
      { name: leg.destination, point: leg.destinationPoint }
    ];
    const puntos: Punto[] = [];
    for (const [j, lugar] of lugares.entries()) {
      const punto = coordenadas(lugar.name, lugar.point);
      if (!punto) {
        const campo = j === 0 ? "el origen" : j === lugares.length - 1 ? "el destino" : `el punto intermedio ${j}`;
        const cual = campo + (legs.length > 1 ? ` del recorrido ${i + 1}` : "");
        return { tipo: "pendiente", mensaje: lugar.name.trim()
          ? `Elegí una sugerencia o marcá ${cual} en el mapa.` : `Completá ${cual} para calcular los kilómetros.` };
      }
      puntos.push(punto);
    }
    recorridos.push(puntos);
  }

  let ruta = 0, recta = 0;
  let faltaRuta = false, cargarCalles = false;
  for (const puntos of recorridos) {
    for (let i = 1; i < puntos.length; i++) {
      const desde = puntos[i - 1], hasta = puntos[i];
      const directo = distanceMeters({ latitude: desde[0], longitude: desde[1] }, { latitude: hasta[0], longitude: hasta[1] });
      if (directo === 0) continue;
      recta += directo;
      if (faltaRuta) continue;
      const origen = referencias.get(desde.join()), destino = referencias.get(hasta.join());
      if (origen !== undefined && destino !== undefined) {
        ruta += tabla.meters[origen][destino];
      } else if ((origen === undefined && !enZonaLocal(desde)) || (destino === undefined && !enZonaLocal(hasta))) {
        faltaRuta = true;
      } else if (local === undefined) {
        cargarCalles = true;
      } else {
        const metros = local?.(desde, hasta, origen, destino);
        if (metros == null || !Number.isFinite(metros) || metros <= 0) faltaRuta = true;
        else ruta += metros;
      }
    }
  }
  if (!recta) return { tipo: "pendiente", mensaje: "Elegí dos lugares distintos o agregá una parada para calcular los kilómetros." };
  // Si falta una conexión, no mezclar distancias viales y rectas en el total.
  if (faltaRuta) return { tipo: "recta", metros: recta, mapa: recorridos.length === 1 ? mapaDelRecorrido(recorridos[0]) : undefined };
  return cargarCalles ? { tipo: "calculando" } : { tipo: "ruta", metros: ruta };
}

const km = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
export function kilometros(metros: number) {
  return metros < 50 ? "Menos de 0,1 km" : `${km.format(metros / 1000)} km`;
}
