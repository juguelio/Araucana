import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { Cifras } from "@/components/modulo/modulo";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { claveDeCliente, plataDelViaje, plataPorMes, plataPorMoneda } from "@/lib/clients/clientes-corporativos";
import { prisma } from "@/lib/db/prisma";
import { CrmNavigation } from "../../../crm-navigation";
import { anioActual, fichasDeClientes, leerAnio, viajesDelCliente } from "../datos";
import { ESTADOS, FECHA, MESES, enPesos, hrefFicha, otrasMonedas, plata } from "../formato";
import "../corporativos.css";

type Props = { searchParams?: Promise<Record<string, string | undefined>> };

/**
 * La ficha de un cliente corporativo (4-dic): sus datos fiscales, lo que generó en el año mes por mes,
 * cada viaje con su plata y su factura, lo que debe de todos los años y, si es una agencia, lo que
 * derivó en reservas y excursiones.
 */
export default async function FichaDeClienteCorporativoPage({ searchParams }: Props) {
  const session = await getCurrentAdminOrRedirect();
  const params = (await searchParams) ?? {};
  const anio = leerAnio(params.anio);
  const pedido = (params.cliente ?? "").slice(0, 200);
  const clave = claveDeCliente(pedido);

  const fichas = await fichasDeClientes();
  const ficha = fichas.find((f) => claveDeCliente(f.name) === clave) ?? null;
  const viajes = clave ? await viajesDelCliente((escrito) => claveDeCliente(escrito) === clave) : [];
  const nombre = ficha?.name ?? viajes[0]?.client.trim() ?? pedido;

  const [reservas, excursiones] = ficha
    ? await Promise.all([
      prisma.reservation.groupBy({ by: ["currency"], where: { referredBy: ficha.name, status: "CONFIRMED" }, _count: { _all: true }, _sum: { totalCents: true } }),
      prisma.excursionBooking.groupBy({ by: ["currency"], where: { referredBy: ficha.name, status: "CONFIRMED" }, _count: { _all: true }, _sum: { totalCents: true } })
    ])
    : [null, null];

  const delAnio = viajes.filter((v) => v.serviceDate.getUTCFullYear() === anio);
  const plataAnio = plataPorMoneda(delAnio);
  const pesos = enPesos(plataAnio);
  const historico = plataPorMoneda(viajes);
  const deudaTotal = enPesos(historico)?.saldo ?? 0;
  const meses = plataPorMes(delAnio, anio, "ARS");
  const mayorMes = Math.max(1, ...meses.map((m) => Math.max(m.facturado, m.cobrado)));
  const extra = otrasMonedas(plataAnio).map((p) => plata(p.facturado, p.moneda)).join(" · ");
  const fiscal = ficha ? [ficha.legalName, ficha.cuit ? `CUIT ${ficha.cuit}` : null, ficha.taxCondition, ficha.contactName, ficha.phone, ficha.email].filter(Boolean).join(" · ") : null;

  return (
    <AdminShell role={session.role} title={nombre || "Cliente"} eyebrow="CRM · Cliente corporativo"
      action={<Link className="ghost-button" href={`/admin/clientes/corporativos?anio=${anio}`}>Volver al ranking</Link>}>
      <CrmNavigation current="corporativos" role={session.role} />

      <section className="plain-card cc-datos" aria-label="Datos del cliente">
        {ficha ? (
          <>
            <p>{fiscal || <span className="muted">Sin datos fiscales cargados.</span>}</p>
            <Link className="ghost-button" href={`/admin/clientes?cliente=${encodeURIComponent(ficha.name)}`}>Editar datos</Link>
          </>
        ) : (
          <>
            <p><strong>No está en la lista de Clientes.</strong> <span className="muted">Creá la ficha para guardar sus datos fiscales y facturar sin buscarlos.</span></p>
            <Link className="button" href={`/admin/clientes?${new URLSearchParams({ nuevo: "1", nombre })}`}>Crear ficha</Link>
          </>
        )}
      </section>

      {!viajes.length ? (
        <section className="plain-card cc-vacio"><h2>Sin viajes especiales</h2><p className="muted">No hay viajes especiales cargados con este cliente.</p></section>
      ) : (
        <>
          <nav className="cc-anios" aria-label="Año">
            <Link className="ghost-button" href={hrefFicha(nombre, anio - 1)}>‹ {anio - 1}</Link>
            <strong>{anio}</strong>
            <Link className="ghost-button" href={hrefFicha(nombre, anio + 1)}>{anio + 1} ›</Link>
            {anio !== anioActual() ? <Link className="table-link" href={hrefFicha(nombre)}>Este año</Link> : null}
          </nav>

          <div className="cc-cifras"><Cifras etiqueta={`${nombre} en ${anio}`} cifras={[
            { rotulo: "Facturado", valor: plata(pesos?.facturado ?? 0), detalle: extra ? `+ ${extra}` : `${pesos?.viajes ?? 0} viajes en ${anio}` },
            { rotulo: "Cobrado", valor: plata(pesos?.cobrado ?? 0) },
            { rotulo: "Falta cobrar del año", valor: plata(pesos?.saldo ?? 0), alerta: (pesos?.saldo ?? 0) > 0 },
            { rotulo: "Debe en total", valor: plata(deudaTotal), detalle: "todos los años", alerta: deudaTotal > 0 },
            { rotulo: "Desde el primer viaje", valor: plata(enPesos(historico)?.facturado ?? 0), detalle: `${viajes.length} viajes desde ${FECHA.format(viajes[viajes.length - 1].serviceDate)}` }
          ]} /></div>

          <section className="plain-card admin-section cc-seccion" aria-labelledby="cc-meses">
            <header>
              <h2 id="cc-meses">{anio}, mes por mes</h2>
              <p className="muted">En pesos, por fecha del viaje. La barra llena es lo acordado; la clara, lo cobrado de esos viajes.</p>
            </header>
            <ol className="cc-meses">
              {meses.map((m) => (
                <li key={m.mes} data-vacio={!m.viajes || undefined}>
                  <span className="cc-mes">{MESES[m.mes - 1]}</span>
                  <span className="cc-mes-barras" aria-hidden="true">
                    <span className="cc-mes-facturado" style={{ height: `${(m.facturado / mayorMes) * 100}%` }} />
                    <span className="cc-mes-cobrado" style={{ height: `${(m.cobrado / mayorMes) * 100}%` }} />
                  </span>
                  <span className="cc-mes-valor">{m.viajes ? plata(m.facturado) : "—"}</span>
                  <span className="sr-only">{m.viajes} viajes, cobrado {plata(m.cobrado)}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="plain-card admin-section cc-seccion" aria-labelledby="cc-viajes">
            <header>
              <h2 id="cc-viajes">Viajes de {anio} · {delAnio.length}</h2>
              <p className="muted">Del más nuevo al más viejo. Tocá uno para ver el detalle, cargar un pago o la factura.</p>
            </header>
            {delAnio.length ? (
              <div className="cc-tabla-scroll">
                <table className="data-table cc-tabla cc-viajes">
                  <thead><tr><th>Fecha</th><th>Destino</th><th>Pas.</th><th>Estado</th><th>Acordado</th><th>Cobrado</th><th>Falta</th><th>Factura</th></tr></thead>
                  <tbody>
                    {delAnio.map((v) => {
                      const p = plataDelViaje(v);
                      return (
                        <tr key={v.id} data-no-suma={p.noSuma || undefined}>
                          <td data-l="Fecha" className="cc-num"><Link href={`/admin/viajes-especiales/${v.id}`}>{FECHA.format(v.serviceDate)}</Link></td>
                          <td data-l="Destino">{v.destino}</td>
                          <td data-l="Pasajeros" className="cc-num">{v.pasajeros ?? "—"}</td>
                          <td data-l="Estado">{ESTADOS[v.status] ?? v.status}{v.billingMode === "ACCOUNT" ? <small className="muted"> · cuenta corriente</small> : null}</td>
                          <td data-l="Acordado" className="cc-num">{p.noSuma ? "—" : p.facturado == null ? <span className="muted">por confirmar</span> : plata(p.facturado, v.currency)}</td>
                          <td data-l="Cobrado" className="cc-num">{p.noSuma ? "—" : plata(p.cobrado, v.currency)}</td>
                          <td data-l="Falta" className="cc-num" data-debe={(p.saldo ?? 0) > 0 || undefined}>{p.noSuma || p.saldo == null ? "—" : plata(p.saldo, v.currency)}</td>
                          <td data-l="Factura">{v.invoice ?? <span className="muted">sin factura</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p className="muted">Sin viajes en {anio}.</p>}
          </section>

          {ficha && (reservas?.length || excursiones?.length) ? (
            <section className="plain-card admin-section cc-seccion" aria-labelledby="cc-derivo">
              <header>
                <h2 id="cc-derivo">Lo que derivó</h2>
                <p className="muted">Reservas y excursiones confirmadas que entraron «derivadas por» este cliente, de todos los años.</p>
              </header>
              <ul className="cc-derivo">
                {[["reservas de traslado", reservas], ["excursiones", excursiones]].map(([rotulo, grupos]) => {
                  const lista = (grupos ?? []) as Array<{ currency: string; _count: { _all: number }; _sum: { totalCents: number | null } }>;
                  if (!lista.length) return null;
                  const cantidad = lista.reduce((t, g) => t + g._count._all, 0);
                  return <li key={String(rotulo)}><strong>{cantidad}</strong> {String(rotulo)} · {lista.map((g) => plata(g._sum.totalCents ?? 0, g.currency)).join(" + ")}</li>;
                })}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </AdminShell>
  );
}
