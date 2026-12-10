import Link from "next/link";
import { Fragment } from "react";
import { etiquetaMedio, type ResumenCaja } from "@/lib/accounting/caja-detalle";
import { agruparVuelosPorDia, type FilaVuelo } from "@/lib/accounting/caja-vuelos";
import type { AccountingPeriod } from "@/lib/accounting/types";
import { formatTravelDay } from "@/lib/booking/admin-filters";
import { vuelosCaja } from "./data";
import { columnasDeCobros, FilaDesplegada } from "./desglose";
import { ListadoMovimientos } from "./detalle";
import { CabeceraDetalleViaje, FiltrosViaje, ImportesViaje } from "./importes-viaje";
import { cantidad, type Enlace, type Importe } from "./presentacion";
import s from "./caja.module.css";

const fechaLarga = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function datosVuelo(v: FilaVuelo) {
  return [v.dia && formatTravelDay(v.dia), v.hora, v.aeropuerto].filter(Boolean).join(" · ");
}

function sentido(v: FilaVuelo) {
  return v.sentido === "ARRIVAL" ? "Arribo" : v.sentido === "DEPARTURE" ? "Partida" : "";
}

export async function VuelosCaja({ resumen, periodo, medio, enlace, plata, vuelo, pago, pagina, abrirFichas }: {
  resumen: ResumenCaja; periodo: AccountingPeriod; medio: string; enlace: Enlace; plata: Importe;
  vuelo: string; pago?: string; pagina: number; abrirFichas: boolean;
}) {
  const grupo = "aeropuerto";
  const { filas, total, cantidadVuelos } = await vuelosCaja(periodo, resumen, medio);
  const aeropuerto = resumen.porServicio.find(g => g.id === grupo)!;
  const columnas = medio ? [] : columnasDeCobros(total);
  const propsImportes = { columnas, medio, plata };
  const diaCaja = periodo.from.toISOString().slice(0, 10);
  const dias = agruparVuelosPorDia(filas, diaCaja);

  function importeVuelo(v: FilaVuelo, metodo: string, importe: number, abierto: boolean, id: string) {
    const nombre = [v.numero, sentido(v), datosVuelo(v), etiquetaMedio(metodo), plata(importe)].filter(Boolean).join(" · ");
    return <Link className={s.importeVuelo} prefetch={false} scroll={false} aria-label={"Ver reservas de " + nombre}
      aria-expanded={abierto} aria-controls={abierto ? id : undefined}
      href={enlace({ grupo, medio, vuelo: v.id, pago: abierto ? undefined : metodo }, "")}>{plata(importe)}</Link>;
  }

  return <>
    <header className={s.detalle}>
      <div className={s.cabecera}>
        <h3>Aeropuerto · Cobros por vuelo</h3>
        <span>{cantidad(cantidadVuelos, "vuelo")} · {cantidad(total.cantidad, "cobro")} · <strong>{plata(total.importe)}</strong></span>
      </div>
      <p>Cobros del {formatTravelDay(diaCaja)}, agrupados por la fecha del vuelo. Tocá un importe para ver las reservas de ese vuelo y medio de pago.</p>
      <FiltrosViaje {...{ grupo, medio, enlace, plata }} etiqueta="Filtrar vuelos por medio de pago" total={aeropuerto} />
    </header>
    {filas.length ? <>
      <section className={s.gruposVuelos} aria-label="Vuelos agrupados por fecha">
        {dias.map(d => <section className={s.grupoVuelos} key={d.dia} aria-label={d.dia ? "Vuelos del " + formatTravelDay(d.dia) : "Vuelos sin fecha"}>
          <header className={s.diaVuelos} data-elegido={d.dia === diaCaja || undefined}>
            <div>
              <span className={s.fechaVuelo}>Fecha del vuelo{d.dia === diaCaja && <b>Día elegido</b>}</span>
              <h4>{d.dia ? <time dateTime={d.dia}>{fechaLarga.format(new Date(d.dia + "T00:00:00Z"))}</time> : "Sin fecha identificada"}</h4>
              <small>{cantidad(d.vuelos.filter(v => v.id !== "sin-vuelo").length, "vuelo")} · {cantidad(d.total.cantidad, "cobro")}</small>
            </div>
            <div className={s.subtotalVuelos}><span>{medio ? etiquetaMedio(medio) : "Subtotal"}</span><strong>{plata(d.total.importe)}</strong></div>
          </header>
          <table className={s.matriz + " " + s.vuelos} aria-label={"Cobros por vuelo y medio de pago · " + (d.dia ? formatTravelDay(d.dia) : "Sin fecha")}>
            <thead><tr>
              <th scope="col">Vuelo</th><th scope="col">Cobros del día</th>
              {columnas.map(m => <th scope="col" key={m}><i data-medio={m} />{etiquetaMedio(m)}</th>)}
              <th scope="col">{medio ? etiquetaMedio(medio) : "Total cobrado"}</th>
            </tr></thead>
            <tbody>{d.vuelos.map(v => {
              const abierto = vuelo === v.id && pago && v.porMedio.has(pago) ? pago : undefined;
              const reservas = abierto ? v.cobros.filter(cobro => cobro.medio === abierto) : [];
              const id = "reservas-vuelo-" + v.id;
              const cerrar = enlace({ grupo, medio, vuelo: v.id }, "");

              return <Fragment key={v.id}>
                <tr id={"vuelo-" + v.id} aria-current={vuelo === v.id ? "location" : undefined}
                  data-inactivo={!v.cantidad || undefined} data-expandido={Boolean(abierto) || undefined}>
                  <th scope="row">
                    <span className={s.vuelo}>{v.numero}
                      {sentido(v) && <span data-sentido={v.sentido}>{sentido(v)}</span>}
                    </span>
                    {v.dia && <small>{datosVuelo(v)}</small>}
                  </th>
                  <td className={s.cobrosVuelo}>
                    <span className={s.etiqueta}>Cobros del día</span>
                    {v.cantidad ? cantidad(v.cantidad, "cobro") : "Sin cobros"}
                  </td>
                  <ImportesViaje {...propsImportes} totales={v} abrir={(m, importe) => importeVuelo(v, m, importe, m === abierto, id)} />
                </tr>
                {abierto && <FilaDesplegada id={id} columnas={columnas.length + 3}>
                  <CabeceraDetalleViaje titulo={v.numero + " · " + etiquetaMedio(abierto)} total={reservas.length} unidad="reserva"
                    importe={plata(v.porMedio.get(abierto) ?? 0)} cerrar={cerrar} />
                  <ListadoMovimientos filas={reservas} pagina={pagina} plata={plata} abrirFichas={abrirFichas} porVuelo
                    hrefPagina={pagina => enlace({ grupo, medio, vuelo: v.id, pago: abierto, pagina }, id)} />
                </FilaDesplegada>}
              </Fragment>;
            })}</tbody>
            <tfoot><tr><th scope="row" colSpan={2}>Subtotal{d.dia && " " + formatTravelDay(d.dia)}</th>
              <ImportesViaje {...propsImportes} totales={d.total} /></tr></tfoot>
          </table>
        </section>)}
      </section>
      <footer className={s.totalVuelos} aria-label="Total Aeropuerto">
        <div><span>Total Aeropuerto</span><strong>{plata(total.importe)}</strong><small>{cantidad(total.cantidad, "cobro")}</small></div>
        <dl>{(medio ? [medio] : columnas).map(m => <div key={m}><dt><i data-medio={m} />{etiquetaMedio(m)}</dt><dd>{plata(total.porMedio.get(m) ?? 0)}</dd></div>)}</dl>
      </footer>
    </> : <p className={s.vacio}>{medio ? "No hay cobros con este medio en este día." : "No hay viajes ni cobros de Aeropuerto en este día."}</p>}
  </>;
}
