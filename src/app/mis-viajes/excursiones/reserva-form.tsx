"use client";

import { useActionState, useState } from "react";
import { formatPrice } from "@/app/reservas/[code]/presentation";
import s from "./reservar.module.css";

type Salida = { id: string; label: string; remaining: number; maxCount: number };

export function ReservaExcursionForm({
  action, salidas, price, currency, percent, email, titular
}: {
  action: (state: { error: string }, form: FormData) => Promise<{ error: string }>;
  salidas: Salida[]; price: number; currency: string; percent: number; email: string; titular: string | null;
}) {
  const [state, submit, pending] = useActionState(action, { error: "" });
  const [salida, setSalida] = useState(salidas[0].id);
  const [count, setCount] = useState("1");
  const [firstName, setFirstName] = useState(titular?.split(" ")[0] ?? "");
  const [lastName, setLastName] = useState(titular?.split(" ").slice(1).join(" ") ?? "");
  const [phone, setPhone] = useState("");
  const [documentType, setDocumentType] = useState("DNI");
  const [documentId, setDocumentId] = useState("");
  const selected = salidas.find(d => d.id === salida)!;
  const quantity = Number(count);
  const validQuantity = Number.isInteger(quantity) && quantity >= 1 && quantity <= selected.maxCount;
  const subtotal = price * quantity;
  const discount = Math.round(subtotal * percent / 100);
  return <form action={submit} className={s.form}>
    <div className={s.fields}>
      <section className={s.section} aria-labelledby="salida-heading">
        <h2 id="salida-heading">Elegí tu salida</h2>
        <div className={s.departure}>
          <label>Fecha y hora
            <select name="departureId" value={salida} onChange={event => {
              const next = salidas.find(item => item.id === event.target.value)!;
              setSalida(next.id);
              setCount(String(Math.min(validQuantity ? quantity : 1, next.maxCount)));
            }}>
              {salidas.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <div className={s.quantity}>
            <label htmlFor="excursion-count">Pasajeros</label>
            <div className={s.stepper}>
              <button type="button" aria-label="Quitar un pasajero" disabled={quantity <= 1} onClick={() => setCount(String(Math.min(selected.maxCount, quantity - 1)))}>−</button>
              <input id="excursion-count" name="count" type="number" min="1" max={selected.maxCount} required value={count} onChange={event => setCount(event.target.value)} />
              <button type="button" aria-label="Sumar un pasajero" disabled={quantity >= selected.maxCount} onClick={() => setCount(String(Math.max(1, Math.floor(quantity) + 1)))}>+</button>
            </div>
          </div>
        </div>
        <p className={s.capacity}>{selected.remaining === 1 ? "Queda 1 lugar" : `Quedan ${selected.remaining} lugares`} en esta salida.</p>
      </section>
      <section className={s.section} aria-labelledby="titular-heading">
        <h2 id="titular-heading">Datos del titular</h2>
        <div className={s.identity}>
          <label>Nombre <input name="firstName" autoComplete="given-name" maxLength={120} required value={firstName} onChange={e => setFirstName(e.target.value)} /></label>
          <label>Apellido <input name="lastName" autoComplete="family-name" maxLength={120} required value={lastName} onChange={e => setLastName(e.target.value)} /></label>
          <label>Tipo de documento <select name="documentType" value={documentType} onChange={e => setDocumentType(e.target.value)}><option>DNI</option><option>Pasaporte</option><option value="Cedula">Cédula</option></select></label>
          <label>Número de documento <input name="documentId" maxLength={30} required value={documentId} onChange={e => setDocumentId(e.target.value)} /></label>
          <label>Teléfono <input name="phone" type="tel" autoComplete="tel" maxLength={35} required value={phone} onChange={e => setPhone(e.target.value)} /></label>
          <div className={s.account}><span>Correo de tu cuenta</span><strong>{email}</strong></div>
        </div>
      </section>
    </div>
    <aside className={s.summary} aria-labelledby="resumen-heading">
      <h2 id="resumen-heading">Tu reserva</h2>
      <p className={s.summaryDate}>{selected.label}</p>
      <dl className={s.amounts}>
        <div><dt>{validQuantity ? `${quantity} × ${formatPrice(price, currency)}` : "Subtotal"}</dt><dd>{validQuantity ? formatPrice(subtotal, currency) : "—"}</dd></div>
        {percent > 0 && <div className={s.discount}><dt>Descuento del {percent}%</dt><dd>{validQuantity ? "−" + formatPrice(discount, currency) : "—"}</dd></div>}
      </dl>
      <div className={s.total} aria-live="polite">
        <span>Total a pagar en oficina</span>
        <strong>{validQuantity ? formatPrice(subtotal - discount, currency) : "—"}</strong>
      </div>
      {state.error && <p className={s.error} role="alert">{state.error}</p>}
      <button className="button" disabled={pending}>{pending ? "Guardando reserva…" : "Reservar excursión"}</button>
    </aside>
  </form>;
}
