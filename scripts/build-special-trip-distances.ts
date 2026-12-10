// node --import tsx scripts/build-special-trip-distances.ts
// Sólo referencias públicas del catálogo. No se consultan viajes ni domicilios de pasajeros.
import { writeFile } from "node:fs/promises";
import { regionalBases } from "../src/lib/operations/route-map-places";
import { corridorStops } from "../src/lib/booking/segment-fares";
import { routeStopPoint } from "../src/lib/booking/route-stops";
import { localInput } from "../src/lib/special-trips/data";

async function build() {
  const places: { name: string; coords: number[] }[] = [...regionalBases];
  for (const from of ["San Martín de los Andes", "Villa La Angostura"]) {
    for (const name of corridorStops({ from, to: "Villa Traful", bookingMode: "SEATED" })) {
      const coords = routeStopPoint(name);
      if (coords && !places.some(p => p.coords.join() === coords.join())) places.push({ name, coords });
    }
  }
  // Enlaces de la red de calles local con las rutas a Junín y a Hua Hum.
  places.push({ name: "RN 40 al este", coords: [-40.09973, -71.15575] },
    { name: "RP 48 al oeste", coords: [-40.13752, -71.46708] });

  const source = "https://routing.openstreetmap.de/routed-car/table/v1/driving/";
  const points = places.map(({ coords: [lat, lng] }) => `${lng},${lat}`).join(";");
  const response = await fetch(`${source}${points}?annotations=distance`, {
    headers: { "User-Agent": "AraucanaViajes/1.0 (contacto@araucana.com.ar)" },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error(`OSRM: ${response.status}`);
  const { distances, sources } = await response.json();
  if (distances?.length !== places.length || distances.some((row: number[]) =>
    row.length !== places.length || row.some(d => !Number.isFinite(d) || d < 0))) throw new Error("Tabla vial incompleta");
  for (const [i, stop] of sources.entries()) {
    if (stop.distance > 300) throw new Error(`Revisar acceso de ${places[i].name} a ${Math.round(stop.distance)} m`);
  }
  const data = { source, updated: localInput(new Date()).slice(0, 10),
    attribution: "© OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright",
    places, meters: distances.map((row: number[]) => row.map(Math.round)) };
  await writeFile("src/lib/special-trips/distancias-viales.json", JSON.stringify(data, null, 2)
    .replace(/\[\s+(-?[\d.]+(?:,\s+-?[\d.]+)+)\s+\]/g, (_, values: string) => `[${values.replace(/\s+/g, " ")}]`) + "\n");
}

void build();
