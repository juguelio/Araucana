import { z } from "zod";

export const reviewFields = [
  { key: "driver", label: "Atención del chofer" },
  { key: "punctuality", label: "Puntualidad" },
  { key: "vehicle", label: "Estado del vehículo" },
  { key: "cleanliness", label: "Limpieza" },
  { key: "valueForMoney", label: "Relación precio-calidad" }
] as const;

const score = z.string().regex(/^[1-5]$/).transform(Number);
export const reviewSchema = z.object({
  driver: score, punctuality: score, vehicle: score, cleanliness: score,
  valueForMoney: z.union([score, z.literal("na").transform(() => null)]),
  comment: z.string().trim().max(500).transform(value => value || null)
});

export type ReviewDetails = z.output<typeof reviewSchema>;
export const reviewSelect = {
  driver: true, punctuality: true, vehicle: true, cleanliness: true, valueForMoney: true, comment: true
} as const;
