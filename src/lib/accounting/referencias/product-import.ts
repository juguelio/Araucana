import { createHmac, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { openReference, seal } from "./envelope";
import { comparison, prefix, views, type Reference } from "./model";
import { maxBytes, parse } from "./parse";
import { workFacts } from "./demo";

const ttl = 10 * 60_000;
const limit = 3 * 1024 * 1024; // leaves room for multipart overhead on hosted requests
const same = (a: Reference, b: Reference) => views.every(v => a[v].hash === b[v].hash);
export function productImportEnabled() {
  return process.env.PAYROLL_REFERENCE_IMPORT_ENABLED === "true" && /^[0-9a-f]{64}$/i.test(process.env.PAYROLL_REFERENCE_KEY ?? "");
}
export type ImportResult = { kind: "error" | "existing" | "saved"; message: string; month?: string } |
  { kind: "preview"; month: string; token: string; counts: number[]; delta: number; review: number };
function signature(actor: string, month: string, ref: Reference, expires: number) {
  const key = Buffer.from(process.env.PAYROLL_REFERENCE_KEY!, "hex");
  return createHmac("sha256", key).update(JSON.stringify(["salary-reference:confirm:v1", actor, month, expires, ...views.map(v => ref[v].hash)])).digest("hex");
}
export async function runImport(db: Pick<PrismaClient,"appSetting">, actor: string, data: FormData, mode: "preview" | "confirm", now = Date.now()): Promise<ImportResult> {
  const error = (message: string): ImportResult => ({kind:"error", message});
  if (!productImportEnabled()) return error("La carga privada no está habilitada.");
  const month = data.get("month");
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return error("Seleccioná un mes válido.");
  const token = data.get("token");
  const parts = typeof token === "string" && /^(\d{13})\.([a-f0-9]{64})$/.exec(token);
  if (mode === "confirm" && (!parts || data.get("approved") !== "yes" || +parts[1] <= now || +parts[1] > now + ttl)) return error("Volvé a simular y confirmá dentro de diez minutos.");
  try {
    const files = views.map(v => { const f=data.get(v); if (!(f instanceof File) || data.getAll(v).length !== 1 || !f.size || f.size > maxBytes || !f.name.toLowerCase().endsWith(v === "bpn" ? ".xls" : ".xlsx")) throw Error(); return f; });
    if (files.reduce((n,f)=>n+f.size,0)>limit) return error("Los tres archivos juntos superan los 3 MiB.");
    const ref = {} as Reference;
    for (const [i,v] of views.entries()) ref[v] = await parse(v,month,Buffer.from(await files[i].arrayBuffer()));
    if (mode === "confirm" && (!parts || !timingSafeEqual(Buffer.from(parts[2],"hex"), Buffer.from(signature(actor,month,ref,+parts[1]),"hex")))) return error("La simulación no coincide con esta carga. Volvé a simular.");
    // Keep the name required for consultation, but not free-text personal notes or bank identifiers.
    for (const l of ref.novedades.lines) l.values = [workFacts(l.values.join(" "))];
    for (const l of ref.distribucion.lines) { delete l.annotation; if(l.control && !["total","total bancos","total efectivo","subtotal de la planilla"].includes(l.name.toLowerCase())) l.name="Control auxiliar"; }
    const key = prefix+month;
    const existing = (value:string): ImportResult => same(openReference(month,value),ref)
      ? {kind:"existing",month,message:"Sin cambios: las tres fuentes ya están cargadas."}
      : error("El mes ya contiene otras fuentes. No se reemplazó nada.");
    const saved = await db.appSetting.findUnique({where:{key},select:{value:true}});
    if (saved) return existing(saved.value);
    if (mode === "preview") {
      const check=comparison(ref),expires=now+ttl;
      return {kind:"preview",month,token:`${expires}.${signature(actor,month,ref,expires)}`,counts:views.map(v=>ref[v].lines.filter(l=>!l.control).length),delta:check.bank-check.distribution,review:check.differences.length};
    }
    const inserted = await db.appSetting.createMany({data:[{key,value:seal(month,ref),updatedBy:actor}],skipDuplicates:true});
    const stored=await db.appSetting.findUniqueOrThrow({where:{key},select:{value:true}});
    const checked=existing(stored.value);
    return inserted.count===1 && checked.kind==="existing" ? {kind:"saved",month,message:"Período importado y verificado. No se registraron pagos."} : checked;
  } catch { return error("No se pudo verificar la carga. Revisá que los tres Excel correspondan al formato y mes elegidos y la clave esté configurada. No se reemplazó ningún período."); }
}
