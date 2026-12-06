import type { PrismaClient } from "@prisma/client";

/**
 * Clientes recurrentes de La Araucana (#474): agencias, empresas, gremios y organismos que piden
 * servicios y después piden factura. La ficha vive en `ReferralAgency` para no duplicar el nombre
 * que ya usan las reservas en «Derivado por»; los campos fiscales son nuevos y nullable para no
 * inventarle datos a los clientes que ya existen.
 */
export const TAX_CONDITIONS = [
  "Responsable Inscripto",
  "Monotributo",
  "Exento",
  "Consumidor Final",
  "Otro"
] as const;

export type TaxCondition = (typeof TAX_CONDITIONS)[number];

export type ClientInput = {
  name: string;
  legalName?: string | null;
  cuit?: string | null;
  taxCondition?: string | null;
  fiscalAddress?: string | null;
  email?: string | null;
  phone?: string | null;
  contactName?: string | null;
  notes?: string | null;
};

export type ClientRow = {
  name: string;
  legalName: string | null;
  cuit: string | null;
  taxCondition: string | null;
  fiscalAddress: string | null;
  email: string | null;
  phone: string | null;
  contactName: string | null;
  notes: string | null;
  reservations: number;
  commissionBps: number;
};

export type ClientOption = Pick<ClientRow, "name" | "legalName" | "cuit" | "contactName" | "phone">;

/**
 * Empareja el texto libre de un viaje especial con una ficha de cliente.
 * El nombre es la clave: se comparan trim + minúsculas para que «ATEN» y «aten » sean el mismo.
 */
export function matchClientByName<T extends Pick<ClientRow, "name">>(clients: readonly T[], value: string): T | undefined {
  const key = value.trim().toLowerCase();
  if (!key) return undefined;
  return clients.find((client) => client.name.trim().toLowerCase() === key);
}

export type ClientValidation =
  | { ok: true; value: Required<Pick<ClientInput, "name">> & Omit<ClientInput, "name"> }
  | { ok: false; error: string };

/** Deja el CUIT como lo pide la factura: 30-70959195-5. Vacío = todavía no se cargó. */
export function normalizeCuit(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length !== 11 || !cuitCheckDigitIsValid(digits)) {
    throw new Error("El CUIT tiene que tener 11 dígitos y un dígito verificador válido.");
  }
  return `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}`;
}

/** Algoritmo de AFIP para el dígito verificador (módulo 11). */
export function cuitCheckDigitIsValid(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 11) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = digits.slice(0, 10).split("").reduce((total, digit, index) => total + Number(digit) * weights[index], 0);
  const mod = sum % 11;
  const expected = mod === 0 ? 0 : mod === 1 ? 9 : 11 - mod;
  return expected === Number(digits[10]);
}

export function validateClientInput(input: ClientInput): ClientValidation {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 120) {
    return { ok: false, error: "El nombre del cliente tiene que tener entre 2 y 120 caracteres." };
  }

  let cuit: string | null;
  try {
    cuit = normalizeCuit(input.cuit);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "CUIT inválido." };
  }

  const clean = (value: string | null | undefined) => value?.trim() || null;
  const email = clean(input.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "El email del cliente no tiene un formato válido." };
  }

  return {
    ok: true,
    value: {
      name,
      legalName: clean(input.legalName),
      cuit,
      taxCondition: clean(input.taxCondition),
      fiscalAddress: clean(input.fiscalAddress),
      email,
      phone: clean(input.phone),
      contactName: clean(input.contactName),
      notes: clean(input.notes)
    }
  };
}

/** Texto listo para pegar en la factura o mandarle al contador. */
export function clientFiscalText(client: Pick<ClientRow, "name" | "legalName" | "cuit" | "taxCondition" | "fiscalAddress" | "email" | "phone" | "contactName">): string {
  const lines = [
    `Razón social: ${client.legalName || client.name}`,
    `CUIT: ${client.cuit || "sin cargar"}`,
    `Condición fiscal: ${client.taxCondition || "sin cargar"}`,
    `Domicilio fiscal: ${client.fiscalAddress || "sin cargar"}`,
    `Email: ${client.email || "sin cargar"}`,
    `Teléfono: ${client.phone || "sin cargar"}`
  ];
  if (client.contactName) lines.push(`Contacto: ${client.contactName}`);
  return lines.join("\n");
}

type ClientPrisma = Pick<PrismaClient, "referralAgency">;
/** Suma los viajes especiales para poder listar clientes que todavía no tienen ficha. */
type ClientesYViajesPrisma = ClientPrisma & Pick<PrismaClient, "specialTrip">;

export async function listClients(prisma: ClientPrisma, query = ""): Promise<ClientRow[]> {
  const q = query.trim();
  const digits = q.replace(/\D/g, "");
  const cuitFilters = digits
    ? [
        { cuit: { contains: digits } },
        ...(digits.length === 11 ? [{ cuit: { contains: `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}` } }] : []),
        ...(digits.length > 2 && digits.length !== 11 ? [{ cuit: { contains: `${digits.slice(0, 2)}-${digits.slice(2)}` } }] : [])
      ]
    : [];
  const rows = await prisma.referralAgency.findMany({
    where: q ? {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { legalName: { contains: q, mode: "insensitive" } },
        ...cuitFilters,
        { email: { contains: q, mode: "insensitive" } },
        { contactName: { contains: q, mode: "insensitive" } }
      ]
    } : undefined,
    orderBy: { name: "asc" },
    include: { _count: { select: { reservations: true } } }
  });

  return rows.map((row) => ({
    name: row.name,
    legalName: row.legalName,
    cuit: row.cuit,
    taxCondition: row.taxCondition,
    fiscalAddress: row.fiscalAddress,
    email: row.email,
    phone: row.phone,
    contactName: row.contactName,
    notes: row.notes,
    commissionBps: row.commissionBps,
    reservations: row._count.reservations
  }));
}

export async function getClient(prisma: ClientPrisma, name: string): Promise<ClientRow | null> {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  const row = await prisma.referralAgency.findUnique({
    where: { nameKey: key },
    include: { _count: { select: { reservations: true } } }
  });
  if (!row) return null;
  return {
    name: row.name,
    legalName: row.legalName,
    cuit: row.cuit,
    taxCondition: row.taxCondition,
    fiscalAddress: row.fiscalAddress,
    email: row.email,
    phone: row.phone,
    contactName: row.contactName,
    notes: row.notes,
    commissionBps: row.commissionBps,
    reservations: row._count.reservations
  };
}

export async function createClient(prisma: ClientPrisma, input: ClientInput): Promise<void> {
  const parsed = validateClientInput(input);
  if (!parsed.ok) throw new Error(parsed.error);
  await prisma.referralAgency.create({
    data: {
      ...parsed.value,
      nameKey: parsed.value.name.toLowerCase()
    }
  });
}

export async function updateClient(prisma: ClientPrisma, originalName: string, input: ClientInput): Promise<void> {
  const parsed = validateClientInput(input);
  if (!parsed.ok) throw new Error(parsed.error);
  if (originalName !== parsed.value.name) {
    throw new Error("El nombre del cliente no se cambia: lo usan las reservas y las órdenes ya emitidas.");
  }
  await prisma.referralAgency.update({
    where: { name: originalName },
    data: {
      legalName: parsed.value.legalName,
      cuit: parsed.value.cuit,
      taxCondition: parsed.value.taxCondition,
      fiscalAddress: parsed.value.fiscalAddress,
      email: parsed.value.email,
      phone: parsed.value.phone,
      contactName: parsed.value.contactName,
      notes: parsed.value.notes
    }
  });
}

/** Un cliente que existe sólo en los viajes especiales: tiene viajes, pero no ficha fiscal. */
export type ClienteDeViajes = { nombre: string; viajes: number; ultimo: Date | null };

/**
 * Los nombres que se usan en Viajes especiales y todavía no tienen ficha en Clientes (5-dic). Sirve
 * para que la lista de corporativos no esté casi vacía: la secretaría ve el cliente que ya existe en
 * los viajes, entra a su ficha y carga la reserva con el nombre puesto.
 */
export async function clientesSoloEnViajes(
  prisma: ClientesYViajesPrisma,
  fichas: readonly string[],
  query = ""
): Promise<ClienteDeViajes[]> {
  const conFicha = new Set(fichas.map((n) => n.trim().toLowerCase()));
  const grupos = await prisma.specialTrip.groupBy({
    by: ["client"],
    where: { client: { not: "" }, status: { not: "CANCELLED" } },
    _count: { _all: true },
    _max: { serviceDate: true }
  });
  const q = query.trim().toLowerCase();
  const clientes = new Map<string, ClienteDeViajes>();
  for (const grupo of grupos) {
    const nombre = grupo.client.trim();
    const clave = nombre.toLowerCase();
    if (!clave || conFicha.has(clave) || !clave.includes(q)) continue;
    const fila = clientes.get(clave);
    const fecha = grupo._max.serviceDate;
    if (fila) {
      fila.viajes += grupo._count._all;
      if (fecha && (!fila.ultimo || fecha > fila.ultimo)) fila.ultimo = fecha;
    } else {
      clientes.set(clave, { nombre, viajes: grupo._count._all, ultimo: fecha });
    }
  }
  return Array.from(clientes.values()).sort((a, b) => b.viajes - a.viajes || a.nombre.localeCompare(b.nombre, "es"));
}
