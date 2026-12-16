import "server-only";
import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { parse, maxBytes } from "./parse";
import { type View, type Book } from "./model";
const paths=()=>({novedades:process.env.SALARY_LOCAL_NOVEDADES,distribucion:process.env.SALARY_LOCAL_DISTRIBUCION,bpn:process.env.SALARY_LOCAL_BPN});
export function hasOriginals(period:string) {
  if (process.env.VERCEL || process.env.SALARY_LOCAL_PERIOD!==period) return false;
  const db=new URL(process.env.DATABASE_URL!);
  return ["localhost","127.0.0.1","[::1]"].includes(db.hostname) && /_(demo|test)$/.test(db.pathname) && Object.values(paths()).every(p=>p && isAbsolute(p));
}
/** Fixed operator-supplied paths, never a path or filename from the request. */
export async function original(period:string,view:View,expected:Book) {
  if (!hasOriginals(period)) return null;
  try {
    const path=paths()[view]!;const f=await open(path,"r");
    try {const stat=await f.stat();if(!stat.isFile() || stat.size>maxBytes)return null;
      const book=await parse(view,period,await f.readFile());return book.hash===expected.hash?book:null;
    } finally {await f.close();}
  }catch{return null;}
}
