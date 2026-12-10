import type { Grupo } from "./cartel";

export type DistribucionCartel = { hojas: string[][]; excluidos: string[] };
export type NombreCartel = { id: string; texto: string; privado: boolean };

export function nombresDelCartel(grupos: Grupo[]): NombreCartel[] {
  return grupos.flatMap((grupo, i) => grupo.nombres.map((texto, j) => ({
    id: grupo.ids?.[j] ?? `${i}-${j}`, texto, privado: Boolean(grupo.privado)
  })));
}

/** Conservar sólo identificadores válidos y evitar que un pasajero quede repetido entre hojas. */
export function normalizarDistribucion(valor: unknown): DistribucionCartel | null {
  if (!valor || typeof valor !== "object" || !("hojas" in valor) || !Array.isArray(valor.hojas)) return null;
  const usados = new Set<string>();
  const unicos = (lista: unknown) => Array.isArray(lista) ? lista.filter((id): id is string => {
    if (typeof id !== "string" || !id || usados.has(id)) return false;
    usados.add(id);
    return true;
  }) : [];
  const hojas = valor.hojas.map(unicos).filter(ids => ids.length);
  const excluidos = unicos("excluidos" in valor ? valor.excluidos : []);
  return { hojas, excluidos };
}

export function asignarNombre(hojas: string[][], excluidos: string[], id: string, destino: number | "nueva" | "excluir"): DistribucionCartel {
  if (typeof destino === "number" && (!Number.isInteger(destino) || !hojas[destino])) return { hojas, excluidos };
  const nuevas = hojas.map(hoja => hoja.filter(nombre => nombre !== id));
  if (destino === "nueva") nuevas.push([id]);
  else if (typeof destino === "number") nuevas[destino].push(id);
  return {
    hojas: nuevas.filter(hoja => hoja.length),
    excluidos: [...excluidos.filter(nombre => nombre !== id), ...(destino === "excluir" ? [id] : [])]
  };
}

type Lote = { personas: NombreCartel[]; total?: number; enUnaHoja?: boolean };

/** Respetar las hojas elegidas. Los pasajeros agregados después aparecen al final. */
export function lotesDelCartel(grupos: Grupo[], porReserva: boolean, distribucion: DistribucionCartel | null): Lote[] {
  const personas = nombresDelCartel(grupos);
  if (distribucion) {
    const porId = new Map(personas.map(persona => [persona.id, persona]));
    const usados = new Set(distribucion.excluidos);
    const acompanantes = new Map<string, number>();
    let inicio = 0;
    for (const grupo of grupos) {
      if (grupo.nombres.length) acompanantes.set(personas[inicio].id, Math.max(0, grupo.total - grupo.nombres.length));
      inicio += grupo.nombres.length;
    }
    const lotes: Lote[] = [];
    for (const ids of distribucion.hojas) {
      const incluidos = ids.flatMap(id => {
        const persona = porId.get(id);
        if (!persona || usados.has(id)) return [];
        usados.add(id);
        return [persona];
      });
      if (incluidos.length) lotes.push({
        personas: incluidos,
        total: incluidos.length + incluidos.reduce((sum, persona) => sum + (acompanantes.get(persona.id) ?? 0), 0),
        enUnaHoja: true
      });
    }
    inicio = 0;
    const nuevos = grupos.map(grupo => {
      const lista = personas.slice(inicio, inicio + grupo.nombres.length).filter(persona => !usados.has(persona.id));
      inicio += grupo.nombres.length;
      return {
        nombres: lista.map(p => p.texto), ids: lista.map(p => p.id), privado: grupo.privado,
        total: lista.length + lista.reduce((sum, p) => sum + (acompanantes.get(p.id) ?? 0), 0)
      };
    });
    return [...lotes, ...lotesDelCartel(nuevos, porReserva, null)];
  }

  const lotes: Lote[] = [];
  let compartido: Lote | undefined;
  let inicio = 0;
  for (const grupo of grupos) {
    const lista = personas.slice(inicio, inicio + grupo.nombres.length);
    inicio += grupo.nombres.length;
    if (!lista.length) continue;
    if (porReserva || grupo.privado) lotes.push({ personas: lista, total: grupo.total });
    else {
      if (!compartido) { compartido = { personas: [] }; lotes.push(compartido); }
      compartido.personas.push(...lista);
    }
  }
  return lotes;
}
