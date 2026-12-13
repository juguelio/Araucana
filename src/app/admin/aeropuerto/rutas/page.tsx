import { AdminShell } from "@/components/admin-shell";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { updateAirportRouteAction } from "../../rutas/actions";
import { RouteForm } from "../../rutas/route-form";
import { CalendarioPartidas } from "./calendario-partidas";

export const metadata = { title: "Aeropuerto · Mes · La Araucana" };

export default async function AirportRoutesPage({ searchParams }: { searchParams: Promise<{ notice?: string; mes?: string; date?: string; editar?: string; panel?: string; agrupar?: string }> }) {
  const user = await getCurrentAdminOrRedirect();
  const [routes, params] = await Promise.all([
    prisma.travelRoute.findMany({ where: { bookingMode: "AIRPORT" }, orderBy: [{ from: "asc" }, { to: "asc" }] }),
    searchParams
  ]);

  return (
    <AdminShell reservationContext={{ service: "aeropuerto" }} role={user.role} eyebrow="Operación" title="Aeropuerto" notice={params.editar ? undefined : params.notice}>
      <CalendarioPartidas porChofer={params.agrupar === "chofer"} date={params.date} mes={params.mes} editar={params.editar} panel={params.panel} notice={params.notice} />
      <h2 id="tarifas" className="admin-section">Rutas y tarifas</h2>
      {routes.map((route) => (
        <details key={route.id} className="plain-card admin-section">
          <summary>{route.from} → {route.to} · {route.isActive ? "Activa" : "Inactiva"}</summary>
          <RouteForm action={updateAirportRouteAction} route={{ ...route, price: route.priceCents / 100 }}
            submitLabel="Guardar cambios" cancelHref="/admin/aeropuerto" />
        </details>
      ))}
      {!routes.length && <p>No hay rutas de aeropuerto cargadas.</p>}
    </AdminShell>
  );
}
