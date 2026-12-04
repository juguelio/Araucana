import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { FormularioDeReporte } from "./formulario";

type Props = { searchParams?: Promise<{ creadas?: string; repetidas?: string; sinUnidad?: string; archivo?: string; error?: string }> };

const PESOS = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const NUMERO = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
const FECHA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });
/** `YYYY-MM` del mes argentino de la carga, para abrir Contabilidad en ese período. */
const MES = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });

/**
 * Consumos de toda la flota: se sube el reporte mensual de YPF Ruta y queda cargado por unidad.
 * Abajo, las últimas cargas —y aparte las que vinieron identificadas por DNI del chofer, que no se
 * pueden imputar a una nave sin que alguien las asigne—.
 */
export default async function ConsumosDeFlotaPage({ searchParams }: Props) {
  const sessionUser = await getCurrentAdminOrRedirect();
  const params = (await searchParams) ?? {};

  const [totales, sinUnidad, recientes] = await Promise.all([
    prisma.fuelLoad.aggregate({ _count: { _all: true }, _sum: { liters: true, amountArs: true } }),
    prisma.fuelLoad.count({ where: { vehicleId: null } }),
    prisma.fuelLoad.findMany({
      orderBy: { occurredAt: "desc" },
      take: 25,
      select: { id: true, occurredAt: true, plate: true, liters: true, amountArs: true, station: true, driverName: true, vehicle: { select: { id: true, name: true, licensePlate: true } } }
    })
  ]);

  const aviso = params.error
    ? `No se pudo importar: ${params.error === "sin-archivo" ? "no elegiste ningún archivo." : params.error}`
    : params.creadas !== undefined
      ? `Reporte ${params.archivo ?? ""} importado: ${params.creadas} cargas nuevas, ${params.repetidas} ya estaban, ${params.sinUnidad} sin unidad.`
      : undefined;

  return (
    <AdminShell role={sessionUser.role} title="Consumos de combustible" eyebrow="Naves · Consumos" notice={aviso}>
      <p className="muted nave-nota">
        Se sube el reporte de YPF Ruta tal como llega (<code>.xlsx</code>). Cada carga queda imputada a su unidad
        por patente y el rendimiento se calcula en la ficha de la nave. Si volvés a subir el mismo reporte no se
        duplica: se reconoce por patente, fecha y litros.
      </p>

      <FormularioDeReporte />

      <div className="nave-consumos-totales">
        <div><span className="muted">Cargas cargadas</span><strong>{totales._count._all}</strong></div>
        <div><span className="muted">Litros</span><strong>{NUMERO.format(Number(totales._sum.liters ?? 0))} L</strong></div>
        <div><span className="muted">Importe</span><strong>{PESOS.format(Number(totales._sum.amountArs ?? 0))}</strong></div>
        <div><span className="muted">Sin unidad</span><strong>{sinUnidad}</strong></div>
      </div>

      <h2 className="admin-section-title">Últimas cargas</h2>
      <table className="admin-table">
        <thead>
          <tr><th>Fecha</th><th>Unidad</th><th>Patente</th><th>Litros</th><th>Importe</th><th>Estación</th><th>Chofer</th></tr>
        </thead>
        <tbody>
          {recientes.map((c) => (
            <tr key={c.id}>
              <td>{FECHA.format(c.occurredAt)}</td>
              <td>{c.vehicle ? <Link href={`/admin/naves/${c.vehicle.id}/consumos`}>{c.vehicle.name}</Link> : <span className="muted">sin asignar</span>}</td>
              <td>{c.plate}</td>
              <td>{NUMERO.format(Number(c.liters))}</td>
              <td>{PESOS.format(Number(c.amountArs))}</td>
              <td>{c.station ?? "—"}</td>
              <td>{c.driverName ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {recientes.length ? (
        <p className="muted nave-nota">
          Cada carga entra sola como egreso de combustible en Contabilidad, con la fecha y la estación del reporte ·{" "}
          <Link href={`/admin/contabilidad?month=${MES.format(recientes[0].occurredAt)}&seccion=egresos&gasto=combustible`}>
            ver en Contabilidad
          </Link>.
        </p>
      ) : null}

      {sinUnidad > 0 && (
        <p className="muted nave-nota">
          Las {sinUnidad} cargas «sin asignar» llegaron identificadas por DNI del chofer en vez de patente: quedan
          registradas para no perder el consumo, pero no se pueden imputar a una nave hasta saber cuál era.
        </p>
      )}
    </AdminShell>
  );
}
