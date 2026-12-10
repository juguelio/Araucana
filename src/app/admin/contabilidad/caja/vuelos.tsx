import Link from "next/link";
import { etiquetaMedio, medios, type ResumenCaja, type TotalesCobros } from "@/lib/accounting/caja-detalle";
import { agruparVuelosPorDia, type FilaVuelo } from "@/lib/accounting/caja-vuelos";
import type { AccountingPeriod } from "@/lib/accounting/types";
import { formatTravelDay } from "@/lib/booking/admin-filters";
import { vuelosCaja } from "./data";
import { columnasDeCobros, Distribucion } from "./desglose";
import { ListadoMovimientos } from "./detalle";
import { cantidad, Icono, type Enlace, type Importe } from "./presentacion";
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
  if (vuelo && pago) {
    const elegido = filas.find(v => v.id === vuelo);
    const reservas = elegido?.cobros.filter(c => c.medio === pago) ?? [];
    return <>
      <div className={s.detalle}>
        <Link className={s.volver} href={enlace({ grupo, medio, vuelo: elegido?.id }, elegido && "vuelo-" + elegido.id)}><Icono nombre="volver" />Volver a vuelos</Link>
        <div className={s.cabecera}>
          <h2>{elegido?.numero ?? "Vuelo sin datos"} · {etiquetaMedio(pago)}</h2>
          <span>{cantidad(reservas.length, "reserva")} · <strong>{plata(elegido?.porMedio.get(pago) ?? 0)}</strong></span>
        </div>
        {elegido && <p>{["Aeropuerto", sentido(elegido), datosVuelo(elegido)].filter(Boolean).join(" · ")}</p>}
      </div>
      <ListadoMovimientos filas={reservas} pagina={pagina} plata={plata} abrirFichas={abrirFichas} porVuelo
        hrefPagina={pagina => enlace({ grupo, medio, vuelo, pago, pagina })} />
    </>;
  }
  const aeropuerto = resumen.porServicio.find(g => g.id === grupo)!;
  const filtros = medios.filter(m => m === medio || aeropuerto.porMedio.has(m));
  const columnas = medio ? [] : columnasDeCobros(total);
  const diaCaja = periodo.from.toISOString().slice(0, 10);
  const dias = agruparVuelosPorDia(filas, diaCaja);

  function importeVuelo(v: FilaVuelo, pago: string, importe: number) {
    const nombre = [v.numero, sentido(v), datosVuelo(v), etiquetaMedio(pago), plata(importe)].filter(Boolean).join(" · ");
    return <Link className={s.importeVuelo} prefetch={false} aria-label={"Ver reservas de " + nombre}
      href={enlace({ grupo, medio, vuelo: v.id, pago })}>{plata(importe)}</Link>;
  }

  function importes(g: TotalesCobros, vuelo?: FilaVuelo) {
    return <>
      {columnas.map(m => {
        const importe = g.porMedio.get(m);
        return <td key={m} data-vacio={importe === undefined || undefined}>
          <span className={s.etiqueta}><i data-medio={m} />{etiquetaMedio(m)}</span>
          {importe === undefined ? "—" : vuelo ? importeVuelo(vuelo, m, importe) : plata(importe)}
        </td>;
      })}
      <td className={s.ultimo}><span className={s.totalFila}>
        {medio && vuelo ? importeVuelo(vuelo, medio, g.importe) : plata(g.importe)}{!medio && <Distribucion grupo={g} />}
      </span></td>
    </>;
  }

  return <>
    <div className={s.detalle}>
      <Link className={s.volver} href={enlace()}><Icono nombre="volver" />Por servicio</Link>
      <div className={s.cabecera}>
        <h2>Aeropuerto · Cobros por vuelo</h2>
        <span>{cantidad(cantidadVuelos, "vuelo")} · {cantidad(total.cantidad, "cobro")} · <strong>{plata(total.importe)}</strong></span>
      </div>
      <p>Cobros del {formatTravelDay(diaCaja)}, agrupados por la fecha del vuelo. Tocá un importe para ver las reservas de ese vuelo y medio de pago.</p>
      {filtros.length > 0 && <nav className={s.filtros} aria-label="Filtrar vuelos por medio de pago">
        <Link href={enlace({ grupo })} aria-current={!medio ? "true" : undefined} prefetch={false}>Todos</Link>
        {filtros.map(m => <Link key={m} href={enlace({ grupo, medio: m })} prefetch={false} aria-current={medio === m ? "true" : undefined}>
          <i data-medio={m} />{etiquetaMedio(m)} · {plata(aeropuerto.porMedio.get(m) ?? 0)}
        </Link>)}
      </nav>}
    </div>
    {filas.length ? <>
      <section className={s.gruposVuelos} aria-label="Vuelos agrupados por fecha">
      {dias.map(d => <section className={s.grupoVuelos} key={d.dia} aria-label={d.dia ? "Vuelos del " + formatTravelDay(d.dia) : "Vuelos sin fecha"}>
      <header className={s.diaVuelos} data-elegido={d.dia === diaCaja || undefined}>
        <div>
          <span className={s.fechaVuelo}>Fecha del vuelo{d.dia === diaCaja && <b>Día elegido</b>}</span>
          <h3>{d.dia ? <time dateTime={d.dia}>{fechaLarga.format(new Date(d.dia + "T00:00:00Z"))}</time> : "Sin fecha identificada"}</h3>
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
      <tbody>{d.vuelos.map(v => <tr key={v.id} id={"vuelo-" + v.id} aria-current={vuelo === v.id ? "location" : undefined}
        data-inactivo={!v.cantidad || undefined}>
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
        {importes(v, v)}
      </tr>)}</tbody>
      <tfoot><tr><th scope="row" colSpan={2}>Subtotal{d.dia && " " + formatTravelDay(d.dia)}</th>
        {importes(d.total)}</tr></tfoot>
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
