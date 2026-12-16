import Link from "next/link";
import { servicios } from "@/lib/accounting/caja-detalle";
import { cobrosPorServicio } from "@/lib/accounting/ingresos-por-servicio";
import type { AccountingIncomeItem } from "@/lib/accounting/types";
import { cantidad, formatearImportes, Icono } from "./caja/presentacion";
import s from "./recorrido.module.css";

export function CobrosPorServicio({ ingresos, mes }: { ingresos: AccountingIncomeItem[]; mes: string }) {
  const grupos = cobrosPorServicio(ingresos);
  return <section className="plain-card admin-section" aria-labelledby="titulo-cobros-servicio">
    <header className="cont-seccion-cabeza"><div><h2 id="titulo-cobros-servicio">Cobros por servicio</h2>
      <p className="muted">Pagos registrados en el mes, excluidas las reservas canceladas.</p></div></header>
    {grupos.size ? <div className={s.tarjetas}>{(Object.keys(servicios) as (keyof typeof servicios)[]).map(id => {
      const grupo = grupos.get(id);
      if (!grupo) return null;
      const query = new URLSearchParams({ month: mes, seccion: "ingresos", servicioIngreso: id, estadoIngreso: "cobrado" });
      return <Link className={s.tarjeta} key={id} href={"/admin/contabilidad?" + query + "#ingresos"}>
        <span className={s.etiqueta}><Icono nombre={id === "cobrosExcursiones" || id === "chapelco" ? "excursiones" : id === "otros" ? "reserva" : id} />{servicios[id]}</span>
        <strong>{[...grupo.monedas].sort(([a], [b]) => a.localeCompare(b)).map(([moneda, n]) =>
          <span key={moneda}>{formatearImportes(moneda)(n)} <small>{moneda}</small></span>)}</strong>
        <span className={s.pie}>{cantidad(grupo.cantidad, "cobro")} <span aria-hidden="true">→</span></span>
      </Link>;
    })}</div> : <p className="muted">Todavía no hay cobros registrados en este mes.</p>}
  </section>;
}
