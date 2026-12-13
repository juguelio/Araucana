import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { createDayPeriod, enHoraArgentina } from "@/lib/accounting/period";
import { isOfficeRole } from "@/lib/auth/roles";
import s from "./caja.module.css";
import type { Efectivo } from "./efectivo";
import { CerrarCaja, TurnoForm } from "./turno-form";
import { formatearImportes } from "./presentacion";

const hora = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Salta" });

export async function TurnosCaja({ user, fecha, hoy, efectivo }: { user: { id: string; role: string }; fecha: string; hoy: string; efectivo: { estimado: Efectivo; desde: string | null } }) {
  const actual = fecha === hoy;
  const operar = actual && isOfficeRole(user.role);
  const periodo = enHoraArgentina(createDayPeriod(fecha));
  const delDia = { gte: periodo.from, lt: periodo.to };
  const [entregas, personas] = await Promise.all([
    prisma.cashHandover.findMany({
      where: { OR: [{ createdAt: delDia }, { receivedAt: delDia }, { cancelledAt: delDia },
        ...(actual ? [{ receivedAt: null, cancelledAt: null }] : [])] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }]
    }),
    operar ? prisma.user.findMany({ where: { id: { not: user.id }, isActive: true, role: { in: ["SECRETARY", "ADMIN", "SUPERADMIN"] } },
      select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }) : []
  ]);
  const grupos = new Map<string, typeof entregas>();
  for (const fila of entregas) {
    const clave = fila.closingId ?? fila.id;
    const grupo = grupos.get(clave) ?? [];
    grupo.push(fila);
    grupos.set(clave, grupo);
  }
  const pendientes = entregas.some(e => !e.receivedAt && !e.cancelledAt);
  return <section className={s.turno} aria-label="Cambio de turno">
    <header className={s.cabecera}>
      <h2>{efectivo.desde ? "Efectivo estimado en caja" : "Efectivo del día"}</h2>
      {operar && !pendientes && personas.length > 0 && <CerrarCaja id={randomUUID()} personas={personas.map(p => ({ id: p.id, nombre: p.name || p.email }))} />}
    </header>
    <div className={s.billetes}>{(["ARS", "USD"] as const).map(m => <div key={m}>
      <span>{m === "ARS" ? "Pesos" : "Dólares"} · {m}</span><strong>{formatearImportes(m)(efectivo.estimado[m])}</strong>
    </div>)}</div>
    <p className={s.nota}>{efectivo.desde
      ? "Último recuento más los movimientos posteriores en efectivo."
      : "Cobros menos egresos en efectivo del día. El primer cierre fija el saldo contado en caja."} Los cobros identificados como recibidos por choferes se incorporan al contar el efectivo entregado en oficina.</p>
    {operar && !personas.length && <p className={s.nota}>Hace falta otra cuenta de oficina activa para recibir la caja.</p>}
    {operar && pendientes && <p className={s.nota}>Hay una entrega pendiente de recepción. Completala antes del próximo cierre.</p>}
    {Array.from(grupos, ([clave, filas]) => {
      const e = filas[0];
      const pendiente = !e.receivedAt && !e.cancelledAt;
      filas.sort((a, b) => a.currency.localeCompare(b.currency));
      const monedas = filas.map(f => f.currency);
      return <article key={clave} className={s.entrega}>
        <strong>{e.senderName} → {e.recipientName}</strong>
        <p>Entrega del {hora.format(e.createdAt)} · {e.cancelledAt ? "Cancelada" : pendiente ? "Pendiente de recepción" : "Recibida"}</p>
        {filas.map(f => {
          const plata = formatearImportes(f.currency);
          return <p key={f.id}><b>{f.currency}</b> · Entregado {plata(f.sentCents)}
            {f.receivedCents !== null && <> · Recibido {plata(f.receivedCents)}
              {f.receivedCents !== f.sentCents && <> · Diferencia {plata(f.receivedCents - f.sentCents)}</>}</>}
          </p>;
        })}
        {e.note && <p>{e.note}</p>}
        {e.receivedAt && <p>Recepción del {hora.format(e.receivedAt)}</p>}
        {e.receivingNote && <p>{e.receivingNote}</p>}
        {operar && pendiente && e.recipientId === user.id && <TurnoForm accion="recibir" id={clave} monedas={monedas} />}
        {operar && pendiente && e.senderId === user.id && <TurnoForm accion="cancelar" id={clave} monedas={monedas} />}
      </article>;
    })}
  </section>;
}
