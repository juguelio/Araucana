import { productImportEnabled } from "@/lib/accounting/referencias/product-import";
import {readWorking} from "@/lib/accounting/referencias/working-store";
import {channels,fields,summary} from "@/lib/accounting/referencias/working";
import {cierreDelMes,estaCerrado} from "@/lib/accounting/cierre";
import {Editor,Precarga} from "./editor";
import { Carga } from "./carga";
import { AdminShell } from "@/components/admin-shell";
import { TemporalField } from "@/components/temporal/temporal-field";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { hasOriginals, original } from "@/lib/accounting/referencias/local-original";
import { openReference } from "@/lib/accounting/referencias/envelope";
import { views, titles, prefix, amount, comparison, type View } from "@/lib/accounting/referencias/model";
import { periodoValido } from "@/lib/accounting/haberes";
import { createMonthPeriod } from "@/lib/accounting/period";
import ui from "./referencias.module.css";
import s from "../haberes/haberes.module.css";
export const metadata={title:"Planillas mensuales · Sueldos"};
export const dynamic="force-dynamic";
const ars=(n:number)=>new Intl.NumberFormat("es-AR",{style:"currency",currency:"ARS"}).format(n/100);
export default async function Page({searchParams}:{searchParams:Promise<{month?:string;area?:string;vista?:string;fila?:string;original?:string;persona?:string;guardado?:string}>}) {
  const actor=await getCurrentAdminOrRedirect(); const q=await searchParams;
  const months=(await prisma.appSetting.findMany({where:{key:{startsWith:prefix}},select:{key:true},orderBy:{key:"desc"}})).map(x=>x.key.slice(prefix.length)).filter(periodoValido);
  const month=q.month && periodoValido(q.month)?q.month:months[0];
  const view=views.includes(q.vista as View)?q.vista as View:"novedades";
  const area = q.area === "nomina" ? "nomina" : q.area === "fuentes" || (!q.area && q.vista) ? "fuentes" : "trabajo";
  const enlace = (m: string, destino: string, v: View = view) => {
    const query = new URLSearchParams({ month: m, area: destino });
    if (destino === "fuentes") query.set("vista", v);
    if (m === month && q.persona) query.set("persona", q.persona);
    return "?" + query;
  };
  const href = (m: string, v: View) => enlace(m, "fuentes", v);
  const record=month && await prisma.appSetting.findUnique({where:{key:prefix+month}});
  const ref=record ? openReference(month,record.value):null;
  const operation=ref?await readWorking(prisma,month,ref):null;
  const working=operation?.working;const totals=working&&summary(working);
  const closed=working&&estaCerrado(await cierreDelMes(month));
  const batches=working && area === "nomina" ?await prisma.payrollBankBatch.findMany({where:{period:month,currency:"ARS"},select:{id:true,accreditationDate:true},orderBy:{accreditationDate:"desc"}}):[];
  const personBySource=new Map(working?.people.flatMap(p=>p.sources.map(x=>[`${x.view}:${x.row}`,p.id] as const)));
  const canReveal=Boolean(ref && hasOriginals(month));
  const revealed=ref && area === "fuentes" && q.original==="1" && canReveal ? await original(month,view,ref[view]):null;
  const book=revealed ?? ref?.[view]; const check=ref && comparison(ref);
  const lines=book?.lines ?? []; const groups=[...new Set(lines.map(l=>l.group))];
  return <AdminShell role={actor.role} eyebrow="Contabilidad · Sueldos" title="Planillas mensuales" action={<a className="ghost-button" href={`/admin/contabilidad?seccion=sueldos${month?"&month="+month:""}`}>Volver a Sueldos</a>}><div className={s.cierre}>
    <section className={ui.periodo}><div><h2>{month ? createMonthPeriod(month).label : "Planillas del personal"}</h2>
      {working && <p>{working.people.length} personas · Revisión {working.revision} · {closed ? "Mes cerrado" : "Mes abierto"}</p>}</div>
      <form method="get" className={s.filtros}><input type="hidden" name="area" value={area}/><input type="hidden" name="vista" value={view}/>
        <TemporalField key={month} kind="month" label="Mes salarial" name="month" defaultValue={month} required/><button className="ghost-button">Ver mes</button></form>
      {months.length > 0 && <details className={ui.periodos}><summary>Períodos con planillas ({months.length})</summary>
        <div>{months.map(m => <a key={m} aria-current={m === month ? "date" : undefined} href={enlace(m,area)}>{createMonthPeriod(m).label}</a>)}</div>
      </details>}
    </section>
    {working && <nav aria-label="Vistas de la planilla" className={ui.vistas}>
      <a aria-current={area === "trabajo" ? "page" : undefined} href={enlace(month,"trabajo")}>Planilla de trabajo</a>
      <a aria-current={area === "nomina" ? "page" : undefined} href={enlace(month,"nomina")}>Control y nómina BPN{Boolean(totals?.pending) && <small>{totals?.pending} sin importe</small>}</a>
      <a aria-current={area === "fuentes" ? "page" : undefined} href={enlace(month,"fuentes")}>Fuentes originales</a>
    </nav>}
    {working && area === "trabajo" && <section className={s.bloque} id="operacion"><h2>Planilla de trabajo</h2>
    {q.guardado==="1"&&<p role="status">Copia guardada.</p>}
    {!closed&&!working.revision&&<Precarga month={month}/>}
    <Editor key={[month,working.revision,q.persona].join(":")} people={working.people} selected={q.persona??""} month={month} revision={working.revision} closed={Boolean(closed)}/>
    </section>}
    {working && totals && check && area === "nomina" && <>
      <section className={s.bloque}><h2>Distribución por canal</h2>
        <dl className={s.totales}>{channels.map(k => <div key={k}><dt>{fields[k]}</dt><dd>{ars(totals.totals[k])}</dd>
          <small>{working.people.filter(p => p.values[k] !== null).length} filas con importe</small></div>)}
          <div><dt>Total distribuido informado</dt><dd>{ars(totals.total)}</dd></div></dl>
      </section>
      <div className={ui.salidas}>
        <section className={s.bloque}><h2>Nómina interna · PDF</h2>
          <p>{totals.rows.length} filas positivas · {totals.pending} {totals.pending === 1 ? "destino sin importe" : "destinos sin importe"} · Total BPN {ars(totals.totals.bpn)}</p>
          {totals.pending > 0 && <div className={ui.revision}><strong>El total del PDF es parcial</strong><ul>
            {working.people.filter(p => p.bank && p.values.bpn === null).map(p => <li key={p.id}>
              <a href={`?month=${month}&persona=${encodeURIComponent(p.id)}#operacion`}>{closed ? "Ver destino" : "Completar importe"}: {p.name}</a></li>)}
          </ul></div>}
          <details><summary>Ver filas del PDF</summary><ul>{totals.rows.map(p => <li key={p.id}>{p.name} · {ars(p.values.bpn!)}</li>)}</ul></details>
          {totals.rows.length ? <a className="button" href={`./referencias/nomina?month=${month}&rev=${working.revision}`} download>Descargar nómina BPN (PDF)</a>
            : <p>Para generar el PDF, cargá al menos un importe BPN positivo.</p>}
        </section>
        <section className={s.bloque}><h2>Acreditación bancaria · Excel</h2>
          <p>Diferencia entre la copia y el archivo original (copia menos archivo): <strong>{ars(totals.totals.bpn - check.bank)}</strong></p>
          <p><a href={href(month,"bpn") + "#contraste"}>Contrastar las filas originales</a></p>
          <p>Para generar el archivo del banco, revisá los recibos, los destinos y la fecha de acreditación en Haberes.</p>
          <a className="ghost-button" href={`/admin/contabilidad/haberes?month=${month}&currency=ARS#archivos`}>Preparar archivo bancario .xls</a>
          {batches.map(b => <p key={b.id}><a href={`/admin/contabilidad/haberes/bpn?id=${b.id}`} download>Descargar .xls de lote existente · {b.accreditationDate.toLocaleDateString("es-AR",{timeZone:"UTC"})}</a></p>)}
        </section>
      </div>
    </>}
    {(!working || area === "fuentes") && <>
    {productImportEnabled() && <Carga key={month} month={month}/>}
    {book && <h2>Fuentes originales · sólo lectura</h2>}
    <nav aria-label="Fuentes del mes" className={s.filtros}>{book && month && views.map(v=><a key={v} className={v===view?"button":"ghost-button"} aria-current={v===view?"page":undefined} href={href(month,v)}>{titles[v]}</a>)}</nav>
    {!book ? <section className={s.bloque}>No hay planillas para este mes. {months.length > 0 && <a href={enlace(months[0],"trabajo")}>Abrir {createMonthPeriod(months[0]).label}</a>}</section> : <>
    <section className={s.bloque}><h2>{titles[view]}</h2><p>{view==="novedades"?"Información enviada al contador. Un neto informado acá no es un recibo emitido.":view==="distribucion"?"Distribución preparada después de recibir los recibos. Los controles del Excel no se suman al detalle.":"Instrucciones de acreditación. El archivo no confirma que el banco haya pagado. No se almacenan CBU ni CUIT de destino."}</p>
    {canReveal && <p>{revealed ? <a href={href(month,view)}>Ocultar nombres originales</a> : <a href={href(month,view)+"&original=1"}>Ver nombres de la fuente privada en esta vista</a>}{q.original==="1" && !revealed && " · No se pudo verificar la fuente original."}</p>}
    <p>{lines.filter(x=>!x.control).length} filas de detalle · {groups.length} grupos</p>
    <small>Importación: {record && record.createdAt.toLocaleDateString("es-AR")} · Fuente SHA-256: {book.hash.slice(0,12)}</small></section>
    {view !== "novedades" && check && <section className={s.bloque} id="contraste"><h2>Contraste BPN</h2>
      <p>Distribución original {ars(check.distribution)} · Archivo original {ars(check.bank)} · Diferencia (archivo menos distribución) <strong>{ars(check.bank-check.distribution)}</strong></p>
      <details><summary>{check.differences.length} nombres para revisar</summary>
        <p>Las coincidencias se verifican por nombre completo. Abrí la fila para revisar el importe y su origen.</p>
        <ul className={ui.diferencias}>{check.differences.map(([dist,bank]) => {
          const nombre = (dist[0] ?? bank[0]).name;
          return <li key={nombre}><strong>{nombre}</strong>
            <div>{dist.map(line => <a key={line.row} href={href(month,"distribucion") + "#fila-" + line.row}>Distribución · fila {line.row} · {ars(amount(line))}</a>)}
              {!dist.length && <span>Sin coincidencia en distribución</span>}</div>
            <div>{bank.map(line => <a key={line.row} href={href(month,"bpn") + "#fila-" + line.row}>Archivo BPN · fila {line.row} · {ars(amount(line))}</a>)}
              {!bank.length && <span>Sin coincidencia en el archivo</span>}</div></li>;
        })}</ul></details></section>}
    {groups.map(g=>{ const rows=lines.filter(x=>x.group===g); const cols=view==="bpn"?["Importe","Acreditación prevista"]:g==="Efectivo"?["Sueldo","Francos","A cuenta","Desc. adelanto","A pagar","","Total sueldo"]:["Sueldo","Desc. adelanto","A depositar"];
    return <section key={g} className={s.bloque}><h2>{g}</h2><p>{rows.filter(x=>!x.control).length} filas{view!=="novedades" && ` · ${ars(rows.filter(x=>!x.control).reduce((n,x)=>n+amount(x),0))}`}</p><div className={ui.table}><table><thead><tr><th>Fila</th><th>Persona / control</th>{view==="novedades"?<th>Novedad</th>:cols.map((c,i)=>c&&<th key={i}>{c}</th>)}</tr></thead><tbody>{rows.map(l=><tr key={l.row} data-control={Boolean(l.control)} id={"fila-"+l.row}><td>{l.row}</td><th scope="row">{l.control?"Control · ":""}{l.name}{working && !l.control && personBySource.has(`${view}:${l.row}`) && <small> · <a href={`?month=${month}&persona=${personBySource.get(`${view}:${l.row}`)}#operacion`}>{closed ? "Ver copia" : "Editar copia"}</a></small>}{l.annotation && <details><summary>Nota de origen</summary>{l.annotation}</details>}</th>{view==="novedades"?<td>{q.fila===String(l.row)?<>{l.values.join(" · ")} <a href={href(month,view)+"#fila-"+l.row}>Ocultar</a></>:<a href={href(month,view)+(revealed?"&original=1":"")+"&fila="+l.row+"#fila-"+l.row}>Ver novedad</a>}</td>:cols.map((c,i)=>c&&<td key={i}>{typeof l.values[i]==="number"?ars(l.values[i] as number):l.values[i]??"—"}</td>)}</tr>)}</tbody></table></div></section>})}</>}
    </>}
  </div></AdminShell>;
}