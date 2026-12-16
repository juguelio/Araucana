export const views = ["novedades", "distribucion", "bpn"] as const;
export type View = typeof views[number];
export const titles = { novedades: "Novedades para el contador", distribucion: "Distribución por canal", bpn: "Archivo para el BPN" };
export type Line = { row: number; group: string; name: string; values: (string | number | null)[]; control?: boolean; annotation?: string; facts?: Partial<import("./working").Values> };
export type Book = { hash: string; lines: Line[] };
export type Reference = Record<View, Book>;
export const prefix = "salary-reference:v1:";
export const norm = (v: string) => v.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const amount = (line: Line) => Number(line.values[line.group === "Efectivo" ? 4 : line.group === "BPN archivo" ? 0 : 2] ?? 0);
export function comparison(ref: Reference) {
  const dist = ref.distribucion.lines.filter(x => !x.control && x.group === "BPN");
  const bank = ref.bpn.lines;
  const sums = (rows: Line[]) => rows.reduce((n,x) => n + amount(x), 0);
  const grouped = new Map<string, [Line[], Line[]]>();
  for (const [index, rows] of [dist, bank].entries()) for (const line of rows) {
    const key = norm(line.name); const pair = grouped.get(key) ?? [[], []]; pair[index].push(line); grouped.set(key, pair);
  }
  const differences = [...grouped.values()].filter(([a,b]) => a.length !== 1 || b.length !== 1 || sums(a) !== sums(b));
  return { distribution: sums(dist), bank: sums(bank), differences };
}
