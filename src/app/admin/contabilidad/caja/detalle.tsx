import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import { Paginador } from "@/components/admin-list/paginador";
import { paginar } from "@/lib/admin/list-order";
import { SIN_MEDIO } from "@/lib/accounting/caja";
import { etiquetaMedio, medios, servicios, type MovimientoCaja, type ResumenCaja } from "@/lib/accounting/caja-detalle";
import type { AccountingPeriod } from "@/lib/accounting/types";
import { actividadCaja, type DatosCaja } from "./data";
import { cantidad, Icono, type Enlace, type Importe } from "./presentacion";
import { vistas, type VistaCaja } from "./periodo";
import s from "./caja.module.css";

const fecha = (dia: string) => dia.slice(8, 10) + "/" + dia.slice(5, 7);

function Volver({ enlace, vista }: { enlace: Enlace; vista: VistaCaja }) {
  return <Link className={s.volver} href={enlace()}><Icono nombre="volver" />{vistas[vista]}</Link>;
}

export function Detalle({ resumen, vista, grupo, medio, pagina, enlace, plata, abrirFichas }: {
  resumen: ResumenCaja; vista: VistaCaja; grupo: string; medio: string; pagina: number;
  enlace: Enlace; plata: Importe; abrirFichas: boolean;
}) {
  const confirmadas = grupo === "confirmadas";
  const arqueo = vista === "medios" && !confirmadas;
  const nombre = confirmadas ? "Confirmadas sin pago aprobado" : arqueo ? resumen.filas.find(f => f.medio === grupo)?.label
    : grupo === "todos" ? "Todos los cobros" : (vista === "choferes" ? resumen.porChofer : resumen.porServicio).find(g => g.id === grupo)?.nombre;
  const movimientos = confirmadas ? resumen.confirmadas : arqueo ? resumen.movimientosArqueo.filter(m => m.medio === grupo)
    : resumen.movimientos.filter(m => m.tipo === "cobro" && (grupo === "todos" || (vista === "choferes" ? m.cobrador?.id : m.servicio) === grupo));
  const usados = new Set(movimientos.map(m => m.medio));
  const filtro = !arqueo && !confirmadas && usados.has(medio) ? medio : "";
  const filas = filtro ? movimientos.filter(m => m.medio === filtro) : movimientos;
  const total = filas.reduce((suma, m) => suma + (m.tipo === "egreso" ? -m.importe : m.importe), 0);
  return <>
    <div className={s.detalle}>
      <Volver enlace={enlace} vista={vista} />
      <div className={s.cabecera}>
        <h2>{nombre || "Sin movimientos"}</h2>
        <span>{cantidad(filas.length, confirmadas ? "reserva" : arqueo ? "movimiento" : "cobro")} · <strong>{arqueo && "Saldo "}{plata(total)}</strong></span>
      </div>
      {confirmadas && <p>Reservas por fecha de creación. Quedan fuera del saldo de caja hasta que se apruebe el pago.</p>}
      {!arqueo && !confirmadas && usados.size > 1 && <nav className={s.filtros} aria-label="Filtrar por medio de pago">
        <Link href={enlace({ grupo })} aria-current={!filtro ? "true" : undefined} prefetch={false}>Todos</Link>
        {medios.filter(m => usados.has(m)).map(m => <Link key={m} href={enlace({ grupo, medio: m })} prefetch={false}
          aria-current={filtro === m ? "true" : undefined}><i data-medio={m} />{etiquetaMedio(m)}</Link>)}
      </nav>}
    </div>
    <ListadoMovimientos filas={filas} pagina={pagina} plata={plata} abrirFichas={abrirFichas} confirmadas={confirmadas}
      hrefPagina={pagina => enlace({ grupo, medio: filtro, pagina })} />
  </>;
}

export function ListadoMovimientos({ filas, pagina, plata, abrirFichas, confirmadas = false, porVuelo = false, hrefPagina }: {
  filas: MovimientoCaja[]; pagina: number; plata: Importe; abrirFichas: boolean; confirmadas?: boolean;
  porVuelo?: boolean; hrefPagina: (pagina: number) => string;
}) {
  const paginado = paginar(filas, pagina, 20);
  return <>
    {filas.length ? <table className={s.lista} aria-label={porVuelo ? "Reservas del vuelo" : "Detalle de movimientos"}>
      <thead><tr><th>{porVuelo ? "Fecha de cobro" : "Fecha"}</th><th>{confirmadas || porVuelo ? "Reserva" : "Movimiento"}</th>
        {!porVuelo && <th>Servicio</th>}
        {!confirmadas && <><th>Medio</th><th>Registrado por</th></>}<th>Importe</th></tr></thead>
      <tbody><FilasContinuas pagina={paginado.page}>{paginado.items.map(m => <tr key={m.tipo + m.id}>
        <td data-label={porVuelo ? "Fecha de cobro" : "Fecha"}><time dateTime={m.fecha}>{fecha(m.fecha)} {m.hora}</time></td>
        <th scope="row">
          {abrirFichas && m.href ? <Link className={s.ficha} href={m.href} prefetch={false}>{m.concepto}</Link> : m.concepto}
          <small>{m.referencia}</small>{m.cancelado && <small>Servicio cancelado con cobro</small>}
        </th>
        {!porVuelo && <td data-label="Servicio">{m.servicio ? servicios[m.servicio] : m.autorManual !== undefined ? "Caja" : "Egreso"}</td>}
        {!confirmadas && <><td data-label="Medio"><span><i data-medio={m.medio} />{etiquetaMedio(m.medio)}
          {m.medioOriginal && (m.medio === SIN_MEDIO || m.medio === "OTHER") && <small>{m.medioOriginal}</small>}</span></td>
          <td data-label="Registrado por">{m.cobrador?.tipo === "oficina" ? "Oficina" : m.autorManual ?? m.cobrador?.nombre ?? "—"}</td></>}
        <td data-label="Importe" data-negativo={m.tipo === "egreso" || undefined}>{plata(m.tipo === "egreso" ? -m.importe : m.importe)}</td>
      </tr>)}</FilasContinuas></tbody>
    </table> : <p className={s.vacio}>No hay movimientos en esta selección.</p>}
    <Paginador {...paginado} etiqueta={porVuelo ? "reservas del vuelo" : "movimientos de caja"} hrefPagina={hrefPagina} />
  </>;
}

export async function DetalleActividad({ grupo, periodo, datos, pagina, enlace, plata }: {
  grupo: "concesiones" | "excursiones"; periodo: AccountingPeriod; datos: DatosCaja; pagina: number; enlace: Enlace; plata: Importe;
}) {
  const { rango, filas } = await actividadCaja(grupo, periodo, datos, pagina);
  const recorridos = grupo === "concesiones";
  return <>
    <div className={s.detalle}>
      <Volver enlace={enlace} vista="servicios" />
      <div className={s.cabecera}>
        <h2>{recorridos ? "Concesiones" : "Excursiones"}</h2>
        <span>{cantidad(rango.total, recorridos ? "servicio" : "venta")}{!recorridos && <> · <strong>{plata(datos.excursiones.importe)} en ventas</strong></>}</span>
      </div>
      <p>{recorridos ? <>Servicios del día. <Link className={s.ficha} href={`/admin/contabilidad?month=${periodo.from.toISOString().slice(0, 7)}&seccion=concesiones`}>Ver importes pactados del mes</Link></>
        : "Ventas por fecha de salida. Sin un cobro vinculado, sus importes quedan fuera del saldo de caja."}</p>
    </div>
    {filas.length ? <table className={s.lista} aria-label={recorridos ? "Servicios de concesiones" : "Ventas de excursiones"}>
      <thead><tr><th>Fecha</th><th>{recorridos ? "Recorrido" : "Excursión"}</th><th>{recorridos ? "Turno" : "Estado"}</th>
        {!recorridos && <th>Importe de venta</th>}</tr></thead>
      <tbody><FilasContinuas pagina={rango.page}>{filas.map(f => <tr key={f.id}>
        <td data-label="Fecha"><time dateTime={f.fecha}>{fecha(f.fecha)}</time></td>
        <th scope="row">{f.titulo}<small>{f.detalle}</small></th>
        <td data-label={recorridos ? "Turno" : "Estado"}>{f.estado}</td>
        {f.importe !== null && <td data-label="Importe de venta">{plata(f.importe)}</td>}
      </tr>)}</FilasContinuas></tbody>
    </table> : <p className={s.vacio}>No hay {recorridos ? "servicios" : "ventas"} en este día.</p>}
    <Paginador {...rango} etiqueta={grupo} hrefPagina={pagina => enlace({ grupo, pagina })} />
  </>;
}
