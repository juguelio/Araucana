"use client";
import { useState, useTransition } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import { views, titles } from "@/lib/accounting/referencias/model";
import type { ImportResult } from "@/lib/accounting/referencias/product-import";
import { simular, confirmar } from "./acciones";
import s from "../haberes/haberes.module.css";
export function Carga({month}:{month?:string}) {
  const [result,setResult]=useState<ImportResult|null>(null);
  const [pending,start]=useTransition();
  return <details className={s.bloque}><summary>Importar tres planillas de referencia</summary>
    <p>Primero simulá. Sólo al confirmar se guarda el mes. No se crean recibos, egresos ni lotes. Hasta 2 MiB por archivo y 3 MiB en conjunto.</p>
    <form onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);const preview=result?.kind==="preview" ? result:null;
      if(preview)data.set("token",preview.token);
      start(async()=>{try{setResult(await (preview?confirmar:simular)(data));}catch{setResult({kind:"error",message:"No se recibió la respuesta. Volvé a simular para verificar el estado del mes."});}});
    }}><fieldset disabled={pending} className={s.editor}>
      <TemporalField kind="month" name="month" label="Período a importar" defaultValue={month} onValueChange={()=>setResult(null)} required/>
      {views.map(v=><label key={v}>{titles[v]} <input name={v} type="file" accept={v==="bpn"?".xls":".xlsx"} required onChange={()=>setResult(null)}/></label>)}
      {result?.kind==="preview" && <div role="status"><h3>Simulación · {result.month}</h3><ul>{views.map((v,i)=><li key={v}>{titles[v]}: {result.counts[i]} filas de detalle</li>)}</ul>
        <p>Diferencia BPN (archivo menos distribución): {new Intl.NumberFormat("es-AR",{style:"currency",currency:"ARS"}).format(result.delta/100)} · {result.review} nombres para revisar. No se guardó nada.</p>
        <label><input type="checkbox" name="approved" value="yes" required/> Confirmo importar estas tres fuentes como consulta de este mes.</label></div>}
      <button className="button" type="submit">{pending?"Verificando…":result?.kind==="preview"?"Confirmar importación":"Simular importación"}</button>
      {result && result.kind!=="preview" && <p role="status">{result.message} {result.month && <a href={"?month="+result.month}>Abrir mes importado</a>}</p>}
    </fieldset></form></details>;
}
