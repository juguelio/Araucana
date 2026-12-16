"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { assertMesAbierto, bloquearPeriodo } from "@/lib/accounting/cierre";
import { periodoValido } from "@/lib/accounting/haberes";
import { prisma } from "@/lib/db/prisma";
import { recordAudit } from "@/lib/audit/record";
import {
  fields,
  empty,
  keyWork,
  parseValue,
  summary,
  type Field,
} from "@/lib/accounting/referencias/working";
import { readWorking } from "@/lib/accounting/referencias/working-store";
import { sealRecord } from "@/lib/accounting/referencias/envelope";
import { parse, maxBytes } from "@/lib/accounting/referencias/parse";
import { errorState, type AdminFormState } from "../../form-state";
const path = "/admin/contabilidad/referencias";
class InputError extends Error {}
export async function guardarCopia(_: AdminFormState, f: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const month = String(f.get("month")),
    id = String(f.get("id")),
    rev = String(f.get("revision"));
  if (!periodoValido(month) || !/^\d+$/.test(rev))
    return errorState("Mes o revisión inválidos.");
  let selected = id;
  try {
    const upload = f.get("source");
    let book;
    if (id === "precarga") {
      if (!(upload instanceof File) || !upload.size || upload.size > maxBytes)
        return errorState("Elegí el Excel original de novedades.");
      book = await parse(
        "novedades",
        month,
        Buffer.from(await upload.arrayBuffer()),
      );
    }
    const source = book;
    await prisma.$transaction(
      async (tx) => {
        await bloquearPeriodo(tx, month);
        await assertMesAbierto(new Date(month + "-01T00:00:00Z"), tx);
        const { working, base, saved } = await readWorking(tx, month);
        if (String(working.revision) !== rev)
          throw new InputError("La copia cambió. Recargá antes de guardar.");
        let changed: string[] = [];
        const before = working.people.find((p) => p.id === id);
        const previous = before ? structuredClone(before) : null;
        if (source) {
          if (working.revision !== 0 || source.hash !== base.novedades.hash)
            throw new InputError(
              "La precarga inicial requiere el mismo original y una copia sin editar.",
            );
          let count = 0;
          for (const p of working.people) {
            const row = p.sources.find((s) => s.view === "novedades");
            if (!row) continue;
            const facts =
              source.lines.find((l) => l.row === row.row)?.facts ?? {};
            for (const [k, v] of Object.entries(facts)) {
              if (p.values[k as Field] === null && typeof v === "number") {
                p.values[k as Field] = v;
                count++;
              }
            }
          }
          if (!count)
            throw new InputError(
              "No hay cantidades explícitas nuevas para precargar.",
            );
          selected = "";
          changed = ["precarga verificada"];
        } else {
          const name = String(f.get("name") ?? "").trim();
          if (!name || name.length > 140 || /[\x00-\x1f]/.test(name))
            throw new InputError("Revisá el nombre.");
          let p = working.people.find((x) => x.id === id);
          if (!p) {
            if (id !== "alta" || working.people.length >= 2500)
              throw new InputError("Fila no disponible.");
            p = {
              id: randomUUID(),
              name,
              values: empty(),
              sources: [],
              bank: false,
            };
            working.people.push(p);
            changed.push("alta");
          }
          selected = p.id;
          if (name !== p.name) changed.push("nombre");
          p.name = name;
          for (const k of Object.keys(fields) as Field[]) {
            const value = f.get(k);
            if (typeof value !== "string")
              throw new InputError("Formulario incompleto.");
            let n;
            try {
              n = parseValue(value.trim(), k);
            } catch {
              throw new InputError(
                "Revisá «" +
                  fields[k] +
                  "». Usá cantidades positivas o cero, sin separadores de miles.",
              );
            }
            if (n !== p.values[k]) changed.push(k);
            p.values[k] = n;
          }
          const bank = f.get("bank") === "yes" || p.values.bpn !== null;
          if (bank !== p.bank) changed.push("destino BPN");
          p.bank = bank;
          if (!changed.length)
            throw new InputError("No hay cambios para guardar.");
        }
        if (!Number.isSafeInteger(summary(working).total))
          throw new InputError("Los totales exceden el rango admitido.");
        working.revision++;
        const key = keyWork(month),
          value = sealRecord(key, working);
        if (saved) {
          const written = await tx.appSetting.updateMany({
            where: { key, value: saved.value },
            data: { value, updatedBy: actor.id },
          });
          if (written.count !== 1)
            throw new InputError("Otra edición cambió la copia. Recargá.");
        } else
          await tx.appSetting.create({
            data: { key, value, updatedBy: actor.id },
          });
        // Private revision record: previous/new values never go in the general audit log.
        const historyKey = `salary-working-history:v1:${month}:${working.revision}`;
        const change = source
          ? {
              source: source.hash,
              preloaded: working.people
                .filter((p) =>
                  Object.keys(p.values).some(
                    (k) =>
                      [
                        "extra",
                        "vacation",
                        "illness",
                        "paternity",
                        "advance",
                        "travel",
                      ].includes(k) && p.values[k as Field] !== null,
                  ),
                )
                .map((p) => ({ id: p.id, values: p.values })),
            }
          : {
              before: previous,
              after: working.people.find((p) => p.id === selected),
            };
        await tx.appSetting.create({
          data: {
            key: historyKey,
            value: sealRecord(historyKey, change),
            updatedBy: actor.id,
          },
        });
        await recordAudit(tx, {
          actor,
          action: "UPDATE",
          entity: "EMPLOYEE",
          entityId: key + ":" + selected,
          summary: `Planilla ${month} · revisión ${working.revision} · campos: ${changed.join(", ")}`,
        });
      },
      { isolationLevel: "ReadCommitted" },
    );
  } catch (e) {
    return errorState(
      e instanceof InputError
        ? e.message
        : e instanceof Error &&
            /está cerrado|volvió a cerrarse/i.test(e.message)
          ? "Mes cerrado. No se guardaron cambios."
          : "No se guardó. Verificá que el mes esté abierto y recargá la revisión.",
    );
  }
  revalidatePath(path);
  redirect(
    path +
      "?" +
      new URLSearchParams({ month, persona: selected, guardado: "1" }) +
      "#operacion",
  );
}
