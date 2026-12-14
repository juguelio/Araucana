import { createHash } from "node:crypto";

// Passenger no tiene updatedAt. Se comparan sus campos editables junto a las
// versiones de las relaciones, sin enviar los datos originales al navegador.
type Versioned = { updatedAt?: Date } | null;
export function editVersion(r: {
  id: string; updatedAt?: Date;
  passenger: { firstName: string; lastName: string; documentId: string; documentType: string; email: string; phone: string; nationality?: string | null };
  payment?: Versioned; airportDetails?: Versioned; chapelcoDetails?: Versioned;
}) {
  const p = r.passenger;
  return createHash("sha256").update(JSON.stringify([
    r.id, r.updatedAt, r.payment?.updatedAt, r.airportDetails?.updatedAt, r.chapelcoDetails?.updatedAt,
    p.firstName, p.lastName, p.documentId, p.documentType, p.email, p.phone, p.nationality
  ])).digest("hex");
}

export const editVersionSelect = {
  id: true, updatedAt: true,
  payment: { select: { updatedAt: true } },
  airportDetails: { select: { updatedAt: true } },
  chapelcoDetails: { select: { updatedAt: true } },
  passenger: { select: { firstName: true, lastName: true, documentId: true, documentType: true, email: true, phone: true, nationality: true } }
} as const;
