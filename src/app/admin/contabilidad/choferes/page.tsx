import { TemporalField } from "@/components/temporal/temporal-field";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Cifras } from "@/components/modulo/modulo";
import { AdminShell } from "@/components/admin-shell";
import { saldoSalarial } from "@/lib/accounting/saldo-salarial";
import { createMonthPeriod } from "@/lib/accounting/period";
import { horasExtrasDelMes } from "@/lib/accounting/horas-extras-config";
import { plataDeExtras } from "@/lib/accounting/horas-de-choferes";
import { formatoHoras } from "@/lib/public-service/workdays";
import { ETIQUETA_ESTADO_SUELDO, estadoDeSueldo } from "@/lib/accounting/sueldos";
import { formatExpiryDay, todayInArgentina } from "@/lib/admin/driver-documents";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { createSalaryPaymentAction } from "../actions";
import { PagoDeSueldo } from "../modales";
import "../contabilidad.css";

const base = "/admin/contabilidad/choferes";
const DIA_SEMANA = new Intl.DateTimeFormat("es-AR", { weekday: "short", timeZone: "UTC" });
/** «mar 10/11». */
const DIA = { format: (fecha: Date) => `${DIA_SEMANA.format(fecha).replace(".", "")} ${fecha.toISOString().slice(8, 10)}/${fecha.toISOString().slice(5, 7)}` };
const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency, currencyDisplay: "code" }).format(cents / 100);

/** Ficha de sueldo de un chofer: lo vigente en su ficha, los pagos del período y lo que falta. */
export default async function ControlChoferes({ searchParams }: {
  searchParams: Promise<{ month?: string; chofer?: string }>;
}) {
  const actor = await getCurrentAdminOrRedirect();
  const query = await searchParams;
  const today = todayInArgentina();
  const month = typeof query.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month) ? query.month : today.slice(0, 7);
  const period = createMonthPeriod(month);
  const drivers = await prisma.user.findMany({
    where: { role: "DRIVER" },
    orderBy: [{ isActive: "desc" }, { name: "asc" }, { email: "asc" }],
    select: { id: true, name: true, email: true, role: true, isActive: true, monthlySalaryCents: true, salaryCurrency: true }
  });
  const driver = typeof query.chofer === "string" ? drivers.find((item) => item.id === query.chofer) : drivers[0];
  if (query.chofer && !driver) notFound();
  const payments = driver ? await prisma.accountingEntry.findMany({
    where: { userId: driver.id, voidedAt: null, salaryPeriod: month, category: { in: ["DRIVER_SALARY", "SECRETARY_SALARY"] } },
    select: { id: true, occurredAt: true, currency: true, amountCents: true, notes: true },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }]
  }) : [];
  // Horas del mes día por día (8-dic): todos los servicios de la Jornada, con las extras marcadas.
  const horas = driver ? await horasExtrasDelMes(month) : null;
  const suyas = horas?.choferes.find((chofer) => chofer.driverId === driver?.id) ?? null;
  const resumen = driver ? await saldoSalarial(driver.id, month) : null;
  const paid = resumen?.pagado ?? 0;
  const adelantado = resumen?.adelantado ?? 0;
  const salary = resumen?.sueldo ?? null;
  const cubierto = paid + adelantado;

  return (
    <AdminShell role={actor.role} eyebrow="Contabilidad" title="Sueldos de choferes" action={
      <Link className="ghost-button" href={`/admin/contabilidad?month=${month}&seccion=sueldos`}>Volver a sueldos</Link>}>
      {driver ? (
        <>
          <form action={base} className="plain-card admin-form-grid">
            <label>Chofer
              <select name="chofer" defaultValue={driver.id}>
                {drivers.map((item) => (
                  <option key={item.id} value={item.id}>{item.name || item.email}{item.isActive ? "" : " · inactivo"}</option>
                ))}
              </select>
            </label>
            <TemporalField label="Mes" required kind="month" name="month" defaultValue={month} />
            <button className="button" type="submit">Consultar sueldo</button>
          </form>
          <section className="plain-card admin-section">
            <h2>Sueldo de {period.label.toLowerCase()}</h2>
            <div className="cont-cifras">
              <Cifras etiqueta={`Liquidación de ${driver.name || driver.email}`} cifras={[
                { rotulo: salary !== null && cubierto > salary ? "Excedente" : "Saldo pendiente",
                  valor: salary === null ? "Por definir" : money(Math.abs(salary - cubierto), driver.salaryCurrency),
                  detalle: ETIQUETA_ESTADO_SUELDO[estadoDeSueldo(salary, cubierto)] },
                { rotulo: "Sueldo vigente en ficha", valor: salary === null ? "Sin cargar" : money(salary, driver.salaryCurrency) },
                { rotulo: "Pagado", valor: money(paid, driver.salaryCurrency) },
                { rotulo: "Adelantos", valor: money(adelantado, driver.salaryCurrency) }
              ]} />
            </div>
            {payments.length ? (
              <ul>
                {payments.map((pago) => (
                  <li key={pago.id}>{formatExpiryDay(pago.occurredAt)} · {money(pago.amountCents, pago.currency)}{pago.notes ? ` · ${pago.notes}` : ""}</li>
                ))}
              </ul>
            ) : <p>Sin pagos registrados para este período.</p>}
            {driver.isActive && (salary === null || cubierto < salary) ? (
              <PagoDeSueldo
                action={createSalaryPaymentAction}
                users={[{ id: driver.id, name: driver.name, email: driver.email, role: driver.role, monthlySalaryCents: driver.monthlySalaryCents }]}
                userId={driver.id}
                mes={month}
                fecha={today}
                nombre={driver.name || driver.email}
                trigger="Registrar pago"
                triggerClassName="button"
              />
            ) : null}
          </section>
          <section className="plain-card admin-section" aria-labelledby="horas-del-mes">
            <h2 id="horas-del-mes">Horas de {period.label.toLowerCase()}, día por día</h2>
            <p className="muted">
              Todos los servicios del mes (público, aeropuerto, viajes especiales, Chapelco y concesiones). Son extras las horas por
              encima de {horas?.config.umbralDiario ?? 8} h en un día.
              {horas && !horas.config.criterio ? " Criterio provisorio: los viajes largos cuentan de punta a punta hasta que se defina cómo se devengan." : ""}
            </p>
            {suyas?.porDia.length ? (
              <>
                <p>
                  <strong>{formatoHoras(suyas.horas)}</strong> en {suyas.dias} {suyas.dias === 1 ? "día" : "días"} ·{" "}
                  <strong>{formatoHoras(suyas.extras)} extras</strong> en {suyas.diasConExtras} {suyas.diasConExtras === 1 ? "día" : "días"}
                  {(() => {
                    const plata = horas ? plataDeExtras(suyas.extras, salary, horas.config) : null;
                    return plata ? <> · {money(plata, driver.salaryCurrency)} a liquidar</> : null;
                  })()}
                </p>
                <div className="cont-tabla-scroll">
                  <table className="data-table embedded-table">
                    <thead><tr><th scope="col">Día</th><th scope="col">Servicios</th><th scope="col">Horas</th><th scope="col">Extras</th></tr></thead>
                    <tbody>
                      {suyas.porDia.map((dia) => (
                        <tr key={dia.dia} data-extras={dia.extras > 0 || undefined}>
                          <td>{DIA.format(new Date(`${dia.dia}T12:00:00Z`))}</td>
                          <td>
                            {dia.servicios.join(" · ")}
                            {dia.largo ? <small className="muted"> · viaje largo</small> : null}
                            {dia.estimado ? <small className="muted"> · horario estimado</small> : null}
                            {dia.sinHorario ? <small className="muted"> · concesión sin horario</small> : null}
                          </td>
                          <td className="cont-num">{formatoHoras(dia.horas)}</td>
                          <td className="cont-num">{dia.extras ? <strong>{formatoHoras(dia.extras)}</strong> : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : <p>Sin servicios asignados en {period.label.toLowerCase()}.</p>}
          </section>
        </>
      ) : (
        <section className="plain-card admin-section">
          <h2>Todavía no hay choferes cargados</h2>
          <Link href="/admin/choferes">Gestionar choferes</Link>
        </section>
      )}
    </AdminShell>
  );
}
