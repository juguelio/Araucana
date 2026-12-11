import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { CobrosDelViaje } from "../viajes-especiales/cobros-del-viaje";
import { claveDeCobro, comprobantesDe, type ComprobanteGuardado } from "@/lib/accounting/attachments";

import { PlataDeViajes } from "../clientes/corporativos/plata-de-viajes";
import Link from "next/link";
import { importarDatosFiscalesAction } from "./actions";
import { Cifras } from "@/components/modulo/modulo";
import { cobrosRecibidos } from "@/lib/special-trips/data";
import {
  ORDENES, agruparPorCliente, claveDeCliente, filtrarClientes, leerOrden, ordenarClientes, pagosDelViaje, plataDelViaje, plataPorMes, plataPorMoneda
} from "@/lib/clients/clientes-corporativos";
import { leerAnio, fichasDeClientes, viajesDelPeriodo } from "@/app/admin/clientes/corporativos/datos";
import { ESTADOS, FECHA, MESES, enPesos, otrasMonedas, plata } from "@/app/admin/clientes/corporativos/formato";
import "@/app/admin/clientes/corporativos/corporativos.css";

/**
 * Viajes especiales en Contabilidad (5-dic). Antes vivía dentro de Clientes y la secretaría, que entra
 * a cargar reservas, veía los números de cada empresa. Es dato contable: se movió acá, donde sólo
 * entran administración y super administración.
 *
 * Muestra lo que generó el año, mes por mes y el ranking de clientes con buscador y orden.
 */
const BASE = "/admin/contabilidad";
const urlDeCuenta = (cambios: Record<string, string | undefined>) => {
  const qs = new URLSearchParams({ seccion: "viajes" });
  for (const [clave, valor] of Object.entries(cambios)) if (valor !== undefined) qs.set(clave, valor);
  return `${BASE}?${qs.toString()}`;
};

export async function ViajesEspecialesEnContabilidad({
  mes, anio: anioPedido, q, orden: ordenPedido, cliente: clientePedido, soloLectura = false
}: { mes: string; anio?: string; q?: string; orden?: string; cliente?: string; soloLectura?: boolean }) {
  const anual = Boolean(anioPedido);
  const anio = anual ? leerAnio(anioPedido) : Number(mes.slice(0, 4));
  const numeroMes = anual ? undefined : Number(mes.slice(5));
  const periodo = anual ? String(anio) : `${MESES[Number(mes.slice(5)) - 1]} ${anio}`;
  const busqueda = (q ?? "").trim().slice(0, 60);
  const orden = leerOrden(ordenPedido);

  const enlace = (cambios: Record<string, string | undefined> = {}) => urlDeCuenta({
    month: mes, anio: anual ? String(anio) : undefined, q: busqueda || undefined,
    orden: orden === "plata" ? undefined : orden, cliente: clientePedido || undefined, ...cambios
  });

  const [viajes, fichas] = await Promise.all([viajesDelPeriodo(anio, numeroMes), fichasDeClientes()]);
  const todos = agruparPorCliente(viajes, fichas);
  const clientes = ordenarClientes(filtrarClientes(todos, busqueda), orden);
  const ordenActual = ORDENES.find((o) => o.id === orden) ?? ORDENES[0];
  const sinCuit = todos.filter((c) => !c.ficha?.cuit).length;

  // La ficha del cliente abierto: su data fiscal y sus viajes, sin salir de Contabilidad (5-dic).
  const claveAbierta = claveDeCliente(clientePedido ?? "");
  const fichaAbierta = fichas.find((f) => claveDeCliente(f.name) === claveAbierta);
  const abierto = claveAbierta ? { nombre: fichaAbierta?.name ?? clientePedido!.trim(), ficha: fichaAbierta } : null;
  const viajesDelAbierto = abierto ? viajes.filter((v) => claveDeCliente(v.client) === claveAbierta) : [];
  // Comprobantes de los cobros de esta cuenta (la foto de la transferencia de la agencia).
  const clavesDeCobro = viajesDelAbierto.flatMap((v) =>
    pagosDelViaje(v.payments).filter((pago) => pago.id).map((pago) => claveDeCobro(v.id, pago.id!))
  );
  const comprobantes = Object.fromEntries((await comprobantesDe("TRIP_PAYMENT", clavesDeCobro)).entries()) as Record<string, ComprobanteGuardado[]>;

  const total = plataPorMoneda(abierto ? viajesDelAbierto : viajes);
  if (!total.length) total.push({ moneda: "ARS", viajes: 0, facturado: 0, cobrado: 0, saldo: 0, porConfirmar: 0 });
  const mayor = Math.max(1, ...todos.map((c) => enPesos(c.plata)?.facturado ?? 0));
  const meses = plataPorMes(abierto ? viajesDelAbierto : viajes, anio, "ARS");
  const mayorMes = Math.max(1, ...meses.map((m) => Math.max(m.facturado, m.aplicado)));

  return (
    <>
      <header className="cc-seccion">
        <h2>{abierto ? `Cuenta de ${abierto.nombre}` : "Cuentas de clientes"} · {periodo}</h2>
        <nav className="form-actions" aria-label="Período de los viajes">
          <Link className="ghost-button" aria-current={!anual ? "page" : undefined} href={enlace({ anio: undefined })}>Mes seleccionado</Link>
          <Link className="ghost-button" aria-current={anual ? "page" : undefined} href={enlace({ anio: String(anio) })}>Año completo {anio}</Link>
          {anual && anio > 2000 && <Link className="table-link" href={enlace({ anio: String(anio - 1) })}>‹ {anio - 1}</Link>}
          {anual && anio < 2100 && <Link className="table-link" href={enlace({ anio: String(anio + 1) })}>{anio + 1} ›</Link>}
        </nav>
        <p className="muted">Viajes por fecha de salida. Los cobros incluyen las señas y pagos registrados para esos viajes.</p>
      </header>
      {total.map((t) => {
        const cobrado = { rotulo: "Cobrado", valor: plata(t.cobrado, t.moneda) };
        const cifras = !t.viajes && t.cobrado ? [cobrado] : [
          { rotulo: `Acordado · ${t.moneda}`, valor: plata(t.facturado, t.moneda) }, cobrado,
          { rotulo: t.saldo < 0 ? "Saldo a favor" : "Saldo pendiente", valor: plata(Math.abs(t.saldo), t.moneda), alerta: t.saldo > 0 },
          { rotulo: "Importes por confirmar", valor: t.porConfirmar }
        ];
        return <div className="cc-cifras" key={t.moneda}><Cifras etiqueta={`Cuenta en ${t.moneda}`} cifras={cifras} /></div>;
      })}

      {anual && <section className="plain-card admin-section cc-seccion" aria-labelledby="cont-cc-meses">
        <header>
          <h2 id="cont-cc-meses">{anio}, mes por mes</h2>
          <p className="muted">Importes en pesos por fecha del viaje. La barra llena muestra lo acordado y la clara, lo aplicado al saldo.</p>
        </header>
        <ol className="cc-meses">
          {meses.map((m) => (
            <li key={m.mes} data-vacio={!m.viajes || undefined}>
              <span className="cc-mes">{MESES[m.mes - 1]}</span>
              <span className="cc-mes-barras" aria-hidden="true">
                <span className="cc-mes-facturado" style={{ height: `${(m.facturado / mayorMes) * 100}%` }} />
                <span className="cc-mes-cobrado" style={{ height: `${(m.aplicado / mayorMes) * 100}%` }} />
              </span>
              <span className="cc-mes-valor">{m.viajes ? plata(m.facturado) : "—"}</span>
              <span className="sr-only">{m.viajes} viajes, aplicado al saldo {plata(m.aplicado)}</span>
            </li>
          ))}
        </ol>
      </section>}

      {abierto ? (
        <section className="plain-card admin-section cc-seccion" aria-labelledby="cont-cc-cliente">
          <header>
            <h2 id="cont-cc-cliente">{abierto.nombre}</h2>
            <p className="muted">
              {abierto.ficha
                ? [abierto.ficha.legalName, abierto.ficha.cuit ? `CUIT ${abierto.ficha.cuit}` : null, abierto.ficha.taxCondition]
                    .filter(Boolean).join(" · ") || "Ficha sin datos fiscales cargados"
                : "Sin ficha fiscal cargada."}
            </p>
            <div className="form-actions">
              <Link className="table-link" href={enlace({ cliente: undefined })}>‹ Volver a cuentas</Link>
              <Link className="table-link" href={`/admin/clientes?${new URLSearchParams({ cliente: abierto.nombre, anio: String(anio), ...(anual ? {} : {month: mes}) })}`} prefetch={false}>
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
          {viajesDelAbierto.length ? <div className="cc-tabla-scroll">
            <table className="data-table cc-tabla" aria-label={`Viajes de ${abierto.nombre}`}>
              <thead><tr><th>Fecha</th><th>Destino</th><th>Pasajeros</th><th>Estado</th><th>Acordado</th><th>Pagos registrados</th><th>Saldo</th><th>Factura</th></tr></thead>
              <tbody>
                {viajesDelAbierto.map((v) => {
                  const pagos = pagosDelViaje(v.payments);
                  const p = plataDelViaje(v, pagos);
                  const recibido = [...cobrosRecibidos(v.currency, pagos)].map(([moneda, importe]) => plata(importe, moneda)).join(" · ");
                  return (
                    <tr key={v.id} id={`viaje-${v.id}`}>
                      <td data-l="Fecha"><Link href={`/admin/viajes-especiales/${v.id}`}>{FECHA.format(v.serviceDate)}</Link></td>
                      <td data-l="Destino">{v.destino ?? "—"}</td>
                      <td data-l="Pasajeros" className="cc-num">{v.pasajeros ?? "—"}</td>
                      <td data-l="Estado">{ESTADOS[v.status] ?? v.status}{v.billingMode === "INCLUDED" && <small>Incluido en otro servicio</small>}</td>
                      <td data-l="Acordado" className="cc-num">
                        {/* Sin esto, «por confirmar» era un callejón: el precio se cambia en el viaje y desde
                            la cuenta no había por dónde entrar. Es un enlace al bloque «Precio y cobros». */}
                        <Link href={`/admin/viajes-especiales/${v.id}/editar#cobros`} title="Acordar el importe y los cobros del viaje">
                          {/* Cero es «no se cargó el precio», no «gratis»: el 26/12 decía $ 0 y se leía como si el
                              viaje no costara nada. Se muestra «por confirmar» hasta que alguien lo cargue. */}
                          {p.facturado == null || p.facturado === 0
                            ? <span className="muted">por confirmar</span>
                            : plata(p.facturado, v.currency)}
                        </Link>
                      </td>
                      <td data-l="Pagos registrados">
                        {pagos.length ? (
                          <details>
                            <summary>{recibido || plata(0, v.currency)} · {pagos.length} {pagos.length === 1 ? "registro" : "registros"}</summary>
                            <CobrosDelViaje viaje={v} cuenta={enlace().split("?")[1]} hoy={argentinaDateKey()} compacto soloLectura={soloLectura} comprobantes={comprobantes} volver={enlace()}
                              hrefIngresos={({ date }) => `/admin/contabilidad?${new URLSearchParams({
                                seccion: "ingresos", vista: "dia", dia: date, month: date.slice(0, 7), qIngresos: v.client
                              })}`} />
                            {p.noSuma && <small>Excluido del saldo.</small>}
                          </details>
                        ) : (
                          <>
                            <CobrosDelViaje viaje={v} cuenta={enlace().split("?")[1]} hoy={argentinaDateKey()} compacto soloLectura={soloLectura} comprobantes={comprobantes} volver={enlace()}
                              hrefIngresos={({ date }) => `/admin/contabilidad?${new URLSearchParams({
                                seccion: "ingresos", vista: "dia", dia: date, month: date.slice(0, 7), qIngresos: v.client
                              })}`} />
                            {p.noSuma && <small>Excluido del saldo.</small>}
                          </>
                        )}
                      </td>
                      <td data-l="Saldo" className="cc-num" data-debe={(p.saldo ?? 0) > 0 || undefined}>{p.noSuma || p.saldo == null ? "—" : p.saldo < 0 ? `${plata(-p.saldo, v.currency)} a favor` : plata(p.saldo, v.currency)}</td>
                      <td data-l="Factura">{v.invoice || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div> : <p className="muted">Sin viajes especiales de este cliente en {periodo}.</p>}
          <details><summary>Histórico y reservas derivadas</summary><PlataDeViajes nombre={abierto.nombre} /></details>
        </section>
      ) : null}

      {!abierto && <section className="plain-card admin-section cc-seccion" aria-labelledby="cont-cc-ranking">
        <header>
          <h2 id="cont-cc-ranking">
            {busqueda ? `${clientes.length} de ${todos.length} clientes con «${busqueda}»` : `Clientes · ${todos.length}`}
          </h2>
          <p className="muted">Ordenado por {ordenActual.ayuda}. Los cancelados y los incluidos en otro servicio se listan en el viaje pero no suman.</p>
          <form className="cc-buscador" action={BASE} method="get" role="search">
            <input type="hidden" name="seccion" value="viajes" />
            <input className="input" type="search" name="q" defaultValue={busqueda} placeholder="Nombre, razón social o CUIT" aria-label="Buscar por nombre, razón social o CUIT" maxLength={60} />
            <input type="hidden" name="month" value={mes} />
            {anual && <input type="hidden" name="anio" value={anio} />}
            {orden !== "plata" ? <input type="hidden" name="orden" value={orden} /> : null}
            <button className="button" type="submit">Buscar</button>
            {busqueda ? <Link className="table-link" href={enlace({ q: undefined })}>Ver todos</Link> : null}
          </form>
          <nav className="cc-ordenes" aria-label="Ordenar por">
            {ORDENES.map((o) => (
              <Link key={o.id} href={enlace({ orden: o.id === "plata" ? undefined : o.id })}
                className="ghost-button" aria-current={o.id === orden ? "true" : undefined} data-activo={o.id === orden || undefined}>
                {o.rotulo}
              </Link>
            ))}
          </nav>
        </header>
        {!soloLectura && sinCuit > 0 ? (
          /* Cargar 33 agencias de a una desde Clientes era media tarde: acá se pega la planilla del
             contador tal cual sale de Excel (7-dic). */
          <details className="cc-fiscal-masivo">
            <summary>
              Cargar datos fiscales desde la planilla
              <span className="cc-fiscal-cuenta">{sinCuit} sin CUIT</span>
            </summary>
            <form action={importarDatosFiscalesAction}>
              <input type="hidden" name="volverA" value={mes} />
              <p className="muted">
                Copiá las filas del Excel y pegalas acá: <strong>Agencia · CUIT · Razón social · Condición IVA</strong>,
                separadas por tabulación o punto y coma. Podés incluir el encabezado, se ignora. El CUIT va con o
                sin guiones (11 dígitos) y la condición es opcional: Responsable Inscripto, Monotributo, Exento,
                Consumidor Final u Otro. Si la agencia ya existe se actualiza; si no existe y la línea trae CUIT,
                se crea la ficha.
              </p>
              <textarea name="datos" rows={6} spellCheck={false}
                placeholder={"DESTINO ANDINO\t30-71234567-8\tDestino Andino S.R.L.\tResponsable Inscripto"} />
              <button className="button" type="submit">Cargar datos fiscales</button>
            </form>
          </details>
        ) : null}
        {clientes.length ? (
          <div className="cc-tabla-scroll">
            <table className="data-table cc-tabla">
              <thead><tr><th>Cliente</th><th>Datos fiscales</th><th>Viajes</th><th>Acordado</th><th>Cobrado</th><th>Falta cobrar</th><th>Último viaje</th></tr></thead>
              <tbody>
                {clientes.map((c) => {
                  const p = enPesos(c.plata);
                  const resto = otrasMonedas(c.plata);
                  const tarifas = resto.filter(o => o.viajes > 0);
                  const sinImporte = c.plata.every((t) => !t.cobrado && t.viajes === t.porConfirmar);
                  return (
                    <tr key={c.clave} data-sin-ficha={c.enLista ? undefined : true}>
                      <td data-l="Cliente">
                        <Link href={enlace({ cliente: c.nombre })}>
                          <strong>{c.nombre}</strong>
                        </Link>
                      </td>
                      <td data-l="Datos fiscales">
                        {/* «sin ficha» era texto muerto: para cargarla había que adivinar que se hace
                            en Clientes. Ahora la celda lleva a la ficha de esa agencia (7-dic). */}
                        {c.ficha ? (
                          <>
                            {c.ficha.cuit ? <span className="cc-cuit">{c.ficha.cuit}</span> : <span className="muted">sin CUIT</span>}
                            {c.ficha.taxCondition ? <small>{c.ficha.taxCondition}</small> : null}
                            {c.ficha.legalName ? <small className="muted">{c.ficha.legalName}</small> : null}
                            <Link className="cc-ficha-editar" prefetch={false}
                              href={`/admin/clientes?cliente=${encodeURIComponent(c.nombre)}&vista=datos`}>
                              editar
                            </Link>
                          </>
                        ) : (
                          /* El mismo destino sirve para los dos casos: la página de Clientes abre la
                             ficha si existe y, si no, el formulario con el nombre ya puesto. */
                          <Link className="cc-sin-ficha" prefetch={false}
                            href={`/admin/clientes?cliente=${encodeURIComponent(c.nombre)}&vista=datos`}>
                            Cargar datos fiscales
                          </Link>
                        )}
                      </td>
                      <td data-l="Viajes" className="cc-num">{c.viajes.length}</td>
                      <td data-l="Acordado" className="cc-facturado"><div className="cc-barra-celda">
                        <span className="cc-barra" aria-hidden="true"><span style={{ width: `${((p?.facturado ?? 0) / mayor) * 100}%` }} /></span>
                        <span className="cc-num">{sinImporte ? <span className="muted">sin importe</span> : p?.viajes ? plata(p.facturado) : "—"}{tarifas.map((o) => <small key={o.moneda} className="muted">{plata(o.facturado, o.moneda)}</small>)}</span>
                      </div></td>
                      <td data-l="Cobrado" className="cc-num">{p && !sinImporte ? plata(p.cobrado) : "—"}{resto.map((o) => <small key={o.moneda}>{plata(o.cobrado, o.moneda)}</small>)}</td>
                      <td data-l="Falta cobrar" className="cc-num" data-debe={(p?.saldo ?? 0) > 0 || undefined}>{p?.viajes && !sinImporte ? plata(p.saldo) : "—"}{tarifas.map((o) => <small key={o.moneda}>{plata(o.saldo, o.moneda)}</small>)}</td>
                      <td data-l="Último viaje" className="cc-num">{c.ultimoViaje ? FECHA.format(c.ultimoViaje) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">{busqueda ? `Ningún cliente coincide con «${busqueda}».` : `Sin viajes especiales en ${periodo}.`}</p>}
      </section>}
    </>
  );
}
