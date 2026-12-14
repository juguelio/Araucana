import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { catalogueLodgings, municipalLodgingSuggestion } from "./lodging-catalogue";
import type { AirportPlaceSuggestion } from "./place-suggestions";
import type { PickupPoint } from "./pickup-zone";

export const pointSchema = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);
const prefix = "airport.lodgingPoint.";
export const lodgingKey = (id: string) => prefix + id;
const catalogue = new Map(catalogueLodgings.map(item => [item.id, item]));

export function savedPoint(id: string, raw?: string) {
  const item = catalogue.get(id);
  if (!raw || !item) return null;
  try {
    const value = JSON.parse(raw);
    if (value.name === item.name && value.address === item.address) return pointSchema.parse(value.point);
  } catch { /* Una configuración inválida no reemplaza la referencia del catálogo. */ }
  return null;
}

export async function lodgingPoints(ids?: string[]) {
  const rows = await prisma.appSetting.findMany({
    where: { key: ids ? { in: ids.map(lodgingKey) } : { startsWith: prefix } },
    select: { key: true, value: true }
  });
  const points: Record<string, PickupPoint> = {};
  for (const row of rows) {
    const id = row.key.slice(prefix.length);
    const point = savedPoint(id, row.value);
    if (point) points[id] = point;
  }
  return points;
}

export function correctedLodging(id: string, point: PickupPoint): AirportPlaceSuggestion {
  const original = municipalLodgingSuggestion(catalogue.get(id)!);
  return { label: original.label, source: original.source, lodgingId: id, point, approximate: false,
    precision: "exact", locationMatch: "establishment", detail: "Entrada marcada por La Araucana" };
}
