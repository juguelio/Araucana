import { CajaEnVivo } from "./caja-en-vivo";
import { DetallesTurno } from "./detalles-turno";
import { MovimientoForm } from "./movimiento-form";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { createDayPeriod, enHoraArgentina } from "@/lib/accounting/period";
import { isOfficeRole, isSuperAdminRole } from "@/lib/auth/roles";
import s from "./caja.module.css";
import type { Efectivo } from "./efectivo";
import { CerrarCaja, TurnoForm } from "./turno-form";
import { puedeCerrarCaja, responsableCaja } from "./responsable";
import { formatearImportes } from "./presentacion";

const hora = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Salta" });

export async function TurnosCaja({ user, fecha, hoy, efectivo, children }: { children?: React.ReactNode;  user: { id: string; role: string }; fecha: string; hoy: string; efectivo: { estimado: Efectivo; desde: string | null } }) {
  const actual = fecha === hoy;
  const operar = actual && isOfficeRole(user.role);
  const periodo = enHoraArgentina(createDayPeriod(fecha));
  const delDia = { gte: periodo.from, lt: periodo.to };
  const [responsable, entregas, personas] = await Promise.all([
    responsableCaja(prisma, periodo.to),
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
  const historial = Array.from(grupos, ([clave, filas]) => {
    const e = filas[0];
    const recibida = e.receivedAt && e.receivedAt < periodo.to;
    const cancelada = e.cancelledAt && e.cancelledAt < periodo.to;
    const pendiente = !recibida && !cancelada;
    filas.sort((a, b) => a.currency.localeCompare(b.currency));
    const monedas = filas.map(f => f.currency);
    return { pendiente, contenido: <article key={clave} className={s.entrega}>
      <strong>{e.senderName} → {e.recipientName}</strong>
      <p>Entrega del {hora.format(e.createdAt)} · {cancelada ? "Cancelada" : pendiente ? "Pendiente de recepción" : "Recibida"}</p>
      {filas.map(f => {
        const plata = formatearImportes(f.currency);
        return <p key={f.id}><b>{f.currency}</b> · Entregado {plata(f.sentCents)}
          {recibida && f.receivedCents !== null && <> · Recibido {plata(f.receivedCents)}
            {f.receivedCents !== f.sentCents && <> · Diferencia {plata(f.receivedCents - f.sentCents)}</>}</>}
        </p>;
      })}
      {e.note && <p>{e.note}</p>}
      {recibida && e.receivedAt && <p>Recepción del {hora.format(e.receivedAt)}</p>}
      {recibida && e.receivingNote && <p>{e.receivingNote}</p>}
      {operar && pendiente && e.recipientId === user.id && <TurnoForm accion="recibir" id={clave} monedas={monedas} />}
      {operar && pendiente && e.senderId === user.id && <TurnoForm accion="cancelar" id={clave} monedas={monedas} />}
    </article> };
  });
  const anteriores = historial.filter(h => !h.pendiente);
  return <section className={s.turno} aria-label="Cambio de turno">
    <CajaEnVivo fecha={fecha} />
    <header className={s.cabecera}>
      <div className={s.tituloTurno}>
        <DetallesTurno nombre={responsable.nombre ?? "Sin asignar"} pendiente={responsable.pendiente}>
          {anteriores.length ? anteriores.map(h => h.contenido) : null}
        </DetallesTurno>
        {isSuperAdminRole(user.role) && <Link className={s.historialTurnos} href="/admin/auditoria?entity=CASH_HANDOVER">Ver auditoría de caja</Link>}
      </div>
      {operar && <MovimientoForm key={fecha} fecha={fecha} pendiente={!!pendientes} />}
      {operar && !responsable.nombre && !pendientes && <TurnoForm accion="tomar" id={randomUUID()} monedas={[]} />}
      {operar && !pendientes && responsable.id && puedeCerrarCaja(user, responsable.id) && personas.length > 0 && <CerrarCaja
        responsableId={responsable.id} otroResponsable={responsable.id !== user.id ? responsable.nombre : null}
        estimado={efectivo.estimado} id={randomUUID()} personas={personas.map(p => ({ id: p.id, nombre: p.name || p.email }))} />}
    </header>
    <div className={s.totales}>
      <section className={s.efectivo} aria-label="Total en efectivo">
        <h2>Total en efectivo</h2>
        <div className={s.billetes}>{(["ARS", "USD"] as const).map(m => <div key={m}>
          <span>{m === "ARS" ? "Pesos" : "Dólares"} · {m}</span>
          <strong>{formatearImportes(m)(efectivo.estimado[m])}</strong>
        </div>)}</div>
        <small>{efectivo.desde ? "Estimado desde el último recuento" : "Movimientos de efectivo del día"}</small>
      </section>
      {children}
    </div>
    {operar && !personas.length && <p className={s.nota}>Hace falta otra cuenta de oficina activa para recibir la caja.</p>}
    {operar && pendientes && <p className={s.nota}>Hay una entrega pendiente de recepción. Completala antes del próximo cierre.</p>}
    {historial.filter(h => h.pendiente).map(h => h.contenido)}
  </section>;
}
