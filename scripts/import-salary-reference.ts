// Offline import: no upload route, raw file storage, financial writes or body logging.
import { PrismaClient } from "@prisma/client";
import { open } from "node:fs/promises";
import { extname } from "node:path";
import { userInfo } from "node:os";
import { parse, maxBytes } from "../src/lib/accounting/referencias/parse";
import { minimizeDemo } from "../src/lib/accounting/referencias/demo";
import { seal, openReference } from "../src/lib/accounting/referencias/envelope";
import { prefix, views, type Reference } from "../src/lib/accounting/referencias/model";
async function main() {
  const [period,...paths]=process.argv.slice(2);
  const url=new URL(process.env.DATABASE_URL ?? "");
  if (process.env.VERCEL || !["127.0.0.1","localhost","[::1]"].includes(url.hostname) || !/^\/[a-z0-9_]+_(demo|test)$/.test(url.pathname) || url.search || paths.length!==3) throw Error();
  const ref={} as Reference;
  for (const [i,view] of views.entries()) {
    if (extname(paths[i]).toLowerCase() !== (view==="bpn"?".xls":".xlsx")) throw Error();
    const fd=await open(paths[i],"r"); try { const stat=await fd.stat(); if(!stat.isFile() || stat.size>maxBytes) throw Error(); ref[view]=await parse(view,period,await fd.readFile()); } finally { await fd.close(); }
  }
  if (process.env.PAYROLL_REFERENCE_MINIMIZE === "1") minimizeDemo(ref);
  const db=new PrismaClient({datasourceUrl:url.href,log:[]}); try {
    const [target]=await db.$queryRaw<{db:string,local:boolean}[]>`select current_database() as db, inet_server_addr() in ('127.0.0.1'::inet,'::1'::inet) as local`;
    if (!target.local || '/'+target.db!==url.pathname) throw Error();
    const key=prefix+period;
    const {count}=await db.appSetting.createMany({data:[{key,value:seal(period,ref),updatedBy:"import-local:"+userInfo().username}],skipDuplicates:true});
    const saved=openReference(period,(await db.appSetting.findUniqueOrThrow({where:{key}})).value);
    if (!views.every(v=>saved[v].hash===ref[v].hash)) throw Error();
    console.log(count?"Período importado y verificado.":"Sin cambios: las tres fuentes ya estaban importadas.");
  } finally {await db.$disconnect();}
}
main().catch(()=>{console.error("Importación rechazada. Revisá destino local, clave, período, límites, formato y si el mes ya tiene otras fuentes.");process.exitCode=1;});
