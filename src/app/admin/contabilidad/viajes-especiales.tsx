import Link from "next/link";
import { Cifras } from "@/components/modulo/modulo";
import {
  ORDENES, agruparPorCliente, claveDeCliente, filtrarClientes, leerOrden, ordenarClientes, plataDelViaje, plataPorMes, plataPorMoneda
} from "@/lib/clients/clientes-corporativos";
import { anioActual, fichasDeClientes, viajesDelAnio, type ViajeDeCliente } from "@/app/admin/clientes/corporativos/datos";
import { FECHA, MESES, enPesos, otrasMonedas, plata } from "@/app/admin/clientes/corporativos/formato";
import "@/app/admin/clientes/corporativos/corporativos.css";

/**
 * Viajes especiales en Contabilidad (5-dic). Antes vivía dentro de Clientes y la secretaría, que entra
 * a cargar reservas, veía los números de cada empresa. Es dato contable: se movió acá, donde sólo
 * entran administración y super administración.
 *
 * Muestra lo que generó el año, mes por mes y el ranking de clientes con buscador y orden.
 */
const BASE = "/admin/contabilidad";
const enlace = (cambios: Record<string, string | undefined>) => {
  const qs = new URLSearchParams({ seccion: "viajes" });
  for (const [clave, valor] of Object.entries(cambios)) if (valor !== undefined) qs.set(clave, valor);
  return `${BASE}?${qs.toString()}`;
};

export async function ViajesEspecialesEnContabilidad({
  anio: anioPedido, q, orden: ordenPedido, cliente: clientePedido
}: { anio?: string; q?: string; orden?: string; cliente?: string }) {
  const anio = (() => {
    const n = Number(anioPedido);
    return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : anioActual();
  })();
  const busqueda = (q ?? "").trim().slice(0, 60);
  const orden = leerOrden(ordenPedido);

  const [viajes, fichas] = await Promise.all([viajesDelAnio(anio), fichasDeClientes()]);
  const todos = agruparPorCliente(viajes, fichas);
  const clientes = ordenarClientes(filtrarClientes(todos, busqueda), orden);
  const ordenActual = ORDENES.find((o) => o.id === orden) ?? ORDENES[0];

  // La ficha del cliente abierto: su data fiscal y sus viajes, sin salir de Contabilidad (5-dic).
  const claveAbierta = claveDeCliente(clientePedido ?? "");
  const abierto = claveAbierta ? todos.find((c) => c.clave === claveAbierta) ?? null : null;
  // El agrupado guarda los viajes como dato contable; acá se usan los del listado, que traen destino,
  // pasajeros y estado de pago.
  const viajesDelAbierto = abierto ? [...(abierto.viajes as ViajeDeCliente[])].sort((a, b) => +b.serviceDate - +a.serviceDate) : [];

  const total = plataPorMoneda(viajes);
  const pesos = enPesos(total);
  const otras = otrasMonedas(total).filter((o) => o.facturado || o.cobrado);
  const extra = otras.map((p) => plata(p.facturado, p.moneda)).join(" · ");
  const mayor = Math.max(1, ...todos.map((c) => enPesos(c.plata)?.facturado ?? 0));
  const meses = plataPorMes(viajes, anio, "ARS");
  const mayorMes = Math.max(1, ...meses.map((m) => Math.max(m.facturado, m.cobrado)));

  return (
    <>
      <nav className="cc-anios" aria-label="Año de los viajes">
        <Link className="ghost-button" href={enlace({ anio: String(anio - 1), q: busqueda || undefined })}>‹ {anio - 1}</Link>
        <strong>{anio}</strong>
        <Link className="ghost-button" href={enlace({ anio: String(anio + 1), q: busqueda || undefined })}>{anio + 1} ›</Link>
        {anio !== anioActual() ? <Link className="table-link" href={enlace({ q: busqueda || undefined })}>Este año</Link> : null}
      </nav>

      <div className="cc-cifras"><Cifras etiqueta={`Viajes especiales ${anio}`} cifras={[
        { rotulo: "Facturado", valor: plata(pesos?.facturado ?? 0), detalle: extra ? `+ ${extra}` : `${pesos?.viajes ?? 0} viajes con importe` },
        { rotulo: "Cobrado", valor: plata(pesos?.cobrado ?? 0) },
        { rotulo: "Falta cobrar", valor: plata(pesos?.saldo ?? 0), alerta: (pesos?.saldo ?? 0) > 0 },
        { rotulo: "Clientes con viajes", valor: todos.length, detalle: todos.filter((c) => !c.enLista).length ? `${todos.filter((c) => !c.enLista).length} sin ficha` : "todos con ficha" },
        { rotulo: "Importe por confirmar", valor: total.reduce((t, p) => t + p.porConfirmar, 0), detalle: "viajes sin importe acordado" }
      ]} /></div>

      <section className="plain-card admin-section cc-seccion" aria-labelledby="cont-cc-meses">
        <header>
          <h2 id="cont-cc-meses">{anio}, mes por mes</h2>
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

      {abierto ? (
        <section className="plain-card admin-section cc-seccion" aria-labelledby="cont-cc-cliente">
          <header>
            <h2 id="cont-cc-cliente">{abierto.nombre}</h2>
            <p className="muted">
              {abierto.ficha
                ? [abierto.ficha.legalName, abierto.ficha.cuit ? `CUIT ${abierto.ficha.cuit}` : null, abierto.ficha.taxCondition]
                    .filter(Boolean).join(" · ") || "Ficha sin datos fiscales cargados"
                : "Sin ficha fiscal: el cliente existe sólo en los viajes especiales."}
            </p>
            <div className="form-actions">
              <Link className="table-link" href={enlace({ anio: String(anio) })}>‹ Volver al ranking</Link>
              <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(abierto.nombre)}&anio=${anio}`} prefetch={false}>
                Abrir en Clientes
              </Link>
              <Link className="table-link" href={`/admin/reservas/nueva?agencia=${encodeURIComponent(abierto.nombre)}`} prefetch={false}>
                Cargar reserva
              </Link>
            </div>
            {abierto.ficha ? (
              <dl className="cc-ficha-datos">
                {abierto.ficha.fiscalAddress ? <><dt>Domicilio fiscal</dt><dd>{abierto.ficha.fiscalAddress}</dd></> : null}
                {abierto.ficha.contactName ? <><dt>Contacto</dt><dd>{abierto.ficha.contactName}</dd></> : null}
                {abierto.ficha.phone ? <><dt>Teléfono</dt><dd>{abierto.ficha.phone}</dd></> : null}
                {abierto.ficha.email ? <><dt>Email</dt><dd>{abierto.ficha.email}</dd></> : null}
                {abierto.ficha.notes ? <><dt>Notas</dt><dd>{abierto.ficha.notes}</dd></> : null}
              </dl>
            ) : null}
          </header>
          <div className="cc-tabla-scroll">
            <table className="data-table cc-tabla" aria-label={`Viajes de ${abierto.nombre}`}>
              <thead><tr><th>Fecha</th><th>Destino</th><th>Pasajeros</th><th>Estado</th><th>Acordado</th><th>Cobrado</th><th>Falta</th><th>Factura</th></tr></thead>
              <tbody>
                {viajesDelAbierto.map((v) => {
                  const p = plataDelViaje(v);
                  return (
                    <tr key={v.id}>
                      <td data-l="Fecha">{FECHA.format(v.serviceDate)}</td>
                      <td data-l="Destino">{v.destino ?? "—"}</td>
                      <td data-l="Pasajeros" className="cc-num">{v.pasajeros ?? "—"}</td>
                      <td data-l="Estado">{v.status === "CANCELLED" ? "Cancelado" : v.paymentStatus ?? "—"}</td>
                      <td data-l="Acordado" className="cc-num">{p.facturado == null ? <span className="muted">por confirmar</span> : plata(p.facturado, v.currency)}</td>
                      <td data-l="Cobrado" className="cc-num">{plata(p.cobrado, v.currency)}</td>
                      <td data-l="Falta" className="cc-num" data-debe={(p.saldo ?? 0) > 0 || undefined}>{p.saldo == null ? "—" : plata(p.saldo, v.currency)}</td>
                      <td data-l="Factura">{v.invoice || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="plain-card admin-section cc-seccion" aria-labelledby="cont-cc-ranking">
        <header>
          <h2 id="cont-cc-ranking">
            {busqueda ? `${clientes.length} de ${todos.length} clientes con «${busqueda}»` : `Clientes · ${todos.length}`}
          </h2>
          <p className="muted">Ordenado por {ordenActual.ayuda}. Los cancelados y los incluidos en otro servicio se listan en el viaje pero no suman.</p>
          <form className="cc-buscador" action={BASE} method="get" role="search">
            <input type="hidden" name="seccion" value="viajes" />
            <input className="input" type="search" name="q" defaultValue={busqueda} placeholder="Buscar cliente por nombre" aria-label="Buscar cliente por nombre" maxLength={60} />
            <input type="hidden" name="anio" value={anio} />
            {orden !== "plata" ? <input type="hidden" name="orden" value={orden} /> : null}
            <button className="button" type="submit">Buscar</button>
            {busqueda ? <Link className="table-link" href={enlace({ anio: String(anio) })}>Ver todos</Link> : null}
          </form>
          <nav className="cc-ordenes" aria-label="Ordenar por">
            {ORDENES.map((o) => (
              <Link key={o.id} href={enlace({ anio: String(anio), q: busqueda || undefined, orden: o.id === "plata" ? undefined : o.id })}
                className="ghost-button" aria-current={o.id === orden ? "true" : undefined} data-activo={o.id === orden || undefined}>
                {o.rotulo}
              </Link>
            ))}
          </nav>
        </header>
        {clientes.length ? (
          <div className="cc-tabla-scroll">
            <table className="data-table cc-tabla">
              <thead><tr><th>Cliente</th><th>Datos fiscales</th><th>Viajes</th><th>Facturado</th><th>Cobrado</th><th>Falta cobrar</th><th>Último viaje</th></tr></thead>
              <tbody>
                {clientes.map((c) => {
                  const p = enPesos(c.plata);
                  const resto = otrasMonedas(c.plata).filter((o) => o.facturado || o.cobrado);
                  const sinImporte = !p?.facturado && !p?.cobrado && !resto.length;
                  return (
                    <tr key={c.clave} data-sin-ficha={c.enLista ? undefined : true}>
                      <td data-l="Cliente">
                        <Link href={enlace({ anio: String(anio), q: busqueda || undefined, orden: orden === "plata" ? undefined : orden, cliente: c.nombre })}>
                          <strong>{c.nombre}</strong>
                        </Link>
                      </td>
                      <td data-l="Datos fiscales">
                        {c.ficha ? (
                          <>
                            {c.ficha.cuit ? <span className="cc-cuit">{c.ficha.cuit}</span> : <span className="muted">sin CUIT</span>}
                            {c.ficha.taxCondition ? <small>{c.ficha.taxCondition}</small> : null}
                            {c.ficha.legalName ? <small className="muted">{c.ficha.legalName}</small> : null}
                          </>
                        ) : <span className="cc-sin-ficha">sin ficha</span>}
                      </td>
                      <td data-l="Viajes" className="cc-num">{c.viajes.length}</td>
                      <td data-l="Facturado" className="cc-facturado"><div className="cc-barra-celda">
                        <span className="cc-barra" aria-hidden="true"><span style={{ width: `${((p?.facturado ?? 0) / mayor) * 100}%` }} /></span>
                        <span className="cc-num">{sinImporte ? <span className="muted">sin importe</span> : plata(p?.facturado ?? 0)}{resto.map((o) => <small key={o.moneda} className="muted"> + {plata(o.facturado, o.moneda)}</small>)}</span>
                      </div></td>
                      <td data-l="Cobrado" className="cc-num">{sinImporte ? "—" : plata(p?.cobrado ?? 0)}</td>
                      <td data-l="Falta cobrar" className="cc-num" data-debe={(p?.saldo ?? 0) > 0 || undefined}>{sinImporte ? "—" : plata(p?.saldo ?? 0)}</td>
                      <td data-l="Último viaje" className="cc-num">{c.ultimoViaje ? FECHA.format(c.ultimoViaje) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">Ningún cliente coincide con «{busqueda}».</p>}
      </section>
    </>
  );
}
