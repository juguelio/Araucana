import { redirect } from "next/navigation";

export type ServiceEntryQuery = Record<string, string | string[] | undefined>;

export function redirectToService(service: "especial" | "excursion" | "concesion", params: ServiceEntryQuery): never {
  const query = new URLSearchParams({ servicio: service });
  for (const [name, value] of Object.entries(params)) {
    if (name === "servicio" || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(name, item);
  }
  redirect(`/admin/reservas/nueva?${query}`);
}
