import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { enHoraArgentina } from "@/lib/accounting/period";
import type { AccountingPeriod } from "@/lib/accounting/types";
import { rutaCajaAdministrativa } from "./caja/periodo";
import { formatearImportes, Icono } from "./caja/presentacion";

export async function EfectivoAdministrativo({ periodo, origen }: { periodo: AccountingPeriod; origen: string }) {
  const mes = periodo.from.toISOString().slice(0, 7);
  const saldos = await prisma.cashMovement.groupBy({
    by: ["currency"], where: { register: "ADMINISTRATION", createdAt: { lt: enHoraArgentina(periodo).to } }, _sum: { amountCents: true }
  });
  return <section className="plain-card admin-section cont-disponible" aria-labelledby="cont-efectivo">
    <header className="cont-seccion-cabeza"><div>
      <h2 id="cont-efectivo">Efectivo administrativo</h2>
      <p>Saldo acumulado de la caja de Quique, Vale y Kevin.</p>
    </div></header>
    <div>{["ARS", "USD"].map(moneda => <Link key={moneda} aria-label={`Abrir caja administrativa en ${moneda}`}
      href={rutaCajaAdministrativa + "?" + new URLSearchParams({ month: mes, moneda, origen })}>
      <span>{moneda === "ARS" ? "Pesos" : "Dólares"} · {moneda}</span>
      <strong>{formatearImportes(moneda)(saldos.find(fila => fila.currency === moneda)?._sum.amountCents ?? 0)}</strong><Icono nombre="siguiente" />
    </Link>)}</div>
  </section>;
}
