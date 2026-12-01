import { z } from "zod";

const pairs = z.array(z.object({ vehicleId: z.string(), driverId: z.string() })).max(100);

/** null distingue el formulario anterior de una lista vacía enviada intencionalmente. */
export function readCrew(form: FormData) {
  if (!form.has("crew")) return null;
  try {
    const crew = pairs.parse(JSON.parse(String(form.get("crew"))));
    if (crew.some((p, i) => !p.vehicleId && (i > 0 || !p.driverId))) return { error: "Elegí una nave para cada asignación." } as const;
    const vehicles = crew.map(pair => pair.vehicleId);
    const drivers = crew.flatMap(pair => pair.driverId || []);
    if (new Set(vehicles).size !== vehicles.length || new Set(drivers).size !== drivers.length) return { error: "Una nave o un chofer se repite en el servicio." } as const;
    return { crew } as const;
  } catch {
    return { error: "Revisá las naves y choferes elegidos." } as const;
  }
}
