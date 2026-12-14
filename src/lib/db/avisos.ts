import postgres from "postgres";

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
function canal(nombre: string) {
  const receptores = new Set<Receptor>();
  let conexion: ReturnType<typeof conectar> | undefined;
  let inicio: Promise<unknown> | undefined;

  return async function escuchar(recibir: Receptor) {
    if (!inicio) {
      const sql = conectar();
      conexion = sql;
      let conectado = false;
      inicio = sql.listen(nombre, id => {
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
  };
}

export const escucharOrden = canal("orden_aeropuerto");
export const escucharPanel = canal("panel_avisos");
