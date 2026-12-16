import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { TemporalField } from "@/components/temporal/temporal-field";
import { cierreDelMes, estaCerrado } from "@/lib/accounting/cierre";
import { balanceHaberes, canales, monedaValida, periodoValido, rutaHaberes, sinMovimientos } from "@/lib/accounting/haberes";
import { createMonthPeriod } from "@/lib/accounting/period";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { formatearImportes } from "../caja/presentacion";
import { datosDelPeriodo } from "./datos";
import { LoteForm, ReciboForm } from "./formularios";
import s from "./haberes.module.css";

export const metadata = { title: "Liquidación de haberes · Contabilidad" };

export default async function HaberesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await getCurrentAdminOrRedirect();
  const params = await searchParams;
  const hoy = argentinaDateKey();
  const month = typeof params.month === "string" && periodoValido(params.month) ? params.month : hoy.slice(0, 7);
  const currency = typeof params.currency === "string" && monedaValida(params.currency) ? params.currency : "ARS";
  const href = (extra: Record<string, string> = {}) => rutaHaberes + "?" + new URLSearchParams({ month, currency, ...extra });
  const { label } = createMonthPeriod(month);
  const plata = formatearImportes(currency);
  const [{ filas, movimientos, version, borradores }, personas, lotes, cierre] = await Promise.all([
    datosDelPeriodo(prisma, month, currency),
    prisma.employee.findMany({ select: { id: true, name: true, userId: true }, orderBy: { name: "asc" } }),
    prisma.payrollBankBatch.findMany({ where: { period: month, currency }, orderBy: { createdAt: "desc" },
      select: { id: true, accreditationDate: true, reference: true, settlements: { select: { bpnCents: true } } } }),
    cierreDelMes(month)
  ]);
  const cerrado = estaCerrado(cierre);
  const persona = personas.find(p => p.id === params.persona);
  const recibo = persona && filas.find(f => f.employeeId === persona.id);
  const anterior = persona && !recibo ? await prisma.payrollSettlement.findFirst({
    where: { employeeId: persona.id, period: { lt: month }, currency, bpnCents: { gt: 0 } }, orderBy: { period: "desc" },
    select: { cbu: true, cuit: true, destinationName: true }
  }) : null;
  const revisar = borradores.filter(f => f.problema);
  const nuevas = borradores.filter(f => f.bpnCents > 0);
  const medios = Object.entries(canales) as [keyof typeof canales, string][];
  return <AdminShell role={actor.role} eyebrow="Contabilidad · Sueldos" title="Liquidación de haberes"
    action={<div className="inline-actions"><Link className="ghost-button" href={"/admin/contabilidad/referencias?month=" + month}>Planillas mensuales</Link><Link className="ghost-button" href={"/admin/contabilidad?seccion=sueldos&month=" + month}>Volver a Sueldos</Link></div>}>
    <div className={s.cierre}>
      <section className={s.bloque}><div className={s.barra}><div><h2>{label}</h2>
        <p>{filas.length} recibos cargados · {cerrado ? "Mes cerrado" : revisar.length ? revisar.length + " para revisar" : "Mes abierto"}</p></div>
        <form className={s.filtros} method="get"><TemporalField kind="month" label="Mes salarial" name="month" defaultValue={month} required />
          <label>Moneda<select name="currency" defaultValue={currency}><option>ARS</option><option>USD</option></select></label>
          <button className="ghost-button">Ver período</button></form></div>
        <dl className={s.totales}>{medios.map(([k, medio]) => <div key={k}><dt>{medio}</dt><dd>{plata(filas.reduce((a, f) => a + f[k], 0))}</dd></div>)}</dl>
      </section>
      {!cerrado && <section className={s.bloque} id="recibo"><h2>Cargar o revisar un recibo</h2>
        <form className={s.filtros} method="get" action={rutaHaberes + "#recibo"}>
          <input type="hidden" name="month" value={month} /><input type="hidden" name="currency" value={currency} />
          <label><span id="persona-recibo">Persona</span><select aria-labelledby="persona-recibo" name="persona" required defaultValue={persona?.id ?? ""}><option value="" disabled>Elegí del personal</option>
            {personas.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <button className="ghost-button">Abrir recibo</button><Link href="/admin/usuarios/personal">Ver personal</Link>
        </form>
        {persona && (recibo?.batchId ? <p>Este recibo ya está incluido en un archivo BPN. <a href="#archivos">Ver archivo</a></p> :
          <ReciboForm key={[persona.id, month, currency, recibo?.revision].join("/")} month={month} currency={currency} employeeId={persona.id}
            nombre={persona.name} actual={movimientos.get(persona.userId ?? "") ?? sinMovimientos} previo={recibo}
            destino={recibo ?? anterior ?? { destinationName: persona.name, cbu: "", cuit: "" }} />)}
      </section>}
      <section className={s.bloque} id="distribucion"><h2>Distribución por persona</h2>
        {params.guardado && filas.some(f => f.employeeId === params.guardado) && <p role="status">Recibo guardado.</p>}
        {filas.length === 0 ? <p>Elegí una persona para cargar el primer recibo de {label.toLowerCase()}.</p> :
          <ul className={s.lista}>{[...filas].sort((a,b) => Number(Boolean(b.problema)) - Number(Boolean(a.problema)) || a.employee.name.localeCompare(b.employee.name, "es")).map(f => {
            const { diferencia } = balanceHaberes(f);
            return <li className={s.fila} key={f.id}><div><strong>{f.employee.name}</strong>
              <p>{medios.filter(([k]) => f[k]).map(([k, medio]) => medio + " " + plata(f[k])).join(" · ") || "Sin distribución"}</p>
              {f.problema && <p className={s.aviso}>{f.problema} {diferencia !== 0 && "Diferencia " + plata(Math.abs(diferencia))}</p>}</div>
              {f.batchId ? <a href={rutaHaberes + "/bpn?id=" + f.batchId}>Ver archivo BPN</a> :
                !cerrado && <Link className="ghost-button" href={href({ persona: f.employeeId }) + "#recibo"}>{f.problema ? "Revisar" : "Editar recibo"}</Link>}</li>;
          })}</ul>}
      </section>
      <section className={s.bloque} id="archivos"><h2>Acreditación BPN</h2>
        <p>{nuevas.length} acreditaciones nuevas · {plata(nuevas.reduce((a, f) => a + f.bpnCents, 0))}</p>
        {!cerrado && (revisar.length ? <Link href={href({ persona: revisar[0].employeeId }) + "#recibo"}>Revisar {revisar[0].employee.name} antes de exportar</Link> :
          nuevas.length > 0 && <LoteForm month={month} currency={currency} version={version} referencia={label.replace(" ", "")}
            min={new Date(Date.parse(hoy + "T00:00:00Z") + 86400000).toISOString().slice(0, 10)} />)}
        {lotes.length > 0 && <ul className={s.lista}>{lotes.map(l => <li key={l.id} className={s.fila}><div><strong>{l.reference} · Exportado</strong>
          <p>Acreditación prevista {l.accreditationDate.toISOString().slice(0, 10).split("-").reverse().join("/")} · {l.settlements.length} personas · {plata(l.settlements.reduce((a, f) => a + f.bpnCents, 0))}</p></div>
          <a className="button" href={rutaHaberes + "/bpn?id=" + l.id} download>Descargar .xls</a></li>)}</ul>}
      </section>
    </div>
  </AdminShell>;
}
