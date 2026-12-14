import { EnlaceDeIngreso } from "./enlace-de-ingreso";
import Link from "next/link";
import { Cifras, type Cifra } from "@/components/modulo/modulo";
import { ACCOUNTING_CATEGORY_LABELS, EXPENSE_METHOD_LABELS, type AccountingReport } from "@/lib/accounting/types";
import { codigoCorto, rutaCorta, type Seccion } from "@/lib/accounting/secciones";
import { etiquetaDelDia } from "@/lib/accounting/dia";
import { plata as formatCurrency } from "../clientes/corporativos/formato";

/**
 * Contabilidad · vista diaria (6-dic). Responde «¿qué se movió hoy?» con el mismo criterio de fecha
 * que `lib/accounting/dia.ts`: el día argentino. Un renglón por movimiento, con la hora cuando la hay
 * (la reserva se aprueba en un instante; el egreso y el cobro de un viaje son una fecha sin hora).
 */

const horaFormatter = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires"
});

const importe = (cents: number, currency: string) => formatCurrency(cents, currency);

function metodo(metodo: string | null) {
  if (!metodo) return "sin medio";
  return EXPENSE_METHOD_LABELS[metodo as keyof typeof EXPENSE_METHOD_LABELS] ?? metodo;
}

function categoria(category: string) {
  return ACCOUNTING_CATEGORY_LABELS[category as keyof typeof ACCOUNTING_CATEGORY_LABELS] ?? "Otros";
}

export function DiaDeContabilidad({
  fecha,
  report,
  hrefSeccion,
  origen, soloLectura
}: {
  fecha: string;
  report: AccountingReport;
  hrefSeccion: (destino: Seccion) => string;
  origen: string; soloLectura: boolean;
}) {
  const monedas = [...new Set([...report.incomes, ...report.expenses].map((mov) => mov.currency))];
  if (!monedas.length) monedas.push("ARS");
  const varias = monedas.length > 1;

  const cifrasDe = (moneda: string): Cifra[] => {
    const delDia = (movs: { currency: string; amountCents: number }[]) => {
      const propios = movs.filter((mov) => mov.currency === moneda);
      return { total: propios.reduce((suma, mov) => suma + mov.amountCents, 0), cuantos: propios.length };
    };
    const ingreso = delDia(report.incomes);
    const egreso = delDia(report.expenses);
    const ingresos = ingreso.total;
    const egresos = egreso.total;
    const sufijo = varias ? ` (${moneda})` : "";
    const movimientos = (cuantos: number) => `${cuantos} ${cuantos === 1 ? "movimiento" : "movimientos"}`;
    return [
      { rotulo: `Saldo del día${sufijo}`, valor: importe(ingresos - egresos, moneda), alerta: ingresos - egresos < 0 },
      { rotulo: `Ingresos del día${sufijo}`, valor: importe(ingresos, moneda), href: "#cont-d-ingresos",
        detalle: movimientos(ingreso.cuantos) },
      { rotulo: `Egresos del día${sufijo}`, valor: importe(egresos, moneda), href: "#cont-d-egresos",
        detalle: movimientos(egreso.cuantos) }
    ];
  };

  const ingresos = [...report.incomes].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
  const egresos = [...report.expenses].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
  const mayorPorMoneda = new Map<string, number>();
  for (const grupo of report.expensesByCategory) {
    mayorPorMoneda.set(grupo.currency, Math.max(mayorPorMoneda.get(grupo.currency) ?? 0, grupo.amountCents));
  }
  const dia = etiquetaDelDia(fecha);
  const diaConMayuscula = dia.replace(/^./, (letra) => letra.toUpperCase());

  return (
    <>
      <p className="muted flights-note">
        <strong>{diaConMayuscula}</strong> · el día se cuenta en hora argentina: la reserva por la fecha en que se aprobó el pago,
        los cobros de viajes especiales y los egresos por la fecha que se les cargó, y el combustible por el día de la carga.
      </p>

      <div className="cont-cifras">
        {monedas.map((moneda) => (
          <Cifras key={moneda} etiqueta={`Movimiento del día${varias ? ` en ${moneda}` : ""}`} cifras={cifrasDe(moneda)} />
        ))}
      </div>

      <div className="cont-resumen">
        <section className="plain-card admin-section cont-bloque" aria-labelledby="cont-d-ingresos">
          <header className="cont-bloque-cabeza">
            <h2 id="cont-d-ingresos">Plata que entró</h2>
            <Link className="table-link" href={hrefSeccion("ingresos")}>Ver el mes</Link>
          </header>
          {ingresos.length ? (
            <ul className="cont-lista" role="list" aria-label="Ingresos del día">
              {ingresos.map((mov) => (
                <li key={mov.id}>
                  <span className="cont-lista-fecha">
                    {mov.source === "reservation" ? horaFormatter.format(mov.occurredAt) : "—"}
                  </span>
                  <span className="cont-lista-quien">
                    <strong>
                      <EnlaceDeIngreso ingreso={mov} origen={origen} soloLectura={soloLectura}>
                        {mov.tripId ? mov.code : rutaCorta(mov.routeFrom, mov.routeTo)}
                      </EnlaceDeIngreso>
                    </strong>
                    <small title={mov.code}>
                      {mov.tripId ? `Viaje especial · ${mov.routeTo}` : codigoCorto(mov.code)}
                      {mov.vehicleName ? ` · ${mov.vehicleName}` : ""}
                    </small>
                  </span>
                  <strong className="cont-num">{importe(mov.amountCents, mov.currency)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="cont-vacio">No entró plata el {dia}.</p>
          )}
        </section>

        <section className="plain-card admin-section cont-bloque" aria-labelledby="cont-d-egresos">
          <header className="cont-bloque-cabeza">
            <h2 id="cont-d-egresos">Plata que salió</h2>
            <Link className="table-link" href={hrefSeccion("egresos")}>Ver el mes</Link>
          </header>
          {egresos.length ? (
            <ul className="cont-lista" role="list" aria-label="Egresos del día">
              {egresos.map((mov) => (
                <li key={mov.id}>
                  <span className="cont-lista-quien">
                    <strong>{mov.vendor?.trim() || categoria(mov.category)}</strong>
                    <small>
                      {categoria(mov.category)} · {metodo(mov.method)}
                      {mov.vehicle?.name ? ` · ${mov.vehicle.name}` : ""}
                      {mov.source === "ypf" && mov.plate ? ` · ${mov.plate}` : ""}
                    </small>
                  </span>
                  <strong className="cont-num">{importe(mov.amountCents, mov.currency)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="cont-vacio">No salió plata el {dia}.</p>
          )}
        </section>

        <section className="plain-card admin-section cont-bloque cont-bloque-ancho" aria-labelledby="cont-d-categorias">
          <header className="cont-bloque-cabeza">
            <h2 id="cont-d-categorias">En qué se fue lo del día</h2>
            <Link className="table-link" href={hrefSeccion("egresos")}>Ver los egresos del mes</Link>
          </header>
          {report.expensesByCategory.length ? (
            <ul className="cont-categorias-lista" role="list">
              {report.expensesByCategory.map((grupo) => (
                <li key={`${grupo.id}-${grupo.currency}`}>
                  <span>{grupo.label}{varias ? ` (${grupo.currency})` : ""}</span>
                  <div className="cont-barra" aria-hidden>
                    {/* Un mínimo visible: con una diferencia grande, la barra chica desaparecía. */}
                    <span style={{ width: `${Math.max(2, (grupo.amountCents / (mayorPorMoneda.get(grupo.currency) || grupo.amountCents)) * 100).toFixed(1)}%` }} />
                  </div>
                  <strong>{importe(grupo.amountCents, grupo.currency)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="cont-vacio">Sin egresos cargados el {dia}.</p>
          )}
        </section>
      </div>
    </>
  );
}
