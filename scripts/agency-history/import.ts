// Run read.py on the supplied workbook first. The explicit URL selects the destination.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";

const cents = z.number().int().nullable();
const cell = z.object({ v: z.union([z.string(), z.number(), z.boolean(), z.null()]), f: z.string().optional(), format: z.string().optional(), raw: z.string().nullable().optional() });
const row = z.object({
  sourceRow: z.number().int().positive(), kind: z.enum(["SOURCE", "REVIEW", "ENTRY", "CONTROL", "NOTE"]),
  dateText: z.string().nullable(), concept: z.string().nullable(), amounts: z.tuple([cents, cents, cents, cents]),
  savedCents: cents, cells: z.record(z.string(), cell), notes: z.array(z.string())
});
const sheet = z.object({
  sheet: z.string(), agency: z.string().nullable(), header: z.string(), status: z.enum(["RECONCILED", "CONFIRMED", "EMPTY", "REVIEW"]),
  issues: z.record(z.string(), z.array(z.number().int())), calculatedCents: cents, savedCents: cents,
  confirmation: z.string().optional(), entries: z.number().int(), rows: z.array(row)
});
const snapshot = z.object({ source: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/), sheets: z.array(sheet).nonempty() });

async function main() {
  const url = process.env.HISTORY_DATABASE_URL;
  if (!url || !process.argv[2]) throw new Error("Indicá HISTORY_DATABASE_URL y el archivo de precarga.");
  const bytes = readFileSync(process.argv[2]);
  const importHash = createHash("sha256").update(bytes).digest("hex");
  const book = snapshot.parse(JSON.parse(bytes.toString("utf8")));
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext('agency-history-import'))`;
      const existing = await tx.agencyHistorySheet.findMany({ select: { sourceSheet: true, importHash: true, sourceHash: true, _count: { select: { rows: true } } } });
      if (existing.length) {
        const counts = new Map(book.sheets.map(s => [s.sheet, s.rows.length]));
        if (existing.length === counts.size && existing.every(s => s.importHash === importHash && s.sourceHash === book.sha256 && counts.get(s.sourceSheet) === s._count.rows)) {
          console.log("Esta versión ya está precargada.");
          return;
        }
        throw new Error("Ya existe una precarga diferente. Conciliá los cambios antes de reemplazarla.");
      }
      const directory = await tx.referralAgency.findMany({ select: { name: true, nameKey: true } });
      const compact = (value: string) => value.replace(/\s+/g, "");
      for (const s of book.sheets) {
        const entries = s.rows.filter(r => r.kind === "ENTRY");
        const sum = entries.reduce((total, r) => total + (r.amounts[0] ?? 0) - (r.amounts[1] ?? 0) - (r.amounts[2] ?? 0) + (r.amounts[3] ?? 0), 0);
        if (entries.length !== s.entries || (s.calculatedCents !== null && sum !== s.calculatedCents)
          || (s.status === "CONFIRMED" && (!s.confirmation || !s.agency || s.calculatedCents === null))
          || (s.status === "RECONCILED" && (!s.agency || sum !== s.savedCents))) throw new Error(`Revisá la conciliación de ${s.sheet}.`);
        // Match both names before creating an agency. Conflicting matches stay unassigned.
        const keys = [s.sheet.trim().toLowerCase(), s.agency?.trim().toLowerCase()].filter((k): k is string => Boolean(k));
        const matches = s.agency ? directory.filter(a => keys.some(key => compact(key) === compact(a.nameKey))) : [];
        const parts = s.agency?.toLowerCase().split("/").map(part => part.trim()) ?? [];
        const partial = !matches.length && parts.length > 1 && directory.some(a => parts.includes(a.nameKey));
        if (partial) s.issues["Confirmar la ficha para el nombre compuesto de la hoja."] = [2];
        let agencyName: string | null = matches.length === 1 ? matches[0].name : null;
        if (!matches.length && !partial && s.agency) {
          agencyName = s.agency.trim();
          const created = await tx.referralAgency.create({ data: { name: agencyName, nameKey: agencyName.toLowerCase() }, select: { name: true, nameKey: true } });
          directory.push(created);
        }
        if (matches.length > 1) s.issues["Dos fichas coinciden con los nombres de origen."] = [2];
        await tx.agencyHistorySheet.create({ data: {
          sourceSheet: s.sheet, sourceFile: book.source, sourceHash: book.sha256, importHash, heading: s.header,
          status: agencyName ? s.status : "REVIEW", agencyName, calculatedCents: s.calculatedCents,
          savedCents: s.savedCents, entryCount: s.entries, confirmation: s.confirmation, issues: s.issues
        } });
        for (let i = 0; i < s.rows.length; i += 250) {
          const batch: Prisma.AgencyHistoryRowCreateManyInput[] = s.rows.slice(i, i + 250).map(r => {
            const [receivableCents, receivedCents, payableCents, paidCents] = r.amounts;
            return { sourceSheet: s.sheet, sourceRow: r.sourceRow, kind: r.kind, dateText: r.dateText, concept: r.concept,
              receivableCents, receivedCents, payableCents, paidCents, savedCents: r.savedCents, cells: r.cells, notes: r.notes };
          });
          await tx.agencyHistoryRow.createMany({ data: batch });
        }
      }
      console.log(`Precargadas ${book.sheets.length} hojas.`);
    }, { timeout: 120000 });
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
