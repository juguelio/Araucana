import Link from "next/link";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { accountTotals, historicalBalance, movementAmounts } from "@/lib/clients/agency-account";
import { estadoDelVoucher } from "@/lib/booking/voucher";
import { horaConocida, ordenarPorViaje } from "@/lib/booking/admin-travel-order";
import { argentinaDateKey, formatTravelDay, travelDayKey } from "@/lib/booking/admin-filters";
import { addAgencyMovement, addAgencyService, changeAgencyRate, updateAgencyCollections } from "./agency-actions";
import { AccountForm, Collections, CommissionInput, MovementForm } from "./agency-forms";
import { FECHA, plata } from "./corporativos/formato";

function balanceLabel(balance: number, currency: string) {
  if (balance === 0) return "Saldada";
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

export async function AgencyAccount({ agency, bps, showMoney }: { agency: string; bps: number; showMoney: boolean }) {
  const [catalog, movements, referrals, history] = await Promise.all([
    prisma.agencyService.findMany({ where: { agencyName: agency }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    showMoney ? prisma.agencyMovement.findMany({ where: { agencyName: agency }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }) : [],
    prisma.reservation.findMany({
      where: { referredBy: agency },
      select: {
        id: true, code: true, shortCode: true, bookingMode: true, passengerCount: true, createdAt: true,
        status: true, cancelledAt: true, currency: true, totalCents: true,
        agencyMovement: { select: { id: true } },
        passenger: { select: { firstName: true, lastName: true } },
        schedule: { select: { departureAt: true } },
        airportDetails: { select: { serviceDate: true, flight: { select: { scheduledAt: true } } } },
        chapelcoDetails: { select: { serviceDate: true } }
      },
      orderBy: { createdAt: "desc" }
    }),
    showMoney ? prisma.agencyHistorySheet.findMany({ where: { agencyName: agency }, select: historySelect }) : []
  ]);
  const account = combinedBalance(accountTotals(movements), history);
  const bookings = referrals.filter(r => !r.agencyMovement && !r.cancelledAt && r.status !== "CANCELLED")
    .map(({ id, shortCode, bookingMode, passengerCount, totalCents, currency }) =>
      ({ id, shortCode, bookingMode, passengerCount, totalCents, currency }));
  return <>
    <section id="reservas-derivadas" className="plain-card admin-section cc-seccion" aria-labelledby="titulo-derivadas">
      <h2 id="titulo-derivadas">Reservas derivadas · {referrals.length}</h2>
      {referrals.length ? <div className="table-scroll"><table className="data-table" aria-label="Reservas derivadas">
        <thead><tr><th>Reserva</th><th>Fecha del viaje</th><th>Titular</th><th>Pasajeros</th><th>Estado</th></tr></thead>
        <tbody>{ordenarPorViaje(referrals, "desc").map(r => {
          const day = travelDayKey(r.chapelcoDetails?.serviceDate, horaConocida(r) ?? r.airportDetails?.serviceDate);
          return <tr key={r.id}>
            <th scope="row"><Link className="table-link" href={`/admin/reservas/${encodeURIComponent(r.code)}`} prefetch={false}>{r.shortCode}</Link></th>
            <td>{formatTravelDay(day)}</td><td>{r.passenger.firstName} {r.passenger.lastName}</td>
            <td>{r.passengerCount}</td><td>{estadoDelVoucher(r.status)}</td>
          </tr>;
        })}</tbody>
      </table></div> : <p className="muted">Todavía no hay reservas cargadas con esta agencia en «Derivado por».</p>}
      {history.map(s => <p key={s.sourceSheet}><Link href={`/admin/clientes/historial?${new URLSearchParams({ hoja: s.sourceSheet })}`}>Ver liquidación histórica · {s.sourceSheet}</Link></p>)}
    </section>
    {showMoney && <section className="plain-card admin-section cc-seccion" aria-label="Cuenta corriente">
      <h2>Cuenta corriente</h2>
      <BalanceSummary account={account} />
      {history.map(s => {
        const balance = historicalBalance(s);
        return <p key={s.sourceSheet}><Link href={`/admin/clientes/historial?${new URLSearchParams({ hoja: s.sourceSheet })}`}>Ver historial · {s.sourceSheet}</Link>
          {balance !== null && ` · Saldo incorporado ${plata(balance)}`}</p>;
      })}
      {Array.from(account.totals, ([currency, total]) => total.pending > 0 && <p key={currency} className="muted">
        Por cobrar a pasajeros · {plata(total.pending, currency)}
      </p>)}
      <details><summary>Comisión habitual · {bps / 100} %</summary>
        <AccountForm action={changeAgencyRate.bind(null, agency)} submit="Guardar comisión"><CommissionInput bps={bps} /></AccountForm>
      </details>
    </section>}
    <section className="plain-card admin-section cc-seccion" aria-label="Servicios de la agencia">
      <h2>Servicios de {agency}</h2>
      {catalog.length ? <ul>{catalog.map(s => <li key={s.id}>{s.name}</li>)}</ul> : <p>Todavía no hay servicios en el catálogo.</p>}
      <details><summary>Agregar servicio al catálogo</summary>
        <AccountForm action={addAgencyService.bind(null, agency)} submit="Agregar servicio">
          <label>Nombre del servicio<input name="name" required maxLength={120} placeholder="Ej. Excursión de los Siete Lagos" /></label>
        </AccountForm>
      </details>
    </section>
    {showMoney && <section className="plain-card admin-section cc-seccion" aria-label="Movimientos de la agencia">
      <h2>Movimientos</h2>
      {bookings.length > 0 && <p className="muted">{bookings.length === 1 ? "Hay una reserva derivada sin vincular." : `Hay ${bookings.length} reservas derivadas sin vincular.`} Elegí la reserva al registrar el servicio.{history.length > 0 && " Consultá el historial para evitar cargarla dos veces."}</p>}
      <details><summary>Registrar servicio o pago</summary>
        <MovementForm key={movements.length} action={addAgencyMovement.bind(null, agency, randomUUID())}
          agency={agency} bps={bps} catalog={catalog} bookings={bookings} today={argentinaDateKey()} />
      </details>
      {movements.length > 0 && <div className="table-scroll"><table className="data-table agencia-movimientos" aria-label="Servicios, cobros y pagos entre agencias">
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
            <td><small>{FECHA.format(m.date)}</small><strong>{m.description}</strong>
              <small>{service ? `Presta ${ours ? "Araucana" : agency}` : paidByAgency ? "La agencia nos pagó" : "Le pagamos a la agencia"}</small>
              {m.reference && <small>{m.reference}</small>}</td>
            <td>{money(m.totalCents)} <small>{m.currency}</small></td>
            <td>{transfer ? <>Neto Araucana · {money(net)}
              <small>{m.passengerCount} × {money(m.netUnitCents ?? 0)}</small><small>Adicional de la agencia · {money(m.totalCents - net)}</small>
            </> : service ? <>{money(commission)}<small>{m.commissionBps / 100} % para {ours ? agency : "Araucana"}</small></> : "—"}</td>
            <td>{service ? <>
              <small>Araucana · {money(m.collectedHereCents)}</small><small>{agency} · {money(m.collectedThereCents)}</small>
              {pending > 0 && <small>Pendiente · {money(pending)} a cobrar por {m.pendingWithAgency ? agency : "Araucana"}</small>}
              <details><summary>Actualizar cobros</summary>
                <AccountForm key={m.version} action={updateAgencyCollections.bind(null, agency, m.id, m.version)} submit="Guardar cobros acumulados">
                  <Collections agency={agency} here={m.collectedHereCents} there={m.collectedThereCents} pendingWithAgency={m.pendingWithAgency} />
                </AccountForm>
              </details>
            </> : "—"}</td>
            <td>{balance === 0 ? "Sin diferencia" : `${balance > 0 ? "+" : "−"}${money(Math.abs(balance))}`}</td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>}
  </>;
}
