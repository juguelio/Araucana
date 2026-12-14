import { MovimientosCaja } from "./movimientos-caja";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { etiquetaMedio, medios, type GrupoCaja, type ResumenCaja, type TotalesCobros } from "@/lib/accounting/caja-detalle";
import { SIN_MEDIO } from "@/lib/accounting/caja";
import { cantidad, Icono, type Enlace, type Importe } from "./presentacion";
import type { DatosCaja } from "./data";
import s from "./caja.module.css";

type Props = { resumen: ResumenCaja; enlace: Enlace; plata: Importe };

export function columnasDeCobros(total: TotalesCobros) {
  return medios.filter(m => (m !== "OTHER" && m !== SIN_MEDIO) || total.porMedio.has(m));
}

export function Distribucion({ grupo }: { grupo: TotalesCobros }) {
  if (!grupo.importe) return null;
  return <span className={s.barra} aria-hidden="true">
    {medios.map(medio => grupo.porMedio.has(medio) && <i key={medio} data-medio={medio}
      style={{ width: (100 * grupo.porMedio.get(medio)! / grupo.importe) + "%" }} />)}
  </span>;
}

export const serviciosDesplegables = ["aeropuerto", "publico", "especiales"] as const;

export function esServicioDesplegable(grupo: string): grupo is (typeof serviciosDesplegables)[number] {
  return serviciosDesplegables.some(servicio => servicio === grupo);
}

export function FilaDesplegada({ id, columnas, children }: { id: string; columnas: number; children: ReactNode }) {
  return <tr className={s.filaDesplegada}>
    <td colSpan={columnas}><div id={id} className={s.desplegado}>{children}</div></td>
  </tr>;
}

export function Matriz({ caja, administrarCaja, resumen, enlace, plata, choferes, desplegado }: Props & {
  administrarCaja: boolean; caja?: DatosCaja["movimientosCaja"]; choferes: boolean; desplegado?: { grupo: string; contenido: ReactNode };
}) {
  const grupos = choferes ? resumen.porChofer : resumen.porServicio;
  const conductores = grupos.filter(g => g.tipo === "chofer");
  const columnas = columnasDeCobros(resumen.total);
  function fila(g: GrupoCaja) {
    const total = g.tipo === "total";
    const desplegable = !choferes && esServicioDesplegable(g.id);
    const expandido = desplegable && desplegado?.grupo === g.id;
    const abrir = g.cantidad > 0 || desplegable;
    const nombre = <span className={s.nombre}>
      {!total && <span className={s.simbolo} data-tipo={g.tipo}>
        <Icono nombre={choferes ? (g.tipo === "oficina" ? "oficina" : g.tipo === "chofer" ? "persona" : "aviso")
          : g.id === "chapelco" || g.id === "cobrosExcursiones" ? "excursiones" : g.id} />
      </span>}
      <span>{g.nombre}<small>{cantidad(g.cantidad, "cobro")}</small></span>
    </span>;
    const importe = <span className={s.totalFila}>{plata(g.importe)}<Distribucion grupo={g} /></span>;
    const href = enlace(expandido ? {} : { grupo: g.id }, desplegable ? "" : undefined);
    const idDetalle = "detalle-servicio-" + g.id;
    const atributos = { "aria-expanded": desplegable ? expandido : undefined, "aria-controls": expandido ? idDetalle : undefined };
    return <Fragment key={g.id}>
    <tr data-inactivo={!g.cantidad || undefined} data-expandido={expandido || undefined}>
      <th scope="row">{abrir ? <Link className={s.abrir + (desplegable ? " " + s.activarFila : "")} aria-label={`Ver cobros de ${g.nombre}`}
        href={href} prefetch={false} scroll={desplegable ? false : undefined} {...atributos}>
        {nombre}
        {desplegable && <Icono nombre="desplegar" />}
      </Link> : nombre}</th>
      {columnas.map(m => {
        const valor = g.porMedio.get(m);
        return <td key={m} data-vacio={valor === undefined || undefined}>
          <span className={s.etiqueta}><i data-medio={m} />{etiquetaMedio(m)}</span>
          {valor !== undefined ? <Link href={enlace({ grupo: g.id, medio: m }, desplegable ? "" : undefined)}
            prefetch={false} scroll={desplegable ? false : undefined}
            aria-label={`${g.nombre} · ${etiquetaMedio(m)} · ${plata(valor)}`}>{plata(valor)}</Link> : "—"}
        </td>;
      })}
      <td className={s.ultimo}>{abrir ? <Link href={href} prefetch={false} scroll={desplegable ? false : undefined}
        aria-label={`Detalle de ${g.nombre} · ${plata(g.importe)}`} {...atributos}>
        {importe}<Icono nombre={desplegable ? "desplegar" : "siguiente"} />
      </Link> : importe}</td>
    </tr>
    {expandido && <FilaDesplegada id={idDetalle} columnas={columnas.length + 2}>{desplegado.contenido}</FilaDesplegada>}
    </Fragment>;
  }
  return <>
    {choferes && (conductores.length ? <p className={s.nota}>
      <strong>{cantidad(conductores.length, "chofer", "choferes")}</strong> {conductores.length === 1 ? "registró" : "registraron"}{" "}
      <strong>{plata(conductores.reduce((suma, g) => suma + g.importe, 0))}</strong> en órdenes de servicio.
    </p> : <p className={s.vacio}>No hay cobros registrados por choferes en este día.</p>)}
    <table className={s.matriz} aria-label={choferes ? "Cobros por chofer y medio de pago" : "Cobros por servicio y medio de pago"}>
      <thead><tr>
        <th scope="col">{choferes ? "Chofer o registro" : "Servicio"}</th>
        {columnas.map(m => <th scope="col" key={m}><i data-medio={m} />{etiquetaMedio(m)}</th>)}
        <th scope="col">Total cobrado</th>
      </tr></thead>
      <tbody>{grupos.map(fila)}
        {!choferes && caja && <MovimientosCaja filas={caja} administrar={administrarCaja} moneda={resumen.moneda} columnas={columnas} />}
      </tbody>
      <tfoot>{fila(resumen.total)}</tfoot>
    </table>
  </>;
}

export function Arqueo({ resumen, enlace, plata }: Props) {
  if (!resumen.filas.length) return <p className={s.vacio}>No hay movimientos para arquear en este día.</p>;
  return <table className={s.arqueo} aria-label="Arqueo por medio de pago">
    <thead><tr><th>Medio de pago</th><th>Movimientos</th><th>Ingresos</th><th>Egresos</th><th>Saldo</th></tr></thead>
    <tbody>{resumen.filas.map(f => <tr key={f.medio}>
      <th scope="row"><Link className={s.abrir} href={enlace({ grupo: f.medio })} prefetch={false}>
        <i data-medio={f.medio} />{f.label}<Icono nombre="siguiente" />
      </Link></th>
      <td data-label="Movimientos">{f.movimientos}</td>
      <td data-label="Ingresos">{plata(f.ingresosCents)}</td>
      <td data-label="Egresos">{plata(f.egresosCents)}</td>
      <td data-label="Saldo" data-negativo={f.saldoCents < 0 || undefined}><strong>{plata(f.saldoCents)}</strong></td>
    </tr>)}</tbody>
    <tfoot><tr><th>Total</th><td data-label="Movimientos">{resumen.movimientosArqueo.length}</td>
      <td data-label="Ingresos">{plata(resumen.saldoArqueo.ingresosCents)}</td>
      <td data-label="Egresos">{plata(resumen.saldoArqueo.egresosCents)}</td>
      <td data-label="Saldo">{plata(resumen.saldoArqueo.saldoCents)}</td></tr></tfoot>
  </table>;
}

export function Actividad({ datos, enlace, plata }: { datos: DatosCaja; enlace: Enlace; plata: Importe }) {
  return <section className={s.actividad} aria-label="Actividad sin cobros vinculados">
    <h3>Actividad sin cobros vinculados</h3>
    <div>
      <Link href={enlace({ grupo: "concesiones" })} prefetch={false}>
        <span className={s.simbolo}><Icono nombre="concesiones" /></span>
        <span><strong>Concesiones</strong><small>{cantidad(datos.concesiones, "servicio")} · Sin cobro vinculado</small></span>
        <Icono nombre="siguiente" />
      </Link>
      <Link href={enlace({ grupo: "excursiones" })} prefetch={false}>
        <span className={s.simbolo}><Icono nombre="excursiones" /></span>
        <span><strong>Excursiones</strong><small>{cantidad(datos.excursiones.cantidad, "venta")} · {plata(datos.excursiones.importe)} en ventas</small></span>
        <Icono nombre="siguiente" />
      </Link>
    </div>
  </section>;
}
