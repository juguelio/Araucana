import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { TemporalField } from "@/components/temporal/temporal-field";
import { getCurrentAccountingReaderOrRedirect } from "@/lib/auth/admin";
import { arqueoPorMedio, totalesDeCaja } from "@/lib/accounting/caja";
import { createMonthPeriod } from "@/lib/accounting/period";
import { getAccountingReport } from "@/lib/accounting/service";
import "../contabilidad.css";

const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency, currencyDisplay: "code" }).format(cents / 100);

export const metadata = { title: "Caja · Contabilidad" };

/**
 * Caja del período: cuánto entró y cuánto salió por cada medio de pago.
 *
 * No hay cuentas bancarias todavía: el medio (efectivo, transferencia, tarjeta) es la unidad mínima
 * y es lo que se cuenta al cerrar el día en la oficina. Los cobros sin medio cargado no se reparten
 * a ojo: van a su propia fila, que es la lista de tareas para dejarlo cerrado.
 */
export default async function CajaPage({ searchParams }: {
  searchParams: Promise<{ month?: string }>;
}) {
  // Contabilidad la lee también el contador, que no edita: la caja es lectura.
  const actor = await getCurrentAccountingReaderOrRedirect();
  const query = await searchParams;
  const month = typeof query.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month)
    ? query.month
    : new Date().toISOString().slice(0, 7);
  const period = createMonthPeriod(month);
  const report = await getAccountingReport({ period });
  const filas = arqueoPorMedio(report.incomes, report.expenses);
  const totales = totalesDeCaja(filas);
  const sinMedio = totales.reduce((sum, total) => sum + total.movimientosSinMedio, 0);

  return (
    <AdminShell role={actor.role} eyebrow={period.label} title="Caja" action={
      <Link className="ghost-button" href={`/admin/contabilidad?month=${month}`}>Volver a Contabilidad</Link>}>
      <form className="filter-bar" action="/admin/contabilidad/caja">
        <TemporalField label="Mes" name="month" kind="month" defaultValue={month} required />
        <button className="ghost-button" type="submit">Filtrar</button>
      </form>

      {totales.length ? (
        <section className="admin-grid">
          {totales.map((total) => (
            <div className="admin-card" key={total.currency}>
              <span className="muted">Saldo de caja · {total.currency}</span>
              <strong>{money(total.saldoCents, total.currency)}</strong>
              <span className="muted">
                Entró {money(total.ingresosCents, total.currency)} · Salió {money(total.egresosCents, total.currency)}
              </span>
            </div>
          ))}
        </section>
      ) : (
        <div className="plain-card admin-section">
          <h2>Sin movimientos en {period.label.toLowerCase()}</h2>
          <p className="muted">Cuando haya cobros o egresos cargados, acá aparece el arqueo por medio de pago.</p>
        </div>
      )}

      {sinMedio > 0 ? (
        <div className="plain-card admin-section">
          <h2>Hay {sinMedio} {sinMedio === 1 ? "movimiento" : "movimientos"} sin medio de pago</h2>
          <p className="muted">
            Un cobro o egreso sin medio no se puede arquear. Completalo en la ficha del movimiento y el saldo
            de caja se corrige solo.
          </p>
        </div>
      ) : null}

      {filas.length ? (
        <section className="plain-card admin-section">
          <h2>Por medio de pago</h2>
          <table className="data-table embedded-table">
            <thead>
              <tr>
                <th>Medio</th>
                <th>Moneda</th>
                <th>Ingresos</th>
                <th>Egresos</th>
                <th>Saldo</th>
                <th>Movimientos</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((fila) => (
                <tr key={`${fila.medio}-${fila.currency}`}>
                  <td>{fila.label}</td>
                  <td>{fila.currency}</td>
                  <td>{money(fila.ingresosCents, fila.currency)}</td>
                  <td>{money(fila.egresosCents, fila.currency)}</td>
                  <td><strong>{money(fila.saldoCents, fila.currency)}</strong></td>
                  <td>{fila.movimientos}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </AdminShell>
  );
}
