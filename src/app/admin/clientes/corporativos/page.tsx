import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { Cifras } from "@/components/modulo/modulo";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { ORDENES, agruparPorCliente, filtrarClientes, leerOrden, ordenarClientes, plataPorMoneda } from "@/lib/clients/clientes-corporativos";
import { CrmNavigation } from "../../crm-navigation";
import { anioActual, fichasDeClientes, leerAnio, viajesDelAnio } from "./datos";
import { FECHA, enPesos, hrefFicha, otrasMonedas, plata } from "./formato";
import "./corporativos.css";

type Props = { searchParams?: Promise<Record<string, string | undefined>> };

/**
 * Clientes corporativos (4-dic): cuánto generó en el año cada empresa, agencia o institución que
 * contrata viajes especiales, del que más al que menos. Los viajes se unen con la ficha de Clientes por
 * el nombre; los que usan un nombre que no está en la lista se marcan para crearles la ficha.
 *
 * Es la primera pantalla donde se ve esta plata: Contabilidad todavía no toma los viajes especiales.
 */
export default async function ClientesCorporativosPage({ searchParams }: Props) {
  const session = await getCurrentAdminOrRedirect();
  const params = (await searchParams) ?? {};
  const anio = leerAnio(params.anio);
  const [viajes, fichas] = await Promise.all([viajesDelAnio(anio), fichasDeClientes()]);

  const busqueda = (params.q ?? "").trim().slice(0, 60);
  const orden = leerOrden(params.orden);
  const todos = agruparPorCliente(viajes, fichas);
  // Las cifras de arriba y los que no tienen ficha son de todos: buscar no cambia los totales.
  const clientes = ordenarClientes(filtrarClientes(todos, busqueda), orden);
  const ordenActual = ORDENES.find((o) => o.id === orden) ?? ORDENES[0];
  const conParametros = (cambios: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries({ anio: String(anio), q: busqueda, orden, ...cambios })) {
      if (v && !(k === "orden" && v === "plata") && !(k === "q" && !v)) qs.set(k, v);
    }
    const texto = qs.toString();
    return `/admin/clientes/corporativos${texto ? `?${texto}` : ""}`;
  };
  const total = plataPorMoneda(viajes);
  const pesos = enPesos(total);
  const otras = otrasMonedas(total);
  const sinFicha = todos.filter((c) => !c.enLista);
  const mayor = Math.max(1, ...todos.map((c) => enPesos(c.plata)?.facturado ?? 0));
  const extra = otras.map((p) => plata(p.facturado, p.moneda)).join(" · ");

  return (
    <AdminShell role={session.role} title="CRM · Clientes" eyebrow="Panel de administración"
      action={<Link className="ghost-button" href="/admin/clientes" prefetch={false}>Volver a Clientes</Link>}>
      <CrmNavigation current="clientes" role={session.role} />
      <p className="muted cc-intro">
        La misma lista de Clientes, ordenada por lo que cada uno generó en viajes especiales: lo acordado, lo cobrado y lo que falta cobrar,
        por fecha del viaje. Tocá un cliente para ver su ficha, que trae estos mismos números. Es la primera pantalla donde se ve esta plata:
        Contabilidad todavía no toma los viajes especiales.
      </p>

      <nav className="cc-anios" aria-label="Año">
        <Link className="ghost-button" href={conParametros({ anio: String(anio - 1) })} aria-label={`Año ${anio - 1}`}>‹ {anio - 1}</Link>
        <strong>{anio}</strong>
        <Link className="ghost-button" href={conParametros({ anio: String(anio + 1) })} aria-label={`Año ${anio + 1}`}>{anio + 1} ›</Link>
        {anio !== anioActual() ? <Link className="table-link" href={conParametros({ anio: String(anioActual()) })}>Este año</Link> : null}
      </nav>

      {todos.length === 0 ? (
        <section className="plain-card cc-vacio"><h2>Sin viajes especiales en {anio}</h2><p className="muted">Cuando se carguen viajes con su cliente, aparecen acá.</p></section>
      ) : (
        <>
          <div className="cc-cifras"><Cifras etiqueta={`Clientes corporativos ${anio}`} cifras={[
            { rotulo: "Facturado", valor: plata(pesos?.facturado ?? 0), detalle: extra ? `+ ${extra}` : `${pesos?.viajes ?? 0} viajes con importe` },
            { rotulo: "Cobrado", valor: plata(pesos?.cobrado ?? 0) },
            { rotulo: "Falta cobrar", valor: plata(pesos?.saldo ?? 0), alerta: (pesos?.saldo ?? 0) > 0 },
            { rotulo: "Clientes con viajes", valor: clientes.length, detalle: sinFicha.length ? `${sinFicha.length} sin ficha en Clientes` : "todos con ficha",
              alerta: sinFicha.length > 0, href: sinFicha.length ? "#sin-ficha" : undefined },
            { rotulo: "Importe por confirmar", valor: total.reduce((t, p) => t + p.porConfirmar, 0), detalle: "viajes sin importe acordado" }
          ]} /></div>

          <section className="plain-card admin-section cc-seccion" aria-labelledby="cc-ranking">
            <header>
              <h2 id="cc-ranking">
                {busqueda ? `${clientes.length} de ${todos.length} clientes con «${busqueda}»` : `Clientes · ${todos.length}`}
              </h2>
              <p className="muted">Ordenado por {ordenActual.ayuda.toLowerCase()}. Los cancelados y los incluidos en otro servicio se listan en la ficha pero no suman.</p>
              <form className="cc-buscador" action="/admin/clientes/corporativos" method="get" role="search">
                <input className="input" type="search" name="q" defaultValue={busqueda} placeholder="Buscar cliente por nombre" aria-label="Buscar cliente por nombre" maxLength={60} />
                <input type="hidden" name="anio" value={anio} />
                {orden !== "plata" ? <input type="hidden" name="orden" value={orden} /> : null}
                <button className="button" type="submit">Buscar</button>
                {busqueda ? <Link className="table-link" href={conParametros({ q: undefined })}>Ver todos</Link> : null}
              </form>
              <nav className="cc-ordenes" aria-label="Ordenar por">
                {ORDENES.map((o) => (
                  <Link key={o.id} href={conParametros({ orden: o.id })} className="ghost-button"
                    aria-current={o.id === orden ? "true" : undefined} data-activo={o.id === orden || undefined}>
                    {o.rotulo}
                  </Link>
                ))}
              </nav>
            </header>
            <div className="cc-tabla-scroll">
              <table className="data-table cc-tabla">
                <thead><tr><th>Cliente</th><th>Viajes</th><th>Facturado</th><th>Cobrado</th><th>Falta cobrar</th><th>Último viaje</th></tr></thead>
                <tbody>
                  {clientes.map((c) => {
                    const p = enPesos(c.plata);
                    const resto = otrasMonedas(c.plata).filter((o) => o.facturado || o.cobrado);
                    // Sin ningún importe acordado ni cobrado: «sin importe» dice más que «$ 0».
                    const sinImporte = !p?.facturado && !p?.cobrado && !resto.length;
                    return (
                      <tr key={c.clave} data-sin-ficha={c.enLista ? undefined : true}>
                        <td data-l="Cliente">
                          <Link href={hrefFicha(c.nombre, anio)}><strong>{c.nombre}</strong></Link>
                          {c.enLista ? null : <span className="cc-sin-ficha">sin ficha</span>}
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
            {clientes.length === 0 ? (
              <p className="muted cc-sin-resultados">Ningún cliente de {anio} coincide con «{busqueda}». <Link className="table-link" href={conParametros({ q: undefined })}>Ver todos</Link></p>
            ) : null}
          </section>

          {sinFicha.length > 0 && (
            <section className="plain-card admin-section cc-seccion" id="sin-ficha" aria-labelledby="cc-sin-ficha">
              <header>
                <h2 id="cc-sin-ficha">Sin ficha en Clientes · {sinFicha.length}</h2>
                <p className="muted">
                  Viajes con un cliente que no está en la lista de Clientes (o está escrito distinto). Crear la ficha guarda sus datos fiscales para facturar,
                  y es lo que después va a permitir unir cada viaje con su cliente de forma firme.
                </p>
              </header>
              <ul className="cc-sin-ficha-lista">
                {sinFicha.map((c) => (
                  <li key={c.clave}>
                    <span><strong>{c.nombre}</strong> <small className="muted">· {c.viajes.length} {c.viajes.length === 1 ? "viaje" : "viajes"} en {anio}</small></span>
                    <Link className="ghost-button" href={`/admin/clientes?${new URLSearchParams({ nuevo: "1", nombre: c.nombre })}`}>Crear ficha</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </AdminShell>
  );
}
