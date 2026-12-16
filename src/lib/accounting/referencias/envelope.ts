import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { type Reference, prefix } from "./model";
function key() { const k=process.env.PAYROLL_REFERENCE_KEY; if (!k || !/^[a-f0-9]{64}$/i.test(k)) throw new Error("Falta la clave privada de consulta."); return Buffer.from(k,"hex"); }
export function seal(period: string, ref: Reference) {
  const iv=randomBytes(12), cipher=createCipheriv("aes-256-gcm",key(),iv);
  cipher.setAAD(Buffer.from(prefix+period)); const payload=Buffer.concat([cipher.update(JSON.stringify(ref),"utf8"),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),payload]).toString("base64");
}
export function openReference(period: string, value: string): Reference {
  const b=Buffer.from(value,"base64"), decipher=createDecipheriv("aes-256-gcm",key(),b.subarray(0,12));
  decipher.setAAD(Buffer.from(prefix+period)); decipher.setAuthTag(b.subarray(12,28));
  return JSON.parse(Buffer.concat([decipher.update(b.subarray(28)),decipher.final()]).toString());
}
