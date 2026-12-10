import Link from "next/link";
import type { ReactNode } from "react";
import { etiquetaMedio, medios, type TotalesCobros } from "@/lib/accounting/caja-detalle";
import { Distribucion } from "./desglose";
import { cantidad, type Enlace, type Importe } from "./presentacion";
import s from "./caja.module.css";

export function FiltrosViaje({ grupo, medio, total, enlace, plata, etiqueta }: {
  grupo: string; medio: string; total: TotalesCobros; enlace: Enlace; plata: Importe; etiqueta: string;
}) {
  const disponibles = medios.filter(m => m === medio || total.porMedio.has(m));
  if (!disponibles.length) return null;
  return <nav className={s.filtros} aria-label={etiqueta}>
    <Link href={enlace({ grupo }, "")} aria-current={!medio ? "true" : undefined} prefetch={false} scroll={false}>Todos</Link>
    {disponibles.map(m => <Link key={m} href={enlace({ grupo, medio: m }, "")} prefetch={false} scroll={false}
      aria-current={medio === m ? "true" : undefined}>
      <i data-medio={m} />{etiquetaMedio(m)} · {plata(total.porMedio.get(m) ?? 0)}
    </Link>)}
  </nav>;
}

export function ImportesViaje({ totales, columnas, medio, plata, abrir }: {
  totales: TotalesCobros; columnas: readonly string[]; medio: string; plata: Importe;
  abrir?: (medio: string, importe: number) => ReactNode;
}) {
  return <>
    {columnas.map(m => {
      const importe = totales.porMedio.get(m);
      return <td key={m} data-vacio={importe === undefined || undefined}>
        <span className={s.etiqueta}><i data-medio={m} />{etiquetaMedio(m)}</span>
        {importe === undefined ? "—" : abrir ? abrir(m, importe) : plata(importe)}
      </td>;
    })}
    <td className={s.ultimo}><span className={s.totalFila}>
      {medio && abrir ? abrir(medio, totales.importe) : plata(totales.importe)}
      {!medio && <Distribucion grupo={totales} />}
    </span></td>
  </>;
}

export function CabeceraDetalleViaje({ titulo, total, unidad, importe, cerrar }: {
  titulo: string; total: number; unidad: string; importe: string; cerrar: string;
}) {
  return <div className={s.cabeceraDetalleViaje}>
    <div><h4>{titulo}</h4><span>{cantidad(total, unidad)} · <strong>{importe}</strong></span></div>
    <Link href={cerrar} prefetch={false} scroll={false}>Cerrar detalle</Link>
  </div>;
}
