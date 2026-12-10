import Link from "next/link";
import { Fragment } from "react";
import { cobrosPorViaje, etiquetaMedio, type ResumenCaja } from "@/lib/accounting/caja-detalle";
import { formatTravelDay } from "@/lib/booking/admin-filters";
import { columnasDeCobros, FilaDesplegada } from "./desglose";
import { ListadoMovimientos } from "./detalle";
import { CabeceraDetalleViaje, FiltrosViaje, ImportesViaje } from "./importes-viaje";
import { cantidad, type Enlace, type Importe } from "./presentacion";
import s from "./caja.module.css";

const fechaSalida = new Intl.DateTimeFormat("es-AR", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  timeZone: "America/Argentina/Salta"
});

export function ViajesCaja({ resumen, grupo, fecha, medio, viaje, pago, pagina, enlace, plata, abrirFichas }: {
  resumen: ResumenCaja; grupo: "publico" | "especiales"; fecha: string; medio: string; viaje: string; pago?: string;
  pagina: number; enlace: Enlace; plata: Importe; abrirFichas: boolean;
}) {
  const { filas, total, totalDia } = cobrosPorViaje(resumen.movimientos, grupo, fecha, medio);
  const publico = grupo === "publico";
  const titulo = publico ? "Cobros por salida" : "Cobros por viaje";
  const columnas = medio ? [] : columnasDeCobros(total);
  const propsImportes = { columnas, medio, plata };
  const cerrar = enlace({ grupo, medio }, "");

  return <>
    <header className={s.detalle}>
      <div className={s.cabecera}><h3>{titulo}</h3><span>{cantidad(total.cantidad, "cobro")} · <strong>{plata(total.importe)}</strong></span></div>
      <p>Cobros del {formatTravelDay(fecha)} para {publico ? "salidas" : "viajes"} de ese día.</p>
      <FiltrosViaje {...{ grupo, medio, enlace, plata }} total={totalDia}
        etiqueta={publico ? "Filtrar salidas por medio de pago" : "Filtrar viajes especiales por medio de pago"} />
    </header>
    {filas.length ? <table aria-label={titulo + " y medio de pago"} className={s.matriz + " " + s.vuelos}>
      <thead><tr>
        <th scope="col">{publico ? "Salida" : "Viaje"}</th>
        <th scope="col">Cobros del día</th>
        {columnas.map(m => <th scope="col" key={m}><i data-medio={m} />{etiquetaMedio(m)}</th>)}
        <th scope="col">{medio ? etiquetaMedio(medio) : "Total cobrado"}</th>
      </tr></thead>
      <tbody>{filas.map(fila => {
        const abierto = viaje === fila.id && pago && fila.porMedio.has(pago) ? pago : undefined;
        const cobros = abierto ? fila.cobros.filter(cobro => cobro.medio === abierto) : [];
        const id = "cobros-viaje-" + fila.id;
        const fechas = fila.hasta && fila.hasta !== fila.desde ? [fila.desde, fila.hasta] : [fila.desde];
        const horario = publico ? fechaSalida.format(fila.salida) : fechas.map(formatTravelDay).join(" – ");
        const descripcion = [horario, fila.detalle].filter(Boolean).join(" · ");

        return <Fragment key={fila.id}>
          <tr data-expandido={Boolean(abierto) || undefined}>
            <th scope="row">{fila.nombre}{descripcion && <small>{descripcion}</small>}</th>
            <td className={s.cobrosVuelo}><span className={s.etiqueta}>Cobros del día</span>{cantidad(fila.cantidad, "cobro")}</td>
            <ImportesViaje {...propsImportes} totales={fila} abrir={(metodo, importe) =>
              <Link className={s.importeVuelo} prefetch={false} scroll={false}
                aria-label={`Ver cobros de ${fila.nombre} · ${descripcion} · ${etiquetaMedio(metodo)} · ${plata(importe)}`}
                aria-expanded={abierto === metodo} aria-controls={abierto === metodo ? id : undefined}
                href={abierto === metodo ? cerrar : enlace({ grupo, medio, viaje: fila.id, pago: metodo }, "")}>{plata(importe)}</Link>
            } />
          </tr>
          {abierto && <FilaDesplegada id={id} columnas={columnas.length + 3}>
            <CabeceraDetalleViaje titulo={fila.nombre + " · " + etiquetaMedio(abierto)} total={cobros.length} unidad="cobro"
              importe={plata(fila.porMedio.get(abierto) ?? 0)} cerrar={cerrar} />
            <ListadoMovimientos filas={cobros} pagina={pagina} plata={plata} abrirFichas={abrirFichas}
              hrefPagina={pagina => enlace({ grupo, medio, viaje: fila.id, pago: abierto, pagina }, id)} />
          </FilaDesplegada>}
        </Fragment>;
      })}</tbody>
      <tfoot><tr><th scope="row" colSpan={2}>Total {publico ? "Servicio público" : "Viajes especiales"}</th>
        <ImportesViaje {...propsImportes} totales={total} />
      </tr></tfoot>
    </table> : <p className={s.vacio}>{medio ? "No hay cobros con este medio en este día." : "No hay cobros para este servicio en este día."}</p>}
  </>;
}
