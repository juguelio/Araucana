export { escucharOrden } from "@/lib/db/avisos";
import { createHmac, timingSafeEqual } from "node:crypto";

export function firmaDeAvisos(ids: string[], vence: number) {
  const secret = process.env.AUTH_JWT_SECRET;
  if (!secret) throw new Error("Falta AUTH_JWT_SECRET");
  return createHmac("sha256", secret).update(JSON.stringify(["avisos-orden", ids, vence])).digest("base64url");
}

export function firmaValida(ids: string[], vence: number, firma: string) {
  if (vence <= Date.now()) return false;
  const esperada = Buffer.from(firmaDeAvisos(ids, vence));
  const recibida = Buffer.from(firma);
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
}
