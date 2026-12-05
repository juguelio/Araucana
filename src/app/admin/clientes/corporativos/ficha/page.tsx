import { redirect } from "next/navigation";
import { leerAnio } from "../datos";

type Props = { searchParams?: Promise<Record<string, string | undefined>> };

/**
 * La ficha de un cliente corporativo era una segunda pantalla con los mismos datos fiscales que la
 * ficha de Clientes (5-dic). Ahora hay una sola: esto queda para que los links viejos no rompan.
 */
export default async function FichaDeClienteCorporativoPage({ searchParams }: Props) {
  const params = (await searchParams) ?? {};
  const anio = leerAnio(params.anio);
  const cliente = (params.cliente ?? "").slice(0, 200);
  redirect(`/admin/clientes?${new URLSearchParams({ ...(cliente ? { cliente } : {}), anio: String(anio) })}`);
}
