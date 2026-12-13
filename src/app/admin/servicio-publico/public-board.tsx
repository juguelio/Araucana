import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { Paginador } from "@/components/admin-list/paginador";
import { ROTULO_DE_SERVICIOS } from "@/components/modulo/modulo";
import { ServicePublicNav } from "@/components/service-public-nav";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { PublicAgenda, PublicMonth } from "./agenda";
import { PublicControls } from "./agenda-controls";
import { loadPublicAgenda } from "./agenda-data";
import { publicFilters, publicHref, type PublicParams } from "./view";
import agenda from "@/components/service-agenda/agenda.module.css";
import calendar from "@/components/service-agenda/month.module.css";
import styles from "./agenda.module.css";

export async function PublicBoard({ params, monthly = false }: { params: PublicParams; monthly?: boolean }) {
  const user = await getCurrentReservationsUserOrRedirect();
  const admin = isAdminRole(user.role);
  const today = argentinaDateKey();
  const parsed = publicFilters(params);
  const month = monthly ? calendarMonth(params.mes, today, parsed.fecha) : undefined;
  const filters = month ? { ...parsed, vista: "todos" as const, fecha: null, referencia: null, pagina: 1 } : parsed;
  const result = await loadPublicAgenda(filters, today, month?.days);
  const { days, totalPages, total, offset, size } = result;
  const hrefPagina = (pagina: number) => publicHref(filters, { pagina });
  if (filters.pagina > totalPages) redirect(hrefPagina(totalPages));
  const notice = params.ok ?? params.error;
  const props = { days, filters, admin, today };

  return <AdminShell reservationContext={{ service: "regular", date: filters.fecha }} title="Servicio público" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}
    notice={typeof notice === "string" ? notice : undefined}>
    <ServicePublicNav actual="boleteria" mostrarRutas={admin} />
    <section className={`${agenda.week} ${calendar.month} ${styles.screen}`} aria-label={month ? "Mes de Servicio público" : "Listado de Servicio público"}>
      <PublicControls filters={filters} today={today} month={month} result={result} />
      {month ? <PublicMonth {...props} month={month} /> : <>
        <FilasContinuas pagina={filters.pagina}><PublicAgenda {...props} /></FilasContinuas>
        <Paginador page={filters.pagina} totalPages={totalPages} total={total} desde={offset + 1} hasta={offset + size}
          hrefPagina={hrefPagina} etiqueta="Servicio público" />
      </>}
    </section>
  </AdminShell>;
}
