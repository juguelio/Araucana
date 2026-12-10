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
import { collectionCurrency } from "@/lib/payments/currency";
import { cobrosRecibidos, tripPaymentTotals, type PaymentInput } from "@/lib/special-trips/data";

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
  aplicado: number;
  /** Lo que falta cobrar; null si no hay importe acordado. */
  saldo: number | null;
  /** Cancelado o incluido en otro servicio: se lista, pero no suma plata. */
  noSuma: boolean;
};

export function pagosDelViaje(valor: unknown): PaymentInput[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((p) => {
    if (!p || typeof p.amount !== "string") return [];
    return [{ id: typeof p.id === "string" ? p.id : undefined, amount: p.amount,
      currency: collectionCurrency.safeParse(p.currency).data,
      appliedAmount: typeof p.appliedAmount === "string" ? p.appliedAmount : undefined, date: typeof p.date === "string" ? p.date : "", note: typeof p.note === "string" ? p.note : "",
      method: typeof p.method === "string" ? p.method : undefined,
      kind: p.kind === "DEPOSIT" || p.kind === "PAYMENT" ? p.kind : undefined }];
  });
}

export function plataDelViaje(viaje: Pick<ViajeContable, "status" | "billingMode" | "totalCents" | "payments">,
  pagos: readonly PaymentInput[] = pagosDelViaje(viaje.payments)): PlataDelViaje {
  const noSuma = viaje.status === "CANCELLED" || viaje.billingMode === "INCLUDED";
  const total = noSuma ? 0 : viaje.billingMode === "UNKNOWN" ? null : viaje.totalCents;
  const { paid, balance } = tripPaymentTotals(total, pagos);
  return { facturado: total, aplicado: noSuma ? 0 : paid, saldo: noSuma ? 0 : balance, noSuma };
}

export type Plata = { moneda: string; viajes: number; facturado: number; cobrado: number; saldo: number; porConfirmar: number };

/** La plata de un grupo de viajes, separada por moneda (ARS primero). */
export function plataPorMoneda(viajes: readonly ViajeContable[]): Plata[] {
  const porMoneda = new Map<string, Plata>();
  function filaDe(moneda: string) {
    const fila = porMoneda.get(moneda) ?? { moneda, viajes: 0, facturado: 0, cobrado: 0, saldo: 0, porConfirmar: 0 };
    porMoneda.set(moneda, fila);
    return fila;
  }
  for (const viaje of viajes) {
    const pagos = pagosDelViaje(viaje.payments);
    const plata = plataDelViaje(viaje, pagos);
    const fila = filaDe(viaje.currency);
    if (plata.noSuma) continue;
    fila.viajes += 1;
    for (const [moneda, importe] of cobrosRecibidos(viaje.currency, pagos)) filaDe(moneda).cobrado += importe;
    if (plata.facturado == null) fila.porConfirmar += 1;
    else {
      fila.facturado += plata.facturado;
      fila.saldo += plata.saldo ?? 0;
    }
  }
  return [...porMoneda.values()].sort((a, b) => (a.moneda === "ARS" ? -1 : b.moneda === "ARS" ? 1 : a.moneda.localeCompare(b.moneda)));
}

/** Los datos fiscales de la ficha de un cliente, para mostrarlos junto a su plata en Contabilidad. */
export type FichaDelCliente = {
  name: string;
  legalName?: string | null;
  cuit?: string | null;
  taxCondition?: string | null;
  fiscalAddress?: string | null;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
};

export type ClienteConViajes = {
  clave: string;
  /** El nombre de la ficha de Clientes, o el más usado en los viajes si no está en la lista. */
  nombre: string;
  enLista: boolean;
  /** La ficha completa, cuando el cliente está en Clientes: CUIT, condición, razón social, contacto. */
  ficha: FichaDelCliente | null;
  viajes: ViajeContable[];
  plata: Plata[];
  ultimoViaje: Date | null;
};

/**
 * Junta los viajes por cliente. Los que coinciden con una ficha de Clientes toman su nombre; los que
 * no, quedan agrupados por el texto del viaje para poder crearles la ficha.
 */
export function agruparPorCliente(viajes: readonly ViajeContable[], fichas: readonly FichaDelCliente[]): ClienteConViajes[] {
  const fichaDe = new Map(fichas.map((f) => [claveDeCliente(f.name), f]));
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
    // Entre dos escrituras igual de usadas gana la que empieza con mayúscula: «Distrito» antes que «distrito».
    const masUsado = [...grupo.escrituras].sort((a, b) =>
      b[1] - a[1] || Number(!/^[A-ZÁÉÍÓÚÑ]/.test(a[0])) - Number(!/^[A-ZÁÉÍÓÚÑ]/.test(b[0])) || a[0].localeCompare(b[0], "es"))[0][0];
    const ordenados = [...grupo.viajes].sort((a, b) => +b.serviceDate - +a.serviceDate);
    return {
      clave, nombre: fichaDe.get(clave)?.name ?? masUsado, enLista: fichaDe.has(clave), ficha: fichaDe.get(clave) ?? null, viajes: ordenados,
      plata: plataPorMoneda(ordenados), ultimoViaje: ordenados[0]?.serviceDate ?? null
    };
  });
}

/** Del que más facturó en pesos al que menos; después los que sólo tienen otra moneda o nada acordado. */
export function rankingDeClientes(clientes: readonly ClienteConViajes[]): ClienteConViajes[] {
  const pesos = (c: ClienteConViajes) => c.plata.find((p) => p.moneda === "ARS")?.facturado ?? -1;
  return [...clientes].sort((a, b) => pesos(b) - pesos(a) || b.viajes.length - a.viajes.length || a.nombre.localeCompare(b.nombre, "es"));
}

/** Cómo se puede ordenar la lista de clientes. La primera es la vista de siempre: el que más plata deja. */
export type OrdenDeClientes = "plata" | "alfabetico" | "viajes" | "deuda";

export const ORDENES: ReadonlyArray<{ id: OrdenDeClientes; rotulo: string; ayuda: string }> = [
  { id: "plata", rotulo: "Mayor facturación", ayuda: "del que más generó al que menos, en pesos" },
  { id: "alfabetico", rotulo: "A–Z", ayuda: "por nombre del cliente" },
  { id: "viajes", rotulo: "Más viajes", ayuda: "el que más viajes hizo" },
  { id: "deuda", rotulo: "Más debe", ayuda: "el que más plata tiene sin cobrar" }
];

/** El orden pedido por la URL; cualquier cosa rara cae en el de siempre. */
export const leerOrden = (valor: string | undefined): OrdenDeClientes =>
  ORDENES.some((o) => o.id === valor) ? (valor as OrdenDeClientes) : "plata";

/**
 * Busca por nombre tal como se escribe en la caja: sin acentos ni mayúsculas, y por cualquier parte
 * del nombre. Vacío devuelve todo.
 */
export function filtrarClientes(clientes: readonly ClienteConViajes[], busqueda: string | undefined): ClienteConViajes[] {
  const buscado = claveDeCliente(busqueda ?? "");
  if (!buscado) return [...clientes];
  // También por CUIT (con o sin guiones) y por razón social: es como se busca un cliente para facturar.
  const digitos = (busqueda ?? "").replace(/\D/g, "");
  return clientes.filter((c) =>
    c.clave.includes(buscado) ||
    claveDeCliente(c.ficha?.legalName ?? "").includes(buscado) ||
    (digitos.length > 2 && (c.ficha?.cuit ?? "").replace(/\D/g, "").includes(digitos))
  );
}

/** Aplica el orden elegido; a igualdad de criterio desempata por nombre para que la lista no baile. */
export function ordenarClientes(clientes: readonly ClienteConViajes[], orden: OrdenDeClientes): ClienteConViajes[] {
  const pesos = (c: ClienteConViajes) => c.plata.find((p) => p.moneda === "ARS");
  const porNombre = (a: ClienteConViajes, b: ClienteConViajes) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" });
  switch (orden) {
    case "alfabetico":
      return [...clientes].sort((a, b) => porNombre(a, b) || (pesos(b)?.facturado ?? -1) - (pesos(a)?.facturado ?? -1));
    case "viajes":
      return [...clientes].sort((a, b) => b.viajes.length - a.viajes.length || porNombre(a, b));
    case "deuda":
      return [...clientes].sort((a, b) => (pesos(b)?.saldo ?? 0) - (pesos(a)?.saldo ?? 0) || porNombre(a, b));
    default:
      return rankingDeClientes(clientes);
  }
}

export type Mes = { mes: number; facturado: number; aplicado: number; viajes: number };

/** Los 12 meses de un año para una moneda, por fecha del viaje. */
export function plataPorMes(viajes: readonly ViajeContable[], anio: number, moneda: string): Mes[] {
  const meses: Mes[] = Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, facturado: 0, aplicado: 0, viajes: 0 }));
  for (const viaje of viajes) {
    if (viaje.currency !== moneda || viaje.serviceDate.getUTCFullYear() !== anio) continue;
    const plata = plataDelViaje(viaje);
    if (plata.noSuma) continue;
    const mes = meses[viaje.serviceDate.getUTCMonth()];
    mes.viajes += 1;
    mes.facturado += plata.facturado ?? 0;
    mes.aplicado += plata.aplicado;
  }
  return meses;
}
