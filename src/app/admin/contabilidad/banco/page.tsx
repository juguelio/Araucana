import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { candidatosDeCobro } from "@/lib/bank/conciliar";
import { sugerirCobro, type CandidatoDeCobro } from "@/lib/bank/reconcile";
import { prisma } from "@/lib/db/prisma";
import { EGRESO_VINCULADO, egresosDeLaBandeja } from "@/lib/bank/egresos-existentes";
import { EgresoDelDebito, etiquetaEgreso } from "./egreso-del-debito";
import { conciliarCobroAction, ignorarAction, importarExtractoAction, reabrirAction } from "./actions";
import { FormularioDeExtracto } from "./formulario-extracto";
import "./banco.css";

type Props = { searchParams?: Promise<Record<string, string | undefined>> };

const BASE = "/admin/contabilidad/banco";
const ZONA = "America/Argentina/Salta";

const PESOS = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });
const DOLARES = new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const FECHA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: ZONA });

const dinero = (cents: number, currency: string) => (currency === "USD" ? DOLARES : PESOS).format(cents / 100);

const ESTADOS = [
  { id: "NEW", label: "Sin conciliar" },
  { id: "MATCHED", label: "Conciliados" },
  { id: "IGNORED", label: "Descartados" }
] as const;

type Estado = (typeof ESTADOS)[number]["id"];

/**
 * Conciliación bancaria: se sube el extracto (OFX o CSV) y cada movimiento se cuelga de la reserva
 * que lo pagó o del egreso que corresponde. La app sugiere por referencia y por importe + fecha,
 * pero nunca concilia sola: el banco dice que la plata se movió, la oficina dice de qué era.
 */
export default async function BancoPage({ searchParams }: Props) {
  await getCurrentAdminOrRedirect();
  const params = (await searchParams) ?? {};
  const estado: Estado = (ESTADOS.find((e) => e.id === params.estado)?.id ?? "NEW") as Estado;
  const notice = params.notice ?? "";

  const movimientos = await prisma.bankTransaction.findMany({
    where: { status: estado },
    orderBy: { postedAt: "desc" },
    take: 200
  });

  // Las candidatas se traen una vez por moneda: sugerir no puede hacer una consulta por fila.
  const monedas = [...new Set(movimientos.filter((m) => m.amountCents > 0).map((m) => m.currency))];
  const monedasDeCobro = monedas.some(moneda => moneda === "ARS" || moneda === "USD")
    ? [...new Set([...monedas, "ARS", "USD"])] : monedas;
  const candidatos = new Map<string, CandidatoDeCobro[]>(await Promise.all(
    monedasDeCobro.map(async moneda => [moneda, await candidatosDeCobro(moneda)] as const)
  ));

  const pendientes = await prisma.bankTransaction.groupBy({
    by: ["currency"],
    orderBy: { currency: "asc" },
    where: { status: "NEW" },
    _count: { _all: true },
    _sum: { amountCents: true }
  });
  const egresos = await egresosDeLaBandeja(movimientos);
  const ultimaImportacion = await prisma.bankStatementImport.findFirst({ orderBy: { importedAt: "desc" } });

  return (
    <AdminShell
      role="ADMIN"
      title="Conciliación bancaria"
      eyebrow="Contabilidad · Banco"
      notice={notice || undefined}
      action={
        <Link className="ghost-button" href="/admin/contabilidad">
          Volver a Contabilidad
        </Link>
      }
    >
      <section className="banco-panel">
        <FormularioDeExtracto action={importarExtractoAction} />
        <div className="banco-estado">
          <p>
            <strong>{pendientes.reduce((count, p) => count + p._count._all, 0)}</strong> movimientos sin conciliar
            {pendientes.map(p => <span key={p.currency}> · Neto {p.currency} {dinero(p._sum.amountCents ?? 0, p.currency)}</span>)}
          </p>
          {ultimaImportacion ? (
            <p className="muted">
              Último extracto: {ultimaImportacion.fileName} ({ultimaImportacion.format}) ·{" "}
              {FECHA.format(ultimaImportacion.importedAt)}
              {ultimaImportacion.importedBy ? ` · ${ultimaImportacion.importedBy}` : ""}
            </p>
          ) : (
            <p className="muted">Todavía no se subió ningún extracto.</p>
          )}
        </div>
      </section>

      <nav className="banco-filtros">
        {ESTADOS.map((e) => (
          <Link key={e.id} className={e.id === estado ? "chip activo" : "chip"} href={`${BASE}?estado=${e.id}`}>
            {e.label}
          </Link>
        ))}
      </nav>

      {movimientos.length === 0 ? (
        <p className="cont-vacio">
          {estado === "NEW" ? "No hay movimientos esperando conciliación." : "No hay movimientos en esta lista."}
        </p>
      ) : (
        <div className="banco-tabla-scroll">
          <table className="banco-tabla">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Detalle</th>
                <th className="banco-monto">Importe</th>
                <th>Conciliación</th>
              </tr>
            </thead>
            <tbody>
              {movimientos.map((movimiento) => {
                const vinculado = movimiento.matchedKind === EGRESO_VINCULADO;
                const egreso = vinculado && movimiento.matchedId ? egresos.vinculados.get(movimiento.matchedId) : undefined;
                const ingreso = movimiento.amountCents > 0;
                const compatibles = (candidatos.get(movimiento.currency) ?? []).filter(c => c.kind === "SPECIAL_TRIP"
                  ? c.saldoCents === null || c.saldoCents >= movimiento.amountCents
                  : c.saldoCents === movimiento.amountCents);
                const sugerencia = ingreso ? sugerirCobro(movimiento, compatibles) : null;
                const todos = compatibles.sort((a, b) => {
                  if (sugerencia) {
                    if (a.id === sugerencia.candidato.id) return -1;
                    if (b.id === sugerencia.candidato.id) return 1;
                  }
                  return 0;
                });
                const monedaAlternativa = movimiento.currency === "ARS" ? "USD" : movimiento.currency === "USD" ? "ARS" : "";
                const alternativos = candidatos.get(monedaAlternativa) ?? [];
                const reservasOpciones = todos.filter((c) => c.kind !== "SPECIAL_TRIP");
                const viajesOpciones = todos.filter((c) => c.kind === "SPECIAL_TRIP");

                return (
                  <tr key={movimiento.id} data-estado={movimiento.status}>
                    <td data-label="Fecha">{FECHA.format(movimiento.postedAt)}</td>
                    <td data-label="Detalle">
                      <strong>{movimiento.description}</strong>
                      <span className="banco-meta">
                        {movimiento.accountLabel ? `${movimiento.accountLabel} · ` : ""}
                        {movimiento.currency}
                        {movimiento.reference ? (
                          <>
                            {" · "}
                            <span className="banco-referencia">{movimiento.reference}</span>
                          </>
                        ) : null}
                      </span>
                    </td>
                    <td data-label="Importe" className="banco-monto">
                      <span className={ingreso ? "banco-entra" : "banco-sale"}>
                        {ingreso ? "+" : "−"} {dinero(Math.abs(movimiento.amountCents), movimiento.currency)}
                      </span>
                    </td>
                    <td data-label="Conciliación" className="banco-acciones">
                      {movimiento.status === "NEW" && ingreso ? (
                        <form action={conciliarCobroAction} className="banco-form">
                          <input type="hidden" name="transactionId" value={movimiento.id} />
                          <select name="code" defaultValue={sugerencia?.candidato.id ?? ""} required>
                            <option value="" disabled>
                              Elegí una reserva o un viaje
                            </option>
                            <optgroup label="Reservas">
                              {reservasOpciones.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.shortCode} · {c.nombre} · {c.saldoCents === null ? "sin precio" : dinero(c.saldoCents, c.currency)}
                                </option>
                              ))}
                            </optgroup>
                            {viajesOpciones.length > 0 ? (
                              <optgroup label="Viajes especiales">
                                {viajesOpciones.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.nombre} · {c.saldoCents === null ? "sin precio acordado" : dinero(c.saldoCents, c.currency)}
                                  </option>
                                ))}
                              </optgroup>
                            ) : null}
                            {alternativos.length > 0 && <optgroup label={`Precio acordado en ${monedaAlternativa}`}>
                              {alternativos.map(c => <option key={c.id} value={c.id}>
                                {c.shortCode} · {c.nombre} · {c.saldoCents === null ? "sin precio acordado" : dinero(c.saldoCents, c.currency)}
                              </option>)}
                            </optgroup>}
                          </select>
                          {alternativos.length > 0 && <label>Equivalente aplicado ({monedaAlternativa})
                            <input name="appliedAmount" inputMode="decimal" />
                            <small>Completalo si elegís un servicio con precio en otra moneda.</small>
                          </label>}
                          <button className="button" type="submit" disabled={!todos.length && !alternativos.length}>
                            Conciliar cobro
                          </button>
                          {sugerencia ? (
                            <p className="banco-sugerencia">
                              {sugerencia.motivo} ({sugerencia.puntaje})
                            </p>
                          ) : (
                            <p className="muted">{todos.length || alternativos.length ? "Elegí la reserva o el viaje que corresponde al depósito." : "Sin coincidencias por importe y moneda. Revisá el depósito y los saldos pendientes."}</p>
                          )}
                        </form>
                      ) : null}

                      {movimiento.status === "NEW" && !ingreso ? (
                        <EgresoDelDebito id={movimiento.id} opciones={egresos.opciones.get(movimiento.id) ?? []} />
                      ) : null}

                      {movimiento.status === "MATCHED" ? (
                        <form action={reabrirAction} className="banco-form">
                          <input type="hidden" name="transactionId" value={movimiento.id} />
                          <p className="muted">
                            Conciliado {movimiento.matchedAt ? FECHA.format(movimiento.matchedAt) : ""}
                            {movimiento.matchedBy ? ` por ${movimiento.matchedBy}` : ""} ·{" "}
                            {movimiento.matchedKind === "PAYMENT"
                              ? "cobro de reserva"
                              : movimiento.matchedKind === "SPECIAL_TRIP"
                                ? "cobro de viaje especial"
                                : vinculado ? "egreso vinculado" : "egreso"}
                          </p>
                          {egreso && <p>{etiquetaEgreso(egreso)}</p>}
                          {vinculado && (!egreso || egreso.voidedAt || egreso.amountCents !== -movimiento.amountCents || egreso.currency !== movimiento.currency) &&
                            <p>El egreso cambió desde la conciliación. Revisá el vínculo.</p>}
                          <button className="ghost-button" type="submit">
                            {vinculado ? "Desvincular egreso" : "Reabrir"}
                          </button>
                        </form>
                      ) : null}

                      {movimiento.status === "IGNORED" ? (
                        <form action={ignorarAction} className="banco-form">
                          <input type="hidden" name="transactionId" value={movimiento.id} />
                          <button className="ghost-button" type="submit">
                            Volver a pendientes
                          </button>
                        </form>
                      ) : null}

                      {movimiento.status === "NEW" ? (
                        <form action={ignorarAction} className="banco-form banco-form-secundario">
                          <input type="hidden" name="transactionId" value={movimiento.id} />
                          <button className="ghost-button" type="submit">
                            Ignorar
                          </button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}
