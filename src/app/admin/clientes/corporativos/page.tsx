import { redirect } from "next/navigation";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";

type Props = { searchParams?: Promise<Record<string, string | undefined>> };

/**
 * El ranking de clientes por plata se mudó a Contabilidad (5-dic): ahí sólo entran administración y
 * super administración, así que la secretaría no ve los números de cada empresa. Esto queda para que
 * los links guardados no rompan; si quien entra no es administración, vuelve a Clientes.
 */
export default async function RankingDeClientesCorporativosPage({ searchParams }: Props) {
  const session = await getCurrentReservationsUserOrRedirect();
  const params = (await searchParams) ?? {};
  if (!isAdminRole(session.role)) redirect("/admin/clientes");

  const qs = new URLSearchParams({ seccion: "viajes" });
  if (params.anio) qs.set("anio", params.anio);
  if (params.q) qs.set("q", params.q);
  if (params.orden && params.orden !== "plata") qs.set("orden", params.orden);
  redirect(`/admin/contabilidad?${qs.toString()}`);
}
