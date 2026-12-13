import "@/components/admin-list/listado.css";
import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import { Paginador } from "@/components/admin-list/paginador";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { historicalBalance } from "@/lib/clients/agency-account";
import { plata } from "../corporativos/formato";

const importes = ["A cobrar", "Pago recibido", "A pagar", "Pago entregado"];
const href = (hoja: string, page = 1, all = false) =>
  `/admin/clientes/historial?${new URLSearchParams({ hoja, pagina: String(page), ...(all ? { todas: "1" } : {}) })}`;
const statusName = (s: string) => ({ CONFIRMED: "Saldo confirmado", PROVISIONAL: "Saldo provisorio", REVIEW: "Por revisar", RECONCILED: "Conciliada", EMPTY: "Sin movimientos" })[s] ?? s;
const amount = (value: number | null) => value === null ? "—" : plata(value);
type Params = Promise<{ hoja?: string; pagina?: string; todas?: string }>;

export default async function Historial({ searchParams }: { searchParams: Params }) {
  const actor = await getCurrentAdminOrRedirect();
  const params = await searchParams;
  const sheets = await prisma.agencyHistorySheet.findMany({ orderBy: { sourceSheet: "asc" } });
  const sheet = sheets.find(s => s.sourceSheet === params.hoja);
  const all = params.todas === "1";
  const where = { sourceSheet: sheet?.sourceSheet, ...(all ? {} : { kind: { in: ["ENTRY", "NOTE", "REVIEW"] } }) };
  const count = sheet ? await prisma.agencyHistoryRow.count({ where }) : 0;
  const pages = Math.max(1, Math.ceil(count / 50));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(params.pagina) || 1)));
  const rows = sheet ? await prisma.agencyHistoryRow.findMany({ where, orderBy: { sourceRow: "desc" }, skip: (page - 1) * 50, take: 50 }) : [];
  return <AdminShell role={actor.role} title={sheet ? `Historial · ${sheet.sourceSheet}` : "Historial"} eyebrow="Agencias"
    action={<Link className="ghost-button" href="/admin/clientes">Agencias</Link>}>
    {sheet ? <>
      <Link href="/admin/clientes/historial">‹ Todos los historiales</Link>
      <h2>{statusName(sheet.status)}</h2>
      <p>{sheet.agencyName && <Link href={`/admin/clientes?cliente=${encodeURIComponent(sheet.agencyName)}`}>{sheet.agencyName}</Link>}</p>
      {sheet.calculatedCents !== null && <p>Suma de movimientos · {amount(sheet.calculatedCents)} &nbsp; Saldo registrado · {amount(sheet.savedCents)}</p>}
      {sheet.agreedCents !== null && <p>{statusName(sheet.status)} · {amount(sheet.agreedCents)} ARS
        {!sheet.agencyName && " · Falta vincular la ficha para incorporar este saldo."}</p>}
      {sheet.confirmation && <p><strong>Confirmación de la cuenta</strong> · {sheet.confirmation}</p>}
      {Object.entries(sheet.issues as Record<string, number[]>).map(([reason, indices]) => <p key={reason}>{reason} Filas {indices.join(", ")}.</p>)}
      <p><Link href={href(sheet.sourceSheet, 1, !all)}>{all ? "Ver actividad" : "Ver todos los registros"}</Link></p>
      <div className="table-scroll listado-panel"><table className="data-table"><thead><tr>
        {["Fila", "Fecha", "Concepto", ...importes, "Origen"].map(h => <th key={h}>{h}</th>)}
      </tr></thead><tbody><FilasContinuas pagina={page}>{rows.map(r => <tr key={r.sourceRow}>
        <th scope="row" data-label="Fila">Fila {r.sourceRow}</th><td data-label="Fecha">{r.dateText ?? "—"}</td><td data-label="Concepto">{r.concept ?? "—"}</td>
        {[r.receivableCents, r.receivedCents, r.payableCents, r.paidCents].map((n,i) => <td data-label={importes[i]} key={i}>{amount(n)}</td>)}
        <td data-label="Origen"><details><summary>Ver detalle original</summary>{Object.entries(r.cells as Record<string, { v: unknown; f?: string; raw?: string; format?: string }>).map(([col,c]) =>
          <div key={col}><strong>{col}{r.sourceRow}</strong> {String(c.v ?? "—")} {c.f && <code>{c.f}</code>}{c.raw && <small> · Valor original {c.raw}</small>}</div>)}</details></td>
      </tr>)}</FilasContinuas></tbody></table></div>
      <Paginador page={page} totalPages={pages} total={count} desde={(page - 1) * 50 + 1} hasta={Math.min(page * 50, count)}
        etiqueta="historial de agencias" hrefPagina={n => href(sheet.sourceSheet, n, all)} />
    </> : <div className="table-scroll listado-panel"><table className="data-table"><thead><tr><th>Historial</th><th>Agencia</th><th>Estado</th><th>Saldo según movimientos</th><th>Saldo registrado</th><th>Saldo histórico aplicado</th></tr></thead>
      <tbody>{sheets.map(s => <tr key={s.sourceSheet}><th scope="row" data-label="Historial"><Link className="table-link" href={href(s.sourceSheet)}>{s.sourceSheet}</Link></th>
        <td data-label="Agencia">{s.agencyName ?? "Por identificar"}</td><td data-label="Estado">{statusName(s.status)}</td><td data-label="Saldo según movimientos">{amount(s.calculatedCents)}</td><td data-label="Saldo registrado">{amount(s.savedCents)}</td><td data-label="Saldo histórico aplicado">{s.agencyName ? amount(historicalBalance(s)) : "—"}</td></tr>)}</tbody>
    </table>{!sheets.length && <p>Todavía no se precargaron liquidaciones.</p>}</div>}
  </AdminShell>;
}
