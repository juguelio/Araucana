import postgres from "postgres";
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

// LISTEN necesita una sesión directa, compartida entre las pantallas de esta instancia.
function conectar() {
  const url = new URL(process.env.DIRECT_URL || process.env.DATABASE_URL!);
  if (url.hostname.endsWith(".neon.tech")) url.hostname = url.hostname.replace("-pooler.", ".");
  for (const key of [...url.searchParams.keys()]) {
    if (key !== "sslmode") url.searchParams.delete(key);
  }
  return postgres(url.href, { max: 1, connect_timeout: 8 });
}

type Receptor = (id: string | null) => void;
const receptores = new Set<Receptor>();
let conexion: ReturnType<typeof conectar> | undefined;
let inicio: Promise<unknown> | undefined;

export async function escucharOrden(recibir: Receptor) {
  if (!inicio) {
    const sql = conectar();
    conexion = sql;
    let conectado = false;
    inicio = sql.listen("orden_aeropuerto", id => {
      for (const receptor of receptores) receptor(id);
    }, () => {
      if (conectado) for (const receptor of receptores) receptor(null);
      conectado = true;
    }).catch(error => {
      inicio = undefined;
      conexion = undefined;
      void sql.end({ timeout: 1 });
      throw error;
    });
  }
  await inicio;
  receptores.add(recibir);
  return () => {
    receptores.delete(recibir);
    if (!receptores.size) {
      void conexion?.end({ timeout: 1 });
      conexion = undefined;
      inicio = undefined;
    }
  };
}
