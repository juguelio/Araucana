import Link from "next/link";
import type { ReactNode } from "react";
import type { AccountingIncomeItem } from "@/lib/accounting/types";
import { argentinaDateKey } from "@/lib/booking/admin-filters";

export function EnlaceDeIngreso({ ingreso, origen, soloLectura, children }: {
  ingreso: AccountingIncomeItem; origen: string; soloLectura: boolean; children: ReactNode;
}) {
  if (soloLectura) return <>{children}</>;
  let href: string | undefined;
  if (ingreso.source === "reservation") {
    href = "/admin/reservas/" + encodeURIComponent(ingreso.code) + "?" + new URLSearchParams({ cobros: origen });
  } else if (ingreso.source === "special-trip" && ingreso.tripId) {
    href = "/admin/viajes-especiales/" + encodeURIComponent(ingreso.tripId) + "#facturacion";
  } else if (ingreso.source === "excursion" && ingreso.departureAt) {
    href = "/admin/excursiones/planilla?" + new URLSearchParams({ date: argentinaDateKey(ingreso.departureAt), ...(ingreso.excursionId && { excursion: ingreso.excursionId }) });
  }
  return href ? <Link href={href}>{children}</Link> : <>{children}</>;
}
