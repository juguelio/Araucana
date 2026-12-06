import { notFound, redirect } from "next/navigation";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { hrefFicha } from "../corporativos/formato";

export default async function ReservasDeAgencia({ searchParams }: { searchParams: Promise<{ cliente?: string | string[] }> }) {
  await getCurrentReservationsUserOrRedirect();
  const { cliente } = await searchParams;
  if (typeof cliente !== "string" || !cliente.trim()) notFound();
  redirect(hrefFicha(cliente.trim(), undefined, "reservas"));
}
