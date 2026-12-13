import Link from "next/link";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { accountTotals, airportNetUnitCents, historicalBalance, movementAmounts } from "@/lib/clients/agency-account";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { addAgencyMovement, addAgencyService, changeAgencyRate, updateAgencyCollections } from "./agency-actions";
import { AccountForm, Collections, CommissionInput, MovementForm, SettlementForm } from "./agency-forms";
import { AgencyModal } from "./agency-modal";
import { FECHA, plata } from "./corporativos/formato";

function balanceLabel(balance: number, currency: string) {
  if (balance === 0) return "Cuenta al día";
  return `${balance > 0 ? "Nos deben" : "Les debemos"} ${plata(Math.abs(balance), currency)}`;
}

type HistoryBalance = Parameters<typeof historicalBalance>[0];
const historySelect = { sourceSheet: true, status: true, agreedCents: true, calculatedCents: true, agencyName: true } as const;

function combinedBalance(totals: ReturnType<typeof accountTotals>, history: HistoryBalance[]) {
  for (const sheet of history) {
    const balance = historicalBalance(sheet);
    if (balance === null) continue;
    const ars = totals.get("ARS") ?? { balance: 0, pending: 0 };
    totals.set("ARS", { ...ars, balance: ars.balance + balance });
  }
  return { totals, provisional: history.some(s => s.status === "PROVISIONAL"), partial: history.some(s => s.status === "REVIEW") };
}

export function BalanceSummary({ account, currency }: { account?: ReturnType<typeof combinedBalance>; currency?: string }) {
  const totals = account?.totals;
  const entries = Array.from(totals ?? []).filter(([unit]) => !currency || unit === currency);
  const partial = account?.partial && (!currency || currency === "ARS");
  if (!entries.length) return <span>{partial ? "Historial por conciliar" : "Sin movimientos"}</span>;
  return <div>{account?.provisional && (!currency || currency === "ARS") && <small>Saldo histórico provisorio</small>}{partial && <small>Saldo parcial · historial por conciliar</small>}{entries.map(([currency, total]) =>
    <div key={currency}><strong>{balanceLabel(total.balance, currency)}</strong> <small>{currency}</small></div>
  )}</div>;
}

export async function listAgencyBalances(names: string[]) {
  const [rows, history] = await Promise.all([prisma.agencyMovement.findMany({ where: { agencyName: { in: names } }, select: {
    agencyName: true, currency: true, kind: true, passengerCount: true, netUnitCents: true, commissionBps: true, totalCents: true,
    collectedHereCents: true, collectedThereCents: true, pendingWithAgency: true
  } }), prisma.agencyHistorySheet.findMany({ where: { agencyName: { in: names } }, select: historySelect })]);
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = groups.get(row.agencyName);
    if (group) group.push(row);
    else groups.set(row.agencyName, [row]);
  }
  return new Map(names.map(name => [name, combinedBalance(accountTotals(groups.get(name) ?? []), history.filter(s => s.agencyName === name))]));
}

const catalogQuery = (agencyName: string) => prisma.agencyService.findMany({
  where: { agencyName }, select: { id: true, name: true }, orderBy: { name: "asc" }
});

export async function AgencyServices({ agency, bps, showMoney }: { agency: string; bps: number; showMoney: boolean }) {
  const catalog = await catalogQuery(agency);
  return <>
    <section className="plain-card admin-section cc-seccion" aria-label="Servicios de la agencia">
      <header className="agencia-cabecera"><h2>Catálogo de servicios</h2>
        <AgencyModal label="Agregar servicio al catálogo" agency={agency} primary>
          <AccountForm action={addAgencyService.bind(null, agency)} submit="Agregar servicio">
            <label>Nombre del servicio<input name="name" required maxLength={120} placeholder="Ej. Excursión de los Siete Lagos" /></label>
          </AccountForm>
        </AgencyModal>
      </header>
      {catalog.length ? <ul className="agencia-catalogo">{catalog.map(s => <li key={s.id}>{s.name}</li>)}</ul> : <p className="muted">Todavía no hay servicios en el catálogo.</p>}
    </section>
    {showMoney && <section className="plain-card admin-section cc-seccion">
      <header className="agencia-cabecera"><h2>Tarifas y comisión</h2>
        <AgencyModal label="Editar comisión" agency={agency}>
          <AccountForm action={changeAgencyRate.bind(null, agency)} submit="Guardar comisión"><CommissionInput bps={bps} /></AccountForm>
        </AgencyModal>
      </header>
      <dl className="cc-ficha-datos"><dt>Traslado al aeropuerto</dt><dd>{plata(airportNetUnitCents)} netos por pasajero</dd>
        <dt>Servicios con comisión</dt><dd>{bps / 100} % por derivación</dd></dl>
    </section>}
  </>;
}

export async function AgencyAccount({ agency, bps }: { agency: string; bps: number }) {
  const [catalog, movements, bookings, history] = await Promise.all([
    catalogQuery(agency),
    prisma.agencyMovement.findMany({ where: { agencyName: agency }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
    prisma.reservation.findMany({
      where: { referredBy: agency, agencyMovement: null, cancelledAt: null, status: { not: "CANCELLED" } },
      select: { id: true, shortCode: true, bookingMode: true, passengerCount: true, totalCents: true, currency: true },
      orderBy: { createdAt: "desc" }
    }),
    prisma.agencyHistorySheet.findMany({ where: { agencyName: agency }, select: historySelect })
  ]);
  const account = combinedBalance(accountTotals(movements), history);
  const balances = Object.fromEntries(Array.from(account.totals, ([unit, total]) => [unit, total.balance]));
  const today = argentinaDateKey();
  return <>
    <section className="plain-card admin-section cc-seccion agencia-resumen" aria-label="Cuenta corriente">
      <header className="agencia-cabecera"><div>
        <h2>Cuenta corriente</h2>
        <div className="agencia-saldo"><BalanceSummary account={account} /></div>
      </div><div className="form-actions">
        {(["RECEIVED_FROM_AGENCY", "PAID_TO_AGENCY"] as const).map(kind => {
          const receipt = kind === "RECEIVED_FROM_AGENCY";
          return <AgencyModal key={kind} agency={agency} label={receipt ? "Registrar cobro" : "Registrar pago"} primary={receipt}>
            <SettlementForm action={addAgencyMovement.bind(null, agency, randomUUID())} kind={kind} balances={balances}
              partial={account.partial} provisional={account.provisional} today={today} />
          </AgencyModal>;
        })}
      </div></header>
      {history.map(s => {
        const balance = historicalBalance(s);
        return <p key={s.sourceSheet}><Link href={`/admin/clientes/historial?${new URLSearchParams({ hoja: s.sourceSheet })}`}>{history.length === 1 ? "Ver historial" : `Ver historial · ${s.sourceSheet}`}</Link>
          {balance !== null && ` · Saldo incorporado ${plata(balance)}`}</p>;
      })}
      {Array.from(account.totals, ([currency, total]) => total.pending > 0 && <p key={currency} className="muted">
        Por cobrar a pasajeros · {plata(total.pending, currency)}
      </p>)}
    </section>
    <section className="plain-card admin-section cc-seccion" aria-label="Movimientos de la agencia">
      <header className="agencia-cabecera"><h2>Movimientos</h2>
        <AgencyModal label="Registrar servicio" agency={agency}>
          <MovementForm action={addAgencyMovement.bind(null, agency, randomUUID())}
            agency={agency} bps={bps} catalog={catalog} bookings={bookings} today={today} />
        </AgencyModal>
      </header>
      {bookings.length > 0 && <p className="muted">{bookings.length === 1 ? "Hay una reserva derivada sin vincular." : `Hay ${bookings.length} reservas derivadas sin vincular.`} Elegí la reserva al registrar el servicio.{history.length > 0 && " Consultá el historial para evitar cargarla dos veces."}</p>}
      {!movements.length && <p className="muted">Todavía no hay movimientos nuevos en esta cuenta.</p>}
      {movements.length > 0 && <div className="table-scroll listado-panel"><table className="data-table agencia-movimientos" aria-label="Servicios, cobros y pagos entre agencias">
        <thead><tr><th>Fecha y concepto</th><th>Importe</th><th>Comisión o neto</th><th>Cobros al pasajero</th><th>Efecto en la cuenta</th></tr></thead>
        <tbody>{movements.map(m => {
          const { balance, pending, commission } = movementAmounts(m);
          const transfer = m.kind === "AIRPORT_TRANSFER";
          const ours = transfer || m.kind === "OUR_SERVICE";
          const service = ours || m.kind === "AGENCY_SERVICE";
          const net = (m.passengerCount ?? 0) * (m.netUnitCents ?? 0);
          const money = (c: number) => plata(c, m.currency);
          const paidByAgency = m.kind === "RECEIVED_FROM_AGENCY";
          return <tr key={m.id}>
            <td data-label="Fecha y concepto"><small>{FECHA.format(m.date)}</small><strong>{m.description}</strong>
              <small>{service ? `Presta ${ours ? "Araucana" : agency}` : paidByAgency ? "La agencia nos pagó" : "Le pagamos a la agencia"}</small>
              {m.reference && <small>{m.reference}</small>}</td>
            <td data-label="Importe">{money(m.totalCents)} <small>{m.currency}</small></td>
            <td data-label="Comisión o neto">{transfer ? <>Neto Araucana · {money(net)}
              <small>{m.passengerCount} × {money(m.netUnitCents ?? 0)}</small><small>Adicional de la agencia · {money(m.totalCents - net)}</small>
            </> : service ? <>{money(commission)}<small>{m.commissionBps / 100} % para {ours ? agency : "Araucana"}</small></> : "—"}</td>
            <td data-label="Cobros al pasajero">{service ? <>
              <small>Araucana · {money(m.collectedHereCents)}</small><small>{agency} · {money(m.collectedThereCents)}</small>
              {pending > 0 && <small>Pendiente · {money(pending)} a cobrar por {m.pendingWithAgency ? agency : "Araucana"}</small>}
              <AgencyModal label="Actualizar cobros" agency={agency}>
                <AccountForm key={m.version} action={updateAgencyCollections.bind(null, agency, m.id, m.version)} submit="Guardar cobros acumulados">
                  <Collections agency={agency} here={m.collectedHereCents} there={m.collectedThereCents} pendingWithAgency={m.pendingWithAgency} />
                </AccountForm>
              </AgencyModal>
            </> : "—"}</td>
            <td data-label="Efecto en la cuenta">{balance === 0 ? "Sin diferencia" : `${balance > 0 ? "+" : "−"}${money(Math.abs(balance))}`}</td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
  </>;
}
