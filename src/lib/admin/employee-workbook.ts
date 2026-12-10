import type { EmployeeDayStatus } from "@prisma/client";
import ExcelJS from "exceljs";
import { normalizarNombre } from "@/lib/school-runs/import-key";
import { fechaUTC } from "@/lib/school-runs/week";

const months = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
  "agosto", "septiembre", "octubre", "noviembre", "diciembre"
];

type WorkbookDay = { date: string; status: Exclude<EmployeeDayStatus, "UNSET"> };
type WorkbookEmployee = { key: string; name: string; days: WorkbookDay[] };

function cellValue(value: ExcelJS.CellValue): unknown {
  if (value && typeof value === "object") {
    if ("result" in value) return value.result;
    if ("richText" in value) return value.richText.map(({ text }) => text).join("");
  }
  return value;
}

function textValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function workbookDate(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const raw = textValue(value);
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/.exec(raw);
  const day = dmy ? `${dmy[3].length === 2 ? "20" : ""}${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : raw;
  return fechaUTC(day) ? day : null;
}

export function workbookDayStatus(raw: string): WorkbookDay["status"] | null {
  const value = normalizarNombre(raw);
  if (!/\p{L}/u.test(value) || /\bno salio\b|^suspen[cs]ion de clases\b|^suspen[cs]ion clases\b/.test(value)) return null;
  if (/^(feriado|franco)\s+(trabajado|trabajo)\b/.test(value)) return "WORK";
  if (/^francos?\b/.test(value)) return "OFF";
  if (/^feriados?\b/.test(value)) return "HOLIDAY";
  if (/^vacaciones?\b/.test(value)) return "VACATION";
  if (/^(enfermedad|licencia|art|certificado medico|accidente)\b/.test(value)) return "LEAVE";
  if (/^(ausente|ausencia|falta|no trabajo|suspen[cs]ion|renuncia|fallecimiento)\b/.test(value)) return "ABSENT";
  return "WORK";
}

export function employeeNameSignature(name: string) {
  return (normalizarNombre(name).match(/[a-z\d]+/g) ?? []).sort().join(" ");
}

export async function readEmployeeWorkbook(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const groups = new Map<string, { name: string; days: Map<string, WorkbookDay["status"] | null>; ambiguous: boolean }>();
  const skipped = { unnamed: 0, date: 0, activity: 0, conflicting: 0 };
  const ambiguousNames: string[] = [];
  const periods = new Set<string>();
  let encounteredDays = 0;

  for (const sheet of workbook.worksheets) {
    const tab = /^(\S+) (\d{4})$/.exec(normalizarNombre(sheet.name));
    const monthIndex = tab ? months.indexOf(tab[1]) : -1;
    if (!tab || monthIndex < 0) continue;
    const period = `${tab[2]}-${String(monthIndex + 1).padStart(2, "0")}`;
    const columns = new Map<number, { key: string; name: string; header: number }>();
    const blocksByName = new Map<string, number>();

    sheet.eachRow((row, rowNumber) => {
      row.eachCell((cell, col) => {
        if (rowNumber > 1 && cell.type !== ExcelJS.ValueType.Merge && normalizarNombre(cellValue(cell.value)) === "fecha"
            && /^(viajes?|trabajo|actividad)$/.test(normalizarNombre(cellValue(row.getCell(col + 1).value)))) {
          const heading = textValue(cellValue(sheet.getCell(rowNumber - 1, col).value));
          const name = heading.replace(/\s+\p{L}+\s+\d{4}\s*$/u, "").trim();
          columns.set(col, { key: normalizarNombre(name), name, header: rowNumber });
        }
      });

      for (const [col, block] of columns) {
        const value = cellValue(row.getCell(col).value);
        const activity = textValue(cellValue(row.getCell(col + 1).value));
        const date = workbookDate(value);
        if (!date || !activity) continue;
        if (++encounteredDays > 30_000) throw new Error("La planilla supera los 30.000 días con actividad.");
        if (!date.startsWith(`${period}-`)) { skipped.date++; continue; }
        if (!/\p{L}/u.test(block.name) || block.name.length > 120) { skipped.unnamed++; continue; }
        const status = workbookDayStatus(activity);
        if (!status) { skipped.activity++; continue; }

        periods.add(period);
        const group = groups.get(block.key) ?? { name: block.name, days: new Map(), ambiguous: false };
        groups.set(block.key, group);
        const blockId = block.header * 16_384 + col;
        const seenBlock = blocksByName.get(block.key);
        if (seenBlock !== undefined && seenBlock !== blockId) group.ambiguous = true;
        blocksByName.set(block.key, blockId);
        const prior = group.days.get(date);
        group.days.set(date, prior === undefined || prior === status ? status : null);
      }
    });
  }

  const people: WorkbookEmployee[] = [];
  for (const [key, group] of groups) {
    if (group.ambiguous) {
      ambiguousNames.push(group.name);
      continue;
    }
    const days: WorkbookDay[] = [];
    for (const [date, status] of group.days) {
      if (status) days.push({ date, status });
      else skipped.conflicting++;
    }
    if (days.length) people.push({ key, name: group.name, days });
  }
  return { people, periods: [...periods].sort(), skipped, ambiguousNames: ambiguousNames.sort() };
}
