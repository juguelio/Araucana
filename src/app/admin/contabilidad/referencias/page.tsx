import { productImportEnabled } from "@/lib/accounting/referencias/product-import";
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
export default async function Page({searchParams}:{searchParams:Promise<{month?:string;vista?:string;fila?:string;original?:string}>}) {
  const actor=await getCurrentAdminOrRedirect(); const q=await searchParams;
  const months=(await prisma.appSetting.findMany({where:{key:{startsWith:prefix}},select:{key:true},orderBy:{key:"desc"}})).map(x=>x.key.slice(prefix.length)).filter(periodoValido);
  const month=q.month && periodoValido(q.month)?q.month:months[0];
  const view=views.includes(q.vista as View)?q.vista as View:"novedades";
  const href=(m:string,v:View)=>`?month=${encodeURIComponent(m)}&vista=${v}`;
  const record=month && await prisma.appSetting.findUnique({where:{key:prefix+month}});
  const ref=record ? openReference(month,record.value):null;
  const canReveal=Boolean(ref && hasOriginals(month));
  const revealed=ref && q.original==="1" && canReveal ? await original(month,view,ref[view]):null;
  const book=revealed ?? ref?.[view]; const check=ref && comparison(ref);
  const lines=book?.lines ?? []; const groups=[...new Set(lines.map(l=>l.group))];
  return <AdminShell role={actor.role} eyebrow="Contabilidad · Sueldos" title="Planillas mensuales" action={<a className="ghost-button" href={`/admin/contabilidad?seccion=sueldos${month?"&month="+month:""}`}>Volver a Sueldos</a>}><div className={s.cierre}>
    <section className={s.bloque}><h2>{month?createMonthPeriod(month).label:"Sin períodos importados"}</h2><p>Consulta de las fuentes originales. No registra pagos ni modifica la liquidación.</p>
    <form method="get" className={s.filtros}><input type="hidden" name="vista" value={view}/><TemporalField kind="month" label="Mes salarial" name="month" defaultValue={month} required/><button className="ghost-button">Ver mes</button></form>
    {months.length>0 && <p>Meses cargados: {months.map(m=><a key={m} href={href(m,view)}> {createMonthPeriod(m).label} </a>)}</p>}</section>
    {productImportEnabled() && <Carga month={month}/>}
    <nav aria-label="Fuentes del mes" className={s.filtros}>{month && views.map(v=><a key={v} className={v===view?"button":"ghost-button"} aria-current={v===view?"page":undefined} href={href(month,v)}>{titles[v]}</a>)}</nav>
    {!book ? <section className={s.bloque}>No hay planillas para este mes.</section> : <>
    <section className={s.bloque}><h2>{titles[view]}</h2><p>{view==="novedades"?"Información enviada al contador. Un neto informado acá no es un recibo emitido.":view==="distribucion"?"Distribución preparada después de recibir los recibos. Los controles del Excel no se suman al detalle.":"Instrucciones de acreditación. El archivo no confirma que el banco haya pagado. No se almacenan CBU ni CUIT de destino."}</p>
    {canReveal && <p>{revealed ? <a href={href(month,view)}>Ocultar nombres originales</a> : <a href={href(month,view)+"&original=1"}>Ver nombres de la fuente privada en esta vista</a>}{q.original==="1" && !revealed && " · No se pudo verificar la fuente original."}</p>}
    <p>{lines.filter(x=>!x.control).length} filas de detalle · {groups.length} grupos</p>
    <small>Importación: {record && record.createdAt.toLocaleDateString("es-AR")} · Fuente SHA-256: {book.hash.slice(0,12)}</small></section>
    {view!=="novedades" && check && <section className={s.bloque}><h2>Contraste BPN</h2><p>Distribución {ars(check.distribution)} · Archivo {ars(check.bank)} · Diferencia (archivo menos distribución): <strong>{ars(check.bank-check.distribution)}</strong></p><details><summary>{check.differences.length} nombres para revisar</summary><p>Comparación por nombre completo normalizado. No se vinculan nombres parciales ni montos coincidentes.</p><ul>{check.differences.map(([a,b],i)=><li key={i}>{(a[0]??b[0]).name} · Distribución: {a.map(l=>ars(amount(l))).join(", ")||"sin coincidencia"} · Archivo: {b.map(l=>ars(amount(l))).join(", ")||"sin coincidencia"}</li>)}</ul></details></section>}
    {groups.map(g=>{ const rows=lines.filter(x=>x.group===g); const cols=view==="bpn"?["Importe","Acreditación prevista"]:g==="Efectivo"?["Sueldo","Francos","A cuenta","Desc. adelanto","A pagar","","Total sueldo"]:["Sueldo","Desc. adelanto","A depositar"];
    return <section key={g} className={s.bloque}><h2>{g}</h2><p>{rows.filter(x=>!x.control).length} filas{view!=="novedades" && ` · ${ars(rows.filter(x=>!x.control).reduce((n,x)=>n+amount(x),0))}`}</p><div className={ui.table}><table><thead><tr><th>Fila</th><th>Persona / control</th>{view==="novedades"?<th>Novedad</th>:cols.map((c,i)=>c&&<th key={i}>{c}</th>)}</tr></thead><tbody>{rows.map(l=><tr key={l.row} data-control={Boolean(l.control)} id={"fila-"+l.row}><td>{l.row}</td><th scope="row">{l.control?"Control · ":""}{l.name}{l.annotation && <details><summary>Nota de origen</summary>{l.annotation}</details>}</th>{view==="novedades"?<td>{q.fila===String(l.row)?<>{l.values.join(" · ")} <a href={href(month,view)}>Ocultar</a></>:<a href={href(month,view)+(revealed?"&original=1":"")+"&fila="+l.row+"#fila-"+l.row}>Ver novedad</a>}</td>:cols.map((c,i)=>c&&<td key={i}>{typeof l.values[i]==="number"?ars(l.values[i] as number):l.values[i]??"—"}</td>)}</tr>)}</tbody></table></div></section>})}</>}
  </div></AdminShell>;
}