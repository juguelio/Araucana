import { normalizePassengerPhone } from "@/lib/booking/passenger-contact";
import { whatsappShareUrl } from "@/lib/booking/voucher";
import { distanceMeters } from "@/lib/driver/location";
import { minimumDistanceOrder } from "./open-route";

/**
 * Orden preliminar por coordenadas. También sirve de respaldo si falta ubicar una parada por calles.
 *
 * Los arribos usan vecino más cercano desde el aeropuerto. Las partidas con oficina configurada usan
 * un camino abierto oficina → retiros → aeropuerto: Held–Karp hasta 12 retiros y vecino más cercano +
 * 2-opt para recorridos mayores. Se minimiza distancia geográfica, no distancia por calles ni tránsito.
 */

export type PickupCoords = { latitude: number; longitude: number };

/** De dónde sacar las coordenadas de cada parada. `null` = esa parada no está ubicada. */
export type CoordenadasDe<T> = (parada: T) => PickupCoords | null;

const coordenadasDirectas = <T,>(parada: T): PickupCoords | null => {
  const valor = parada as { latitude?: unknown; longitude?: unknown };
  return typeof valor.latitude === "number" && typeof valor.longitude === "number"
    ? { latitude: valor.latitude, longitude: valor.longitude }
    : null;
};

/** Aeropuerto Chapelco: origen de los arribos y destino de las partidas. */
export const AEROPUERTO_CHAPELCO: PickupCoords = { latitude: -40.0753, longitude: -71.1374 };
// Acceso vehicular frente al edificio de la terminal, sobre el circuito de mano única.
export const ACCESO_TERMINAL_CHAPELCO: PickupCoords = { latitude: -40.08138, longitude: -71.14305 };

/**
 * Ordena las paradas por cercanía encadenada desde `origen`. Las que no tienen coordenadas van al final,
 * en su orden original: no se inventa una ubicación para ellas.
 */
export function ordenarPorRecorrido<T>(
  paradas: T[],
  coordenadas: CoordenadasDe<T> = coordenadasDirectas,
  origen: PickupCoords = AEROPUERTO_CHAPELCO
): T[] {
  const conUbicacion: T[] = [];
  const sinUbicacion: T[] = [];

  for (const parada of paradas) {
    if (coordenadas(parada)) conUbicacion.push(parada);
    else sinUbicacion.push(parada);
  }

  const pendientes = [...conUbicacion];
  const recorrido: T[] = [];
  let actual: PickupCoords = origen;

  while (pendientes.length > 0) {
    let mejorIndice = 0;
    let mejorDistancia = Number.POSITIVE_INFINITY;

    for (let indice = 0; indice < pendientes.length; indice += 1) {
      const punto = coordenadas(pendientes[indice]);
      if (!punto) continue;
      const distancia = distanceMeters(actual, punto);
      if (distancia < mejorDistancia) {
        mejorDistancia = distancia;
        mejorIndice = indice;
      }
    }

    const [siguiente] = pendientes.splice(mejorIndice, 1);
    recorrido.push(siguiente);
    actual = coordenadas(siguiente) as PickupCoords;
  }

  return [...recorrido, ...sinUbicacion];
}

/** Metros que se caminan/recorren en el orden dado, para poder comparar antes y después. */
export function largoDelRecorrido(paradas: Array<PickupCoords>, origen: PickupCoords = AEROPUERTO_CHAPELCO): number {
  let actual = origen;
  let total = 0;
  for (const parada of paradas) {
    total += distanceMeters(actual, parada);
    actual = parada;
  }
  return total;
}

/** Camino abierto con origen y destino fijos; no agrega un regreso al origen. */
export function optimizarEntreExtremos<T>(
  paradas: T[],
  coordenadas: CoordenadasDe<T>,
  origen: PickupCoords,
  destino: PickupCoords
): T[] {
  const enOrigen: T[] = [];
  const ubicadas: T[] = [];
  const sinUbicar: T[] = [];
  for (const parada of paradas) {
    const punto = coordenadas(parada);
    if (!punto) sinUbicar.push(parada);
    // Los pasajeros que esperan en el origen suben antes de salir, también en empates de distancia.
    else if (distanceMeters(origen, punto) < 1) enOrigen.push(parada);
    else ubicadas.push(parada);
  }
  if (ubicadas.length < 2) return [...enOrigen, ...ubicadas, ...sinUbicar];

  const puntos = ubicadas.map((parada) => coordenadas(parada)!);
  const desdeOrigen = puntos.map((punto) => distanceMeters(origen, punto));
  const hastaDestino = puntos.map((punto) => distanceMeters(punto, destino));
  const distancias = puntos.map((a) => puntos.map((b) => distanceMeters(a, b)));
  const orden = minimumDistanceOrder(desdeOrigen, distancias, hastaDestino);
  return [...enOrigen, ...(orden ? orden.map((i) => ubicadas[i]) : ubicadas), ...sinUbicar];
}

/** Acepta móviles argentinos con o sin prefijo y respeta el país de los números internacionales. */
export function whatsappDigitos(telefono: string): string | null {
  const compact = telefono.trim().replace(/[() .-]/g, "");
  const input = /^54(?:9)?[123]\d{9}$/.test(compact) ? "+" + compact : compact;
  const phone = normalizePassengerPhone(input);
  return phone?.slice(1).replace(/^54(?=[123]\d{9}$)/, "549") ?? null;
}

export function whatsappLink(telefono?: string | null): string | null {
  return whatsappShareUrl(whatsappDigitos(telefono ?? ""), "¡Hola! Somos de Araucana. Ya estamos afuera 😊");
}
