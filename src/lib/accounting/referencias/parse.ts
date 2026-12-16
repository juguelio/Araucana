import { explicitFacts } from "./working";
import * as X from "xlsx";
import JSZip from "jszip";
import { inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { type Book, type Line, type View, norm } from "./model";
const invalid = (): never => { throw new Error("Formato o período no admitido."); };
const text = (v: unknown) => typeof v === "string" && v.length <= 4000 ? v.trim() : invalid();
const clean = (v: string) => v.replace(/\b(?:dni|cuit|cuil|cbu)\s*[:.-]?\s*(?:\d[ .-]?){7,22}\b|\b\d{11,22}\b/gi, "[dato protegido]");
const money = (v: unknown) => v == null ? null : typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e10 ? Math.round(v * 100) : invalid();
export const maxBytes = 2 * 1024 * 1024;
export async function parse(view: View, period: string, bytes: Buffer): Promise<Book> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || bytes.length > maxBytes) invalid();
  let input=bytes;
  if (view === "bpn") { if (bytes.subarray(0,8).toString("hex") !== "d0cf11e0a1b11ae1") invalid(); }
  else {
    if (bytes.readUInt32LE(0) !== 0x04034b50) invalid();
    const entries = Object.values((await JSZip.loadAsync(bytes)).files);
    const size = entries.reduce((n,e) => n + (e.dir ? 0 : (e as unknown as { _data: { uncompressedSize: number } })._data.uncompressedSize),0);
    if (entries.length > 250 || !Number.isFinite(size) || size > 12*1024*1024) invalid();
    // Bound actual inflation, not only the sizes declared in the ZIP directory.
    const safe=new JSZip(); let remaining=12*1024*1024;
    for (const entry of entries) {
      if(entry.dir) continue;
      const meta=(entry as unknown as {_data:{compression:{magic:string},compressedContent:Uint8Array,uncompressedSize:number}})._data;
      if(meta.uncompressedSize>remaining || meta.uncompressedSize<0) invalid();
      const raw=meta.compression.magic === "\x08\x00" ? inflateRawSync(meta.compressedContent,{maxOutputLength:Math.max(1,meta.uncompressedSize)}) :
        meta.compression.magic === "\x00\x00" ? Buffer.from(meta.compressedContent) : invalid();
      if(raw.length!==meta.uncompressedSize) invalid(); remaining-=raw.length; safe.file(entry.name,raw);
    }
    input=await safe.generateAsync({type:"nodebuffer",compression:"STORE"});
  }
  const wb = X.read(input,{type:"buffer", sheetRows:1002,cellFormula:true,cellHTML:false,cellText:false});
  if (!wb.SheetNames.length || wb.SheetNames.length > (view === "bpn" ? 2 : 1)) invalid();
  const sheet = wb.Sheets[wb.SheetNames[0]]; const range = X.utils.decode_range(sheet["!fullref"] || sheet["!ref"] || "A1");
  if (range.e.r >= 1000 || range.e.c >= 64) invalid();
  const rows = X.utils.sheet_to_json<unknown[]>(sheet,{header:1,blankrows:true,range:{s:{r:0,c:0},e:range.e}});
  const month = new Intl.DateTimeFormat("es-AR",{month:"long",timeZone:"UTC"}).format(new Date(period+"-01T00:00:00Z"));
  const monthLabel = (v: unknown) => norm(text(v)).replace(/^(?:sueldos?|haberes|pago de haberes|acreditacion de haberes) +/, "").replaceAll(" ","") === month+period.slice(0,4);
  const lines: Line[] = []; let group = "";
  if (view === "novedades") {
    const d = X.SSF.parse_date_code(Number(rows[0]?.[0]));
    if (!d || d.y !== +period.slice(0,4) || d.m !== +period.slice(5) || !norm(text(rows[2]?.[0])).startsWith("personal")) invalid();
    rows.slice(2).forEach((r,i) => { if (!r.length) return; const name = clean(text(r[0]));
      if (!r.slice(1).some(x=>x != null)) { group = name; return; }
      const notes=r.slice(1).filter(v=>v!=null).map(v=>text(v));
      lines.push({row:i+3,group,name,values:notes.map(clean),facts:explicitFacts(notes.join(" ; "))});
    });
  } else if (view === "distribucion") {
    if (!monthLabel(rows[0]?.[0]) || norm(text(rows[2]?.[0])) !== "nombre" || norm(text(rows[2]?.[3])) !== "a depositar") invalid();
    const channels: Record<string,string> = {bpn:"BPN","banco patagonia":"Banco Patagonia",transferencia:"Transferencia",efectivo:"Efectivo"};
    rows.slice(3).forEach((r,i) => { if (!r.length) return;
      const label = r[0] == null ? "" : clean(text(r[0])); const channel=channels[norm(label)];
      if (channel) {group=channel; return;} if (!group) invalid();
      if (typeof r[1] === "string" && norm(r[1]) === "sueldo") return;
      const cells=Array.from({length:7},(_,j)=>r[j+1]);
      const control = !label || /^total(?: |$)/i.test(label);
      if (!label && !cells.some(x=>typeof x === "number" && x!==0) && !cells.some(x=>typeof x === "string")) return;
      const note = !label && typeof r[4] === "string";
      const values = cells.map((v,j)=>sheet[X.utils.encode_cell({r:i+3,c:j+1})]?.t === "e" ? "Error en la planilla" : note && j===3 ? null : money(v));
      lines.push({row:i+4,group,name:label || (note ? clean(text(r[4])) : "Subtotal de la planilla"),control,values, ...(typeof r[8] === "string" ? {annotation:clean(text(r[8]))} : {})});
    });
  } else {
    if (!["cbu destino","cuit destino","nombre destino","importe","moneda","referencia","fecha"].every((v,i)=>norm(text(rows[0]?.[i])).startsWith(v))) invalid();
    for (const [i,r] of rows.slice(1).entries()) { if (!r.length) continue;
      if (!monthLabel(r[5]) || r[4] !== "ARS" || typeof r[3] !== "number") invalid();
      const d=X.SSF.parse_date_code(Number(r[6])); if (!d) invalid();
      lines.push({row:i+2,group:"BPN archivo",name:clean(text(r[2])),values:[money(r[3]),`${d.d}/${d.m}/${d.y}`]});
    }
  }
  if (!lines.length) invalid(); return { hash:createHash("sha256").update(bytes).digest("hex"),lines };
}
