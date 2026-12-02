import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { ConcesionesNav } from "@/components/concesiones-nav";
import { MonthlyCalendar } from "@/components/monthly-calendar/monthly-calendar";
import { ROTULO_DE_SERVICIOS, SelectorDeVista, vistasDeModulo } from "@/components/modulo/modulo";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { leerTipoDeConcesion } from "@/lib/school-runs/kinds";
import { lunesDe } from "@/lib/school-runs/week";

const base = "/admin/escolares";
export const metadata = { title: "Concesiones · Mes · La Araucana" };

export default async function ConcesionesMonthPage({ searchParams }: {
  searchParams: Promise<{ mes?: string; tipo?: string; fecha?: string }>;
}) {
  const user = await getCurrentReservationsUserOrRedirect();
  const params = await searchParams;
  const today = argentinaDateKey();
  const month = calendarMonth(params.mes, today, params.fecha);
  const tipo = leerTipoDeConcesion(params.tipo);
  const suffix = tipo ? `&tipo=${tipo}` : "";
  const runs = await prisma.schoolRun.findMany({
    where: { serviceDate: month.range, ...(tipo ? { kind: tipo } : {}) },
    select: { serviceDate: true, routeName: true }, orderBy: [{ serviceDate: "asc" }, { routeName: "asc" }]
  });
  const titles = new Map<string, string[]>();
  for (const run of runs) {
    const date = run.serviceDate.toISOString().slice(0, 10);
    if (!titles.has(date)) titles.set(date, []);
    titles.get(date)!.push(run.routeName);
  }
  const dayHref = (date: string) => `${base}?fecha=${date}${suffix}`;
  const week = `${base}/semana?semana=${lunesDe(month.selected)}&fecha=${month.selected}${suffix}`;
  return <AdminShell title="Concesiones" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}
    action={<div className="inline-actions"><Link className="ghost-button" href={`${base}/importar`}>Importar</Link>
      <Link className="button" href={`${base}/nuevo?fecha=${month.selected}${suffix}`}>Nuevo servicio</Link></div>}>
    <ConcesionesNav actual={tipo ?? "todos"} mes={month.key} />
    <SelectorDeVista actual="mes" opciones={vistasDeModulo(week, dayHref(month.selected), undefined, `${base}/mes?mes=${month.key}${suffix}`)} />
    <MonthlyCalendar month={month} today={today} path={`${base}/mes`} filters={tipo ? { tipo } : {}}
      singular="servicio" plural="servicios" days={month.days.map(date => ({
        date, titles: titles.get(date) ?? [], href: dayHref(date) + "#listado-del-dia"
      }))} />
  </AdminShell>;
}
