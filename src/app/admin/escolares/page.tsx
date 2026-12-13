import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { Paginador } from "@/components/admin-list/paginador";
import { ROTULO_DE_SERVICIOS } from "@/components/modulo/modulo";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { SchoolAgenda } from "./agenda";
import { SchoolControls, SchoolActions } from "./agenda-controls";
import { loadSchoolAgenda } from "./agenda-data";
import { schoolFilters, schoolHref, type SchoolParams } from "./view";
import agenda from "@/components/service-agenda/agenda.module.css";
import calendar from "@/components/service-agenda/month.module.css";
import styles from "./agenda.module.css";

export const metadata = { title: "Concesiones · Listado · La Araucana" };

export default async function SchoolsPage({ searchParams }: { searchParams: Promise<SchoolParams> }) {
  const user = await getCurrentAdminOrRedirect();
  const params = await searchParams;
  const filters = schoolFilters(params);
  const today = argentinaDateKey();
  const result = await loadSchoolAgenda(filters, today);
  const { days, total, totalPages, size, offset } = result;
  const hrefPagina = (pagina: number) => schoolHref(filters, { pagina });
  if (filters.pagina > totalPages) redirect(hrefPagina(totalPages));
  return <AdminShell title="Concesiones" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}
    notice={typeof params.aviso === "string" ? params.aviso : undefined}
    action={<SchoolActions date={filters.fecha ?? today} tipo={filters.tipo} />}>
    <section className={`${agenda.week} ${calendar.month} ${styles.screen}`} aria-label="Listado de Concesiones">
      <SchoolControls filters={filters} today={today} {...result} />
      <div role="region" aria-label={filters.fecha ? "Servicios del día" : "Servicios del listado"}>
        <FilasContinuas pagina={filters.pagina}><SchoolAgenda days={days} today={today} filters={filters} /></FilasContinuas>
      </div>
      <Paginador page={filters.pagina} totalPages={totalPages} total={total} desde={offset + 1} hasta={offset + size}
        hrefPagina={hrefPagina} etiqueta="Concesiones" />
    </section>
  </AdminShell>;
}
