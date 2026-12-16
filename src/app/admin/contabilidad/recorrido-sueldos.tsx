import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { prefix } from "@/lib/accounting/referencias/model";
import { cantidad, Icono } from "./caja/presentacion";
import s from "./recorrido.module.css";

export async function RecorridoSueldos({ mes }: { mes: string }) {
  const [fuente, recibos, lotes] = await Promise.all([
    prisma.appSetting.findUnique({ where: { key: prefix + mes }, select: { key: true } }),
    prisma.payrollSettlement.groupBy({ by: ["currency"], where: { period: mes }, _count: true, orderBy: { currency: "asc" } }),
    prisma.payrollBankBatch.groupBy({ by: ["currency"], where: { period: mes }, _count: true, orderBy: { currency: "asc" } })
  ]);
  const planillas = "/admin/contabilidad/referencias?month=" + mes;
  const haberes = "/admin/contabilidad/haberes?month=" + mes;
  return <nav className={s.tarjetas} aria-label="Trabajo mensual de sueldos">
    <Link className={s.tarjeta} href={planillas}><span className={s.etiqueta}><Icono nombre="detalle" />Planillas mensuales</span>
      <strong>{fuente ? "Abrir planilla de trabajo" : "Consultar planillas"}</strong>
      <span className={s.pie}>{fuente ? "Novedades y distribución por persona" : "Sin fuentes cargadas en el mes"} →</span></Link>
    <Link className={s.tarjeta} href={haberes + "&currency=" + (recibos[0]?.currency ?? "ARS")}><span className={s.etiqueta}><Icono nombre="persona" />Haberes</span>
      <strong>Preparar liquidación y archivo BPN</strong>
      <span className={s.pie}>{cantidad(recibos.reduce((n, r) => n + r._count, 0), "recibo cargado", "recibos cargados")} →</span></Link>
    {fuente && <Link className={s.tarjeta} href={planillas + "&area=nomina"}><span className={s.etiqueta}><Icono nombre="consulta" />Control del mes</span>
      <strong>Revisar nómina BPN</strong><span className={s.pie}>Importes pendientes y PDF interno →</span></Link>}
    {lotes.map(l => <Link key={l.currency} className={s.tarjeta} href={haberes + "&currency=" + l.currency + "#archivos"}>
      <span className={s.etiqueta}><Icono nombre="listo" />Archivos bancarios · {l.currency}</span>
      <strong>{cantidad(l._count, "lote exportado", "lotes exportados")}</strong><span className={s.pie}>Ver y descargar Excel →</span>
    </Link>)}
  </nav>;
}
