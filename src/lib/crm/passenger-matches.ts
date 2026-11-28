import { createHash } from "node:crypto";
import { normalizePassengerPhone } from "@/lib/booking/passenger-contact";

export const contactFields = {
  id: true, crmProfileId: true, firstName: true, lastName: true,
  documentType: true, documentId: true, phone: true, email: true
} as const;

type Contact = {
  id: string; crmProfileId: string | null; firstName: string; lastName: string;
  documentType: string; documentId: string; phone: string; email: string;
};

export type Candidate = Contact & { version: string; records: number };
export type MatchGroup = { key: string; reason: string; value: string; candidates: Candidate[] };

function namePart(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

function matches(contact: Contact) {
  const keys: { reason: string; value: string; key: string }[] = [];
  const document = contact.documentId.replace(/[.\s-]/g, "");
  if (contact.documentType.trim().toUpperCase() === "DNI" && /^\d{7,8}$/.test(document) && /[1-9]/.test(document)) {
    keys.push({ reason: "DNI", value: document, key: "dni:" + document });
  }
  const first = namePart(contact.firstName);
  const last = namePart(contact.lastName);
  if (/\p{L}/u.test(first) && /\p{L}/u.test(last)) {
    keys.push({ reason: "Nombre y apellido", value: [contact.firstName.trim(), contact.lastName.trim()].join(" "), key: JSON.stringify([first, last]) });
  }
  // Las altas históricas también guardaban números locales y el prefijo 54 sin signo.
  const rawPhone = contact.phone.trim();
  const digits = rawPhone.replace(/[() .-]/g, "");
  const international = /^54(?:9)?[123]\d{9}$/.test(digits) ? "+" + digits : rawPhone;
  const phone = normalizePassengerPhone(international) ??
    (/^\d{7,15}$/.test(digits) && /[1-9]/.test(digits) ? digits : null);
  if (phone) {
    keys.push({ reason: "Teléfono", value: phone, key: "tel:" + phone.replace(/^\+549(?=\d{10}$)/, "+54") });
  }
  return keys;
}

/** Cada grupo comparte un dato concreto. Una coincidencia indirecta nunca incorpora otra ficha. */
export function findPassengerMatches(contacts: Contact[]): MatchGroup[] {
  const profiles = new Map<string, Contact[]>();
  for (const contact of contacts) {
    const id = contact.crmProfileId ?? contact.id;
    const members = profiles.get(id) ?? [];
    members.push(contact);
    profiles.set(id, members);
  }
  const groups = new Map<string, MatchGroup>();
  for (const [id, members] of profiles) {
    const primary = members.find(member => member.id === id);
    if (!primary) continue;
    members.sort((a, b) => a.id.localeCompare(b.id));
    const version = createHash("sha256").update(JSON.stringify(members.map(member =>
      [member.id, member.firstName, member.lastName, member.email, member.documentType, member.documentId, member.phone]
    ))).digest("hex");
    const candidate = { ...primary, records: members.length, version };
    const seen = new Set<string>();
    for (const member of members) {
      for (const match of matches(member)) {
        if (seen.has(match.key)) continue;
        seen.add(match.key);
        const group = groups.get(match.key) ?? { ...match, candidates: [] };
        group.candidates.push(candidate);
        groups.set(match.key, group);
      }
    }
  }
  return [...groups.values()].filter(group => group.candidates.length > 1)
    .sort((a, b) => a.reason.localeCompare(b.reason, "es") || a.value.localeCompare(b.value, "es") || a.key.localeCompare(b.key));
}
