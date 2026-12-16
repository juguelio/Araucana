import { type Reference, type View } from "./model";
export const fields = {
  extra: "Horas extra (h)",
  vacation: "Vacaciones (días)",
  illness: "Enfermedad (días)",
  paternity: "Paternidad (días)",
  advance: "Adelantos (ARS)",
  travel: "Viáticos (ARS)",
  bpn: "BPN (ARS)",
  patagonia: "Banco Patagonia (ARS)",
  transfer: "Transferencia (ARS)",
  cash: "Efectivo (ARS)",
} as const;
export type Field = keyof typeof fields;
export type Values = Record<Field, number | null>; // centésimas de unidad; centavos para ARS.
export const channels = ["bpn", "patagonia", "transfer", "cash"] as const;
export type Channel = (typeof channels)[number];
export const empty = (): Values => ({
  extra: null,
  vacation: null,
  illness: null,
  paternity: null,
  advance: null,
  travel: null,
  bpn: null,
  patagonia: null,
  transfer: null,
  cash: null,
});
export type Source = { view: View; row: number };
export type Person = {
  id: string;
  name: string;
  values: Values;
  sources: Source[];
  bank: boolean;
};
export type Working = { revision: number; hashes: string[]; people: Person[] };
export const keyWork = (month: string) => "salary-working:v1:" + month;
export function parseValue(s: string, k: Field) {
  if (!s.trim()) return null;
  if (!/^\d{1,10}(?:[.,]\d{1,2})?$/.test(s))
    throw Error("Importe o cantidad inválida.");
  const [whole, fraction = ""] = s.split(/[.,]/);
  const n = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  const limit = (
    { extra: 74400, vacation: 3100, illness: 3100, paternity: 3100 } as Partial<
      Record<Field, number>
    >
  )[k];
  if (limit !== undefined && n > limit) throw Error("Cantidad fuera del mes.");
  return n;
}
export const display = (n: number | null) =>
  n === null ? "" : (n / 100).toFixed(2).replace(".", ",");
export const ars = (n: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(
    n / 100,
  );
// Only explicit units/concepts, never generic hours, percentages, medical narratives or dates.
export function explicitFacts(text: string): Partial<Values> {
  const facts: Partial<Values> = {};
  const t = text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const clauses = t.split(/\s+[-–]\s+|[;\n]/).map((x) => x.trim());
  const safe = (s: string) =>
    !/\b(?:sin|no|pendiente|posible|aprox|anulad[oa]|descontar|restan|menos|hasta)\b|\d\s*[-/+–]\s*\d|\d\s+a\s+\d/.test(
      s,
    );
  for (const [k, word, unit] of [
    ["extra", "horas? extras?", ""],
    ["vacation", "vacaciones", "dias? (?:de )?"],
    ["illness", "enfermedad", "dias? (?:de )?"],
    ["paternity", "paternidad", "dias? (?:de )?"],
  ] as const) {
    const matching = clauses.filter((s) => new RegExp(`\\b${word}\\b`).test(s));
    if (matching.length !== 1 || !safe(matching[0])) continue;
    const hits = [
      ...matching[0].matchAll(
        new RegExp(
          `(?:^|[\\s;:(])(\\d+(?:[.,]\\d{1,2})?)\\s+${unit}${word}\\b`,
          "g",
        ),
      ),
    ];
    if (
      hits.length === 1 &&
      [...t.matchAll(new RegExp(`\\b${word}\\b`, "g"))].length === 1
    ) {
      try {
        facts[k] = parseValue(hits[0][1], k);
      } catch {
        /* manual review */
      }
    }
  }
  for (const [k, word] of [
    ["advance", "adelantos?"],
    ["travel", "viaticos?"],
  ] as const) {
    const matching = clauses.filter((s) => new RegExp(`\\b${word}\\b`).test(s));
    if (matching.length !== 1 || !safe(matching[0])) continue;
    const m = matching[0].match(
      new RegExp(
        `^${word}\\s*[:=]?\\s*(ARS|\\$)?\\s*(\\d[\\d.,]*?)(,-)?$`,
        "i",
      ),
    );
    if (!m) continue;
    let raw = m[2];
    if (m[3] && /^\d{1,3}(?:,\d{3})+$/.test(raw)) raw = raw.replaceAll(",", "");
    else if (!m[1]) continue;
    if (/^\d{1,3}(?:\.\d{3})+(?:,\d{2})?$/.test(raw))
      raw = raw.replaceAll(".", "");
    try {
      facts[k] = parseValue(raw, k);
    } catch {
      /* ambiguous format */
    }
  }
  return facts;
}
export function seed(ref: Reference): Working {
  const people: Person[] = [];
  const sourceLines = [
    ...ref.novedades.lines.map((l) => ({ l, view: "novedades" as const })),
    ...ref.distribucion.lines
      .filter((l) => !l.control)
      .map((l) => ({ l, view: "distribucion" as const })),
  ];
  const identity = (name: string) =>
    name.trim().normalize("NFC").toLocaleLowerCase("es-AR");
  const counts = new Map<string, number>();
  for (const { l, view } of sourceLines) {
    const k = JSON.stringify([
      identity(l.name),
      view,
      view === "distribucion" ? l.group : "",
    ]);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const ambiguous = new Set(
    [...counts]
      .filter(([, n]) => n > 1)
      .map(([k]) => JSON.parse(k)[0] as string),
  );
  const names = new Map<string, Person>();
  for (const { l, view } of sourceLines) {
    const key = identity(l.name);
    let p = ambiguous.has(key) ? undefined : names.get(key);
    if (!p) {
      p = {
        id: `${view}-${l.row}`,
        name: l.name,
        values: empty(),
        sources: [],
        bank: false,
      };
      people.push(p);
      names.set(key, p);
    }
    p.sources.push({ view, row: l.row });
    if (view === "novedades") Object.assign(p.values, l.facts ?? {});
    else {
      const channel = (
        {
          BPN: "bpn",
          "Banco Patagonia": "patagonia",
          Transferencia: "transfer",
          Efectivo: "cash",
        } as Record<string, Channel>
      )[l.group];
      if (!channel) continue;
      const n = l.values[channel === "cash" ? 4 : 2];
      const onlyFormulaZero =
        n === 0 &&
        l.values.slice(0, channel === "cash" ? 4 : 2).every((v) => v == null);
      p.values[channel] =
        typeof n === "number" && n >= 0 && !onlyFormulaZero ? n : null;
      if (channel === "bpn") p.bank = true;
    }
  }
  return {
    revision: 0,
    hashes: [ref.novedades.hash, ref.distribucion.hash, ref.bpn.hash],
    people,
  };
}
export function summary(w: Working) {
  const rows = w.people.filter(
    (p) => p.bank && p.values.bpn !== null && p.values.bpn > 0,
  );
  const pending = w.people.filter(
    (p) => p.bank && p.values.bpn === null,
  ).length;
  const totals = Object.fromEntries(
    channels.map((c) => [
      c,
      w.people.reduce((a, p) => a + (p.values[c] ?? 0), 0),
    ]),
  ) as Record<Channel, number>;
  return {
    rows,
    pending,
    totals,
    total: channels.reduce((n, k) => n + totals[k], 0),
  };
}
