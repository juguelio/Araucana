import { describe,it,expect } from "vitest";
import * as X from "xlsx";
import { parse } from "./parse";
import { comparison, type Reference } from "./model";
import { seal, openReference } from "./envelope";
const period="2042-04";
function file(rows:unknown[][],legacy=false,error=false) {const b=X.utils.book_new(),s=X.utils.aoa_to_sheet(rows); if(error)s.F9={t:"e",v:23};X.utils.book_append_sheet(b,s,"Datos");return X.write(b,{type:"buffer",bookType:legacy?"biff8":"xlsx"});}
const dist=()=>file([["Sueldos abril 2042"],[],["Nombre","Sueldo","Descuento","A depositar"],[],["BPN"],["Persona de prueba",120,20,100],[null,null,null,100],["Efectivo"],[null,null,null,null,"Control",1]],false,true);
const bank=()=>file([["CBU destino","CUIT destino","Nombre destino","Importe","Moneda","Referencia","Fecha"],["identificador privado","otro dato","Persona de prueba",95,"ARS","abril2042",52001]],true);
describe("referencias privadas",()=>{
 it("separa controles, conserva errores de origen y contrasta sin corregir",async()=>{const distribucion=await parse("distribucion",period,dist()), bpn=await parse("bpn",period,bank()); const ref={distribucion,bpn,novedades:{hash:"",lines:[]}};
 expect(comparison(ref)).toMatchObject({distribution:10000,bank:9500});expect(comparison(ref).differences).toHaveLength(1);expect(distribucion.lines.at(-1)?.values).toContain("Error en la planilla");expect(JSON.stringify(bpn)).not.toMatch(/identificador privado|otro dato/);});
 it("rechaza tipo, período, límites y columnas incorrectas",async()=>{for(const [view,m,b] of [["distribucion","2042-05",dist()],["bpn",period,dist()],["novedades",period,dist()],["bpn",period,Buffer.alloc(2100000)]] as const)await expect(parse(view,m,b)).rejects.toThrow();});
 it("no acepta un período que sólo aparece dentro de una observación",async()=>{await expect(parse("distribucion",period,file([["Mayo 2042 reemplaza abril 2042"],[],["Nombre","Sueldo","Descuento","A depositar"],["BPN"],["Persona sintética",1,null,1]]))).rejects.toThrow();});
 it("vincula el cifrado al período y detecta alteración",()=>{process.env.PAYROLL_REFERENCE_KEY="ab".repeat(32);try{const r={bpn:{hash:"synthetic",lines:[]}} as unknown as Reference;const enc=seal(period,r);expect(enc).not.toContain("synthetic");expect(openReference(period,enc)).toEqual(r);expect(()=>openReference("2042-05",enc)).toThrow();}finally{delete process.env.PAYROLL_REFERENCE_KEY;}});
});
