import { type Reference, norm } from "./model";
/** Preserve amounts, row order, comparison and reported work concepts in a disposable demo,
 * without persisting names, account identifiers, health/family details or free-text notes. */
export function minimizeDemo(ref: Reference) {
  const names = new Map<string,string>();
  for (const source of [ref.distribucion,ref.bpn,ref.novedades]) for (const l of source.lines) {
    if (l.annotation) l.annotation="Nota personal reservada en esta copia local.";
    if (!l.control) { const k=norm(l.name); if (!names.has(k)) names.set(k,`Persona ${String(names.size+1).padStart(3,"0")}`); l.name=names.get(k)!; }
    else if (!/^(total|subtotal)/i.test(l.name)) l.name="Control auxiliar";
  }
  const groups=new Map<string,string>();
  for (const l of ref.novedades.lines) {
    if (!groups.has(l.group)) groups.set(l.group,`Sección ${groups.size+1}`);
    l.group=groups.get(l.group)!;
    const note=l.values.join(" ");
    l.values=[workFacts(note), "Detalle personal reservado en esta copia local."];
  }
}
export function workFacts(note: string) {
  const facts=note.match(/(?:sueldo mensual neto|neto|adelanto|descuento|adicional)\s*[:$=.-]*\s*\$?\s*\d[\d.,]*|\b\d+(?:[.,]\d+)?\s*(?:horas?|hs\b|feriados?|francos?)|\b(?:feriados?|francos?|sueldo mensual neto|adelantos?|descuentos?)\b/gi);
  return facts?.join(" · ") || "Novedad informada";
}
