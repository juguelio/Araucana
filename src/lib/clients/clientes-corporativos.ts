/**
 * Clientes corporativos (4-dic): cuánto genera cada empresa, agencia o institución que contrata
 * viajes especiales.
 *
 * Cada viaje especial ya guarda lo contable: el total acordado, las señas y pagos, si va a cuenta
 * corriente, la factura. Lo que faltaba era juntarlo por cliente. Paso 1: el viaje se une con la ficha
 * de Clientes por el nombre (sin acentos, mayúsculas ni espacios de más). Paso 2, aparte: un vínculo
 * firme en la base, para que un cambio de nombre no deje viajes sueltos.
 *
 * Puro: recibe viajes y fichas ya leídos. Los importes son en centavos y nunca se suman monedas
 * distintas.
 */
import { tripPaymentTotals, type PaymentInput } from "@/lib/special-trips/data";

/** «ATEN », «Aten» y «ATÉN» son el mismo cliente. */
export const claveDeCliente = (nombre: string) =>
  nombre.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase().replace(/\s+/g, " ");

export type ViajeContable = {
  id: string;
  client: string;
  serviceDate: Date;
  status: string;
  billingMode: string;
  currency: string;
  totalCents: number | null;
  payments: unknown;
  invoice: string | null;
};

export type PlataDelViaje = {
  /** Lo acordado. null = importe por confirmar (todavía no se sabe cuánto se le cobra). */
  facturado: number | null;
  cobrado: number;
  /** Lo que falta cobrar; null si no hay importe acordado. */
  saldo: number | null;
  /** Cancelado o incluido en otro servicio: se lista, pero no suma plata. */
  noSuma: boolean;
};

const pagos = (valor: unknown): PaymentInput[] =>
  Array.isArray(valor) ? valor.filter((p): p is PaymentInput => Boolean(p) && typeof (p as PaymentInput).amount === "string") : [];

export function plataDelViaje(viaje: Pick<ViajeContable, "status" | "billingMode" | "totalCents" | "payments">): PlataDelViaje {
  const noSuma = viaje.status === "CANCELLED" || viaje.billingMode === "INCLUDED";
  const total = noSuma ? 0 : viaje.billingMode === "UNKNOWN" ? null : viaje.totalCents;
  const { paid, balance } = tripPaymentTotals(total, pagos(viaje.payments));
  return { facturado: total, cobrado: noSuma ? 0 : paid, saldo: noSuma ? 0 : balance, noSuma };
}

export type Plata = { moneda: string; viajes: number; facturado: number; cobrado: number; saldo: number; porConfirmar: number };

/** La plata de un grupo de viajes, separada por moneda (ARS primero). */
export function plataPorMoneda(viajes: readonly ViajeContable[]): Plata[] {
  const porMoneda = new Map<string, Plata>();
  for (const viaje of viajes) {
    const plata = plataDelViaje(viaje);
    const fila = porMoneda.get(viaje.currency) ?? { moneda: viaje.currency, viajes: 0, facturado: 0, cobrado: 0, saldo: 0, porConfirmar: 0 };
    if (!plata.noSuma) fila.viajes += 1;
    fila.cobrado += plata.cobrado;
    if (plata.facturado == null) fila.porConfirmar += 1;
    else {
      fila.facturado += plata.facturado;
      fila.saldo += plata.saldo ?? 0;
    }
    porMoneda.set(viaje.currency, fila);
  }
  return [...porMoneda.values()].sort((a, b) => (a.moneda === "ARS" ? -1 : b.moneda === "ARS" ? 1 : a.moneda.localeCompare(b.moneda)));
}

export type ClienteConViajes = {
  clave: string;
  /** El nombre de la ficha de Clientes, o el más usado en los viajes si no está en la lista. */
  nombre: string;
  enLista: boolean;
  viajes: ViajeContable[];
  plata: Plata[];
  ultimoViaje: Date | null;
};

/**
 * Junta los viajes por cliente. Los que coinciden con una ficha de Clientes toman su nombre; los que
 * no, quedan agrupados por el texto del viaje para poder crearles la ficha.
 */
export function agruparPorCliente(viajes: readonly ViajeContable[], fichas: readonly { name: string }[]): ClienteConViajes[] {
  const fichaDe = new Map(fichas.map((f) => [claveDeCliente(f.name), f.name]));
  const grupos = new Map<string, { viajes: ViajeContable[]; escrituras: Map<string, number> }>();
  for (const viaje of viajes) {
    const clave = claveDeCliente(viaje.client);
    if (!clave) continue;
    const grupo = grupos.get(clave) ?? { viajes: [] as ViajeContable[], escrituras: new Map<string, number>() };
    grupo.viajes.push(viaje);
    const escrito = viaje.client.trim().replace(/\s+/g, " ");
    grupo.escrituras.set(escrito, (grupo.escrituras.get(escrito) ?? 0) + 1);
    grupos.set(clave, grupo);
  }
  return [...grupos].map(([clave, grupo]) => {
    const masUsado = [...grupo.escrituras].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))[0][0];
    const ordenados = [...grupo.viajes].sort((a, b) => +b.serviceDate - +a.serviceDate);
    return {
      clave, nombre: fichaDe.get(clave) ?? masUsado, enLista: fichaDe.has(clave), viajes: ordenados,
      plata: plataPorMoneda(ordenados), ultimoViaje: ordenados[0]?.serviceDate ?? null
    };
  });
}

/** Del que más facturó en pesos al que menos; después los que sólo tienen otra moneda o nada acordado. */
export function rankingDeClientes(clientes: readonly ClienteConViajes[]): ClienteConViajes[] {
  const pesos = (c: ClienteConViajes) => c.plata.find((p) => p.moneda === "ARS")?.facturado ?? -1;
  return [...clientes].sort((a, b) => pesos(b) - pesos(a) || b.viajes.length - a.viajes.length || a.nombre.localeCompare(b.nombre, "es"));
}

export type Mes = { mes: number; facturado: number; cobrado: number; viajes: number };

/** Los 12 meses de un año para una moneda, por fecha del viaje. */
export function plataPorMes(viajes: readonly ViajeContable[], anio: number, moneda: string): Mes[] {
  const meses: Mes[] = Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, facturado: 0, cobrado: 0, viajes: 0 }));
  for (const viaje of viajes) {
    if (viaje.currency !== moneda || viaje.serviceDate.getUTCFullYear() !== anio) continue;
    const plata = plataDelViaje(viaje);
    if (plata.noSuma) continue;
    const mes = meses[viaje.serviceDate.getUTCMonth()];
    mes.viajes += 1;
    mes.facturado += plata.facturado ?? 0;
    mes.cobrado += plata.cobrado;
  }
  return meses;
}
