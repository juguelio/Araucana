import { z } from "zod";
import { resolveMapPlace } from "@/lib/operations/route-map-places";
import { legSchema, MAX_TRIP_POINTS, pointsForLeg, type Leg, type TripCoordinates, type TripPoint } from "./data";

// El JSON se conserva íntegro en legSchema (#459). Estos dos formatos de
// importación sólo se interpretan al leer, sin reescribir los mapPoints originales.
const importedPointSchema = z.object({
  name: z.string().optional(), label: z.string().optional(),
  location: z.object({
    latitude: z.number().min(-90).max(90).optional(), longitude: z.number().min(-180).max(180).optional(),
    lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional()
  }).nullish()
});

type ImportedPoint = { name: string; key: string; point: TripCoordinates | null; positional: boolean };

function readImported(input: unknown): ImportedPoint | null {
  const result = importedPointSchema.safeParse(input);
  if (!result.success) return null;
  const { name, label, location } = result.data;
  const text = name?.trim() || label?.trim() || "";
  const key = resolveMapPlace(text)?.key;
  if (!key || text.length > 500) return null;
  const lat = location?.latitude ?? location?.lat;
  const lng = location?.longitude ?? location?.lng;
  const point: TripCoordinates | null = lat !== undefined && lng !== undefined ? [lat, lng] : null;
  return { name: text, key, point, positional: !name && !!label && point !== null };
}

/** Al salir del editor cada lugar lleva su propia coordenada o un null explícito.
 * Así una edición o un reorden posteriores nunca recuperan el punto anterior desde el JSON legado. */
export function prepareLegMapForEdit(leg: Leg): Leg {
  // Los extremos y una lista de puntos ya preparados son autoritativos. En particular,
  // una lista vacía puede venir de quitar la última parada de un itinerario histórico.
  if (leg.originPoint !== undefined && leg.destinationPoint !== undefined &&
      leg.points?.every(p => p.point !== undefined)) return leg;

  const raw = "mapPoints" in leg ? leg.mapPoints : undefined;
  const imported = Array.isArray(raw) ? raw.map(readImported) : [];
  const used = new Set<ImportedPoint>();
  const byName = new Map<string, ImportedPoint[]>();
  for (const p of imported) {
    if (!p) continue;
    const group = byName.get(p.key);
    if (group) group.push(p);
    else byName.set(p.key, [p]);
  }
  function matches(name: string) {
    const key = resolveMapPlace(name)?.key;
    return key ? byName.get(key) ?? [] : [];
  }
  function endpoint(name: string, explicit: TripCoordinates | null | undefined, last: boolean) {
    const named = matches(name);
    const edge = last ? (imported.length > 1 ? imported.at(-1) : null) : imported[0];
    // En el formato con label, «Salida» y «Estancia» identificaban los extremos
    // por orden, aunque en el formulario la localidad tuviera un nombre más preciso.
    const match = (edge && (!name || (edge.positional && imported.length > 1)) ? edge : null) ??
      (last ? named.at(-1) : named[0]);
    if (match) used.add(match);
    if (explicit !== undefined) return { name, point: explicit };
    return { name: name || match?.name || "", point: match?.point ?? null };
  }

  const from = endpoint(leg.origin, leg.originPoint, false);
  const to = endpoint(leg.destination, leg.destinationPoint, true);
  const original = pointsForLeg(leg);
  const anchors = new Map<ImportedPoint, number>();
  const written = original.map((p, index) => {
    const candidates = matches(p.name).filter(item => !used.has(item) && !anchors.has(item));
    // Un punto editado es autoritativo. Una coincidencia ambigua de nombre entre dos
    // direcciones no mueve la fecha o el importe de una parada al lugar equivocado.
    const candidate = candidates.find(item => p.point && item.point?.[0] === p.point[0] && item.point[1] === p.point[1]) ??
      (candidates.every(item => item.point?.[0] === candidates[0].point?.[0] &&
        item.point?.[1] === candidates[0].point?.[1]) ? candidates[0] : undefined);
    if (candidate) anchors.set(candidate, index);
    return { ...p, point: p.point === undefined ? candidate?.point ?? null : p.point };
  });

  // Puede haber paradas sólo en el mapa entre dos paradas de la planilla. Se insertan
  // antes de la siguiente coincidencia, conservando el orden de todos los puntos de
  // mapa y el de las filas que contienen fechas o importes.
  const preceding = written.map((): TripPoint[] => []);
  let unmatched: TripPoint[] = [];
  for (const p of imported) {
    if (!p || used.has(p)) continue;
    const index = anchors.get(p);
    if (index === undefined) {
      unmatched.push({ name: p.name, point: p.point, date: "", amount: "" });
    } else {
      preceding[index] = unmatched;
      unmatched = [];
    }
  }
  const points = written.flatMap((p, index) => [...preceding[index], p]).concat(unmatched);
  return { ...leg, origin: from.name, originPoint: from.point, destination: to.name, destinationPoint: to.point, points };
}

/** Una planilla importada puede tener más paradas que el máximo del formulario.
 * Se comparan las cantidades mayores a 50 por tamaño, para admitir reordenar o
 * quitar tramos y conservar esos datos, sin abrir cupos nuevos. */
export function canSaveTripPoints(legs: readonly Leg[], previousLegs: unknown) {
  const large = (counts: number[]) => counts.filter(n => n > MAX_TRIP_POINTS).sort((a, b) => b - a);
  const submitted = large(legs.map(leg => prepareLegMapForEdit(leg).points?.length ?? 0));
  if (!submitted.length) return true;
  if (!Array.isArray(previousLegs)) return false;
  const existing = large(previousLegs.map(raw => {
    const parsed = legSchema.safeParse(raw);
    return parsed.success ? prepareLegMapForEdit(parsed.data).points?.length ?? 0 : 0;
  }));
  return submitted.every((count, i) => count <= (existing[i] ?? MAX_TRIP_POINTS));
}
