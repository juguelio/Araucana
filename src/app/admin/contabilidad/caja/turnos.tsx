import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { createDayPeriod, enHoraArgentina } from "@/lib/accounting/period";
import { isOfficeRole } from "@/lib/auth/roles";
import { TurnoForm } from "./turno-form";
import { formatearImportes } from "./presentacion";

const hora = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Salta" });

export async function TurnosCaja({ user, fecha, hoy }: { user: { id: string; role: string }; fecha: string; hoy: string }) {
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
  const idEntrega = randomUUID();
  return <section className="plain-card admin-section" aria-label="Cambio de turno">
    <h2>Cambio de turno</h2>
    <p className="muted">Registrá el efectivo que pasa de una persona a otra. La entrega no modifica los cobros del día.</p>
    {entregas.map(e => {
      const plata = formatearImportes(e.currency);
      const pendiente = !e.receivedAt && !e.cancelledAt;
      return <article key={e.id} className="admin-section">
        <strong>{e.senderName} → {e.recipientName}</strong>
        <p>Entregado {hora.format(e.createdAt)} · {e.currency} {plata(e.sentCents)} · {e.cancelledAt ? "Cancelada" : pendiente ? "Pendiente de recepción" : "Recibida"}</p>
        {e.note && <p>{e.note}</p>}
        {e.receivedAt && e.receivedCents !== null && <p>Recibido {hora.format(e.receivedAt)} · {plata(e.receivedCents)}
          {e.receivedCents !== e.sentCents && <> · Diferencia {plata(e.receivedCents - e.sentCents)}</>}</p>}
        {e.receivingNote && <p>{e.receivingNote}</p>}
        {operar && pendiente && e.recipientId === user.id && <TurnoForm accion="recibir" id={e.id} moneda={e.currency} />}
        {operar && pendiente && e.senderId === user.id && <TurnoForm accion="cancelar" id={e.id} moneda={e.currency} />}
      </article>;
    })}
    {!entregas.length && <p className="muted">Sin entregas registradas para este día.</p>}
    {operar && (personas.length ? <details><summary>Entregar turno</summary>
      <TurnoForm key={idEntrega} accion="entregar" id={idEntrega} moneda="ARS" personas={personas.map(p => ({id: p.id, nombre: p.name || p.email}))} />
    </details> : <p className="muted">Hace falta otra cuenta de oficina activa para recibir la caja.</p>)}
  </section>;
}
