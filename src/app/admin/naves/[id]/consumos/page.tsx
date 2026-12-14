import { AdminShell } from "@/components/admin-shell";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { rendimientoPromedio, rendimientosDeCargas } from "@/lib/fleet/consumos";
import { prisma } from "@/lib/db/prisma";
import { CabeceraDeNave, SinDatos, cargarNave, nombreDeNave } from "../ficha-de-nave";

type Props = { params: Promise<{ id: string }> };

const PESOS = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const FECHA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });
const NUMERO = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

/**
 * Consumos de la unidad según el reporte de YPF Ruta: qué cargó, dónde y a qué precio, y —cuando el
 * playero anotó el odómetro— cuántos kilómetros hizo por litro. La carga se puede hacer por patente
 * o por DNI del chofer; las que no tienen patente quedan listadas abajo para asignarlas a mano.
 */
export default async function ConsumosDeNavePage({ params }: Props) {
  const sessionUser = await getCurrentOfficeUserOrRedirect();
  const { id } = await params;
  const nave = await cargarNave(id);
  const filas = await prisma.fuelLoad.findMany({
    where: { vehicleId: id },
    orderBy: { occurredAt: "desc" },
    select: { id: true, occurredAt: true, station: true, locality: true, product: true, liters: true, amountArs: true, odometerKm: true, driverName: true }
  });

  const cargas = filas.map((f) => ({
    ...f,
    liters: Number(f.liters),
    amountArs: Number(f.amountArs)
  }));
  const tramos = rendimientosDeCargas(cargas);
  const promedio = rendimientoPromedio(tramos);
  const litros = cargas.reduce((total, c) => total + c.liters, 0);
  const importe = cargas.reduce((total, c) => total + c.amountArs, 0);
  const ultima = cargas[0] ?? null;
  // El rendimiento de cada carga es el tramo que termina en ella: se busca por fecha.
  const kmPorCarga = new Map(tramos.map((t) => [t.hasta.getTime(), t]));

  return (
    <AdminShell role={sessionUser.role} title={nombreDeNave(nave)} eyebrow="Naves · Consumos">
      <CabeceraDeNave nave={nave} seccion="consumos" />

      {cargas.length === 0 ? (
        <SinDatos titulo="Sin consumos cargados">Se importan del reporte de YPF Ruta de la unidad.</SinDatos>
      ) : (
        <>
          <div className="nave-consumos-totales">
            <div><span className="muted">Cargas</span><strong>{cargas.length}</strong></div>
            <div><span className="muted">Litros</span><strong>{NUMERO.format(litros)} L</strong></div>
            <div><span className="muted">Importe</span><strong>{PESOS.format(importe)}</strong></div>
            <div><span className="muted">Rendimiento</span><strong>{promedio ? `${NUMERO.format(promedio)} km/L` : "sin odómetro"}</strong></div>
          </div>

          <p className="muted nave-nota">
            Última carga: {FECHA.format(ultima!.occurredAt)} en {ultima!.station ?? "estación sin nombre"}
            {ultima!.odometerKm ? ` · odómetro ${NUMERO.format(ultima!.odometerKm)} km` : ""}. El rendimiento sale de las
            cargas consecutivas que tienen odómetro: si falta o baja, esa carga no aporta tramo y no se inventa un
            número.
          </p>

          <table className="admin-table">
            <thead>
              <tr>
                <th>Fecha</th><th>Producto</th><th>Litros</th><th>Importe</th><th>Odómetro</th><th>km/L</th>
                <th>Estación</th><th>Chofer</th>
              </tr>
            </thead>
            <tbody>
              {cargas.map((c) => {
                const tramo = kmPorCarga.get(new Date(c.occurredAt).getTime());
                return (
                  <tr key={c.id}>
                    <td>{FECHA.format(c.occurredAt)}</td>
                    <td>{c.product ?? "—"}</td>
                    <td>{NUMERO.format(c.liters)}</td>
                    <td>{PESOS.format(c.amountArs)}</td>
                    <td>{c.odometerKm ? NUMERO.format(c.odometerKm) : "—"}</td>
                    <td>{tramo ? NUMERO.format(tramo.kmPorLitro) : "—"}</td>
                    <td>{c.station ?? "—"}{c.locality ? ` · ${c.locality}` : ""}</td>
                    <td>{c.driverName ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </AdminShell>
  );
}
