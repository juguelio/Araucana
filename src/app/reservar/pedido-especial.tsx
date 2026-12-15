"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { TripItinerary } from "@/app/admin/viajes-especiales/trip-itinerary";
import { useSpecialAirport } from "@/app/admin/viajes-especiales/special-airport";
import type { AirportFares } from "@/lib/airport/fares";
import { emptyLeg, type Leg } from "@/lib/special-trips/data";
import { lastDay, pendingDeparture } from "@/lib/special-trips/itinerary";
import { cantidadDias } from "@/lib/special-trips/rango";
import tripStyles from "@/app/admin/viajes-especiales/trip-form.module.css";
import styles from "./reservar.module.css";

const whatsapp = "5492944649049";

function fechaLegible(departure: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(departure)) return "";
  const [dia, hora] = departure.split("T");
  const [y, m, d] = dia.split("-");
  return `${d}/${m}/${y} · ${hora} h`;
}

/**
 * Pestaña «Viaje especial» de `/reservar`: la combi privada se pide con el mismo recuadro de «Viajes
 * especiales» del panel (desde y hacia con dirección y mapa, salida, fecha de fin, tramos con llegada y
 * país, puntos intermedios).
 * No reserva ni cobra: deja un pedido que la oficina cotiza. Con el interruptor apagado
 * (`PUBLIC_SPECIAL_REQUESTS_ENABLED`) no hay botón para enviarlo: queda el aviso con WhatsApp.
 */
export function PedidoEspecialForm({ habilitado, initialDate, fares }: { fares?: AirportFares; habilitado: boolean; initialDate: string }) {
  const [creationId] = useState(() => crypto.randomUUID());
  const [legs, setLegs] = useState<Leg[]>([{ ...emptyLeg, legKind: "transfer" }]);
  const [serviceDate, setServiceDate] = useState(initialDate);
  const [endDate, setEndDate] = useState("");
  const [passengers, setPassengers] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [enviado, setEnviado] = useState<{ code: string; phone: string } | null>(null);
  const confirmacion = useRef<HTMLElement>(null);
  // El formulario se achica al enviar: la confirmación queda a la vista y con el foco.
  useEffect(() => {
    if (!enviado) return;
    confirmacion.current?.scrollIntoView({ block: "start" });
    confirmacion.current?.focus({ preventScroll: true });
  }, [enviado]);

  const airport = useSpecialAirport(fares, legs, serviceDate, setLegs, setServiceDate);
  const flightNotes = airport.transfer?.legs.flatMap(({ direction, date, flight }) => flight
    ? [`${direction === "ARRIVAL" ? "Llegada a" : "Salida de"} CPC · ${date.split("-").reverse().join("/")} · Vuelo ${flight.number}`] : []) ?? [];
  const flightInfo = flightNotes.join("\n");
  const finish = airport.transfer ? lastDay(legs) : endDate;
  const leg = legs[0];
  const dias = serviceDate ? cantidadDias({ serviceDate: new Date(serviceDate + "T00:00:00Z"), endDate: finish ? new Date(finish + "T00:00:00Z") : null }) : 1;
  const tramo = (item: Leg) => `${item.origin || "…"} → ${item.destination || "…"}${item.legKind === "outing" ? " → " + item.origin : ""}`;
  const salida = (item: Leg) => fechaLegible(item.departure) || pendingDeparture(item);
  const resumenWhatsApp = [
    "Hola, quiero pedir un viaje especial.",
    ...legs.map((item, index) => [legs.length > 1 ? `Tramo ${index + 1}: ${tramo(item)}` : `${tramo(item)}`,
      salida(item)].filter(Boolean).join(" · ")),
    ...flightNotes,
    finish && `Fin: ${finish.split("-").reverse().join("/")}`,
    passengers && `Pasajeros: ${passengers}`
  ].filter(Boolean).join("\n");

  async function enviar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!habilitado || enviando) return;
    if (airport.transfer) {
      if (airport.transfer.error) return setError(airport.transfer.error);
      if (airport.transfer.legs.some(leg => !leg.flight)) return setError("Elegí el vuelo de cada traslado de aeropuerto.");
    }
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "").trim();
    setError("");
    setEnviando(true);
    try {
      const response = await fetch("/api/v1/special-requests", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          creationId,
          legs: legs.map((item) => ({
            origin: item.origin, originPoint: item.originPoint ?? null,
            destination: item.destination, destinationPoint: item.destinationPoint ?? null,
            legKind: item.legKind, originMode: item.originMode, departureDate: item.departureDate,
            departure: item.departure, arrival: item.arrival, country: item.country,
            points: (item.points ?? []).map(({ name, point, date }) => ({ name, point: point ?? null, date }))
          })),
          endDate: finish,
          name: value("name"), referenceName: value("referenceName"), phone: value("phone"), email: value("email"),
          passengers: Number(passengers), notes: [flightInfo, value("notes")].filter(Boolean).join("\n"), website: value("website")
        })
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error?.message ?? "No pudimos enviar el pedido. Probá de nuevo o escribinos por WhatsApp.");
      setEnviado({ code: body.code, phone: value("phone") });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "No pudimos enviar el pedido.");
    } finally {
      setEnviando(false);
    }
  }

  if (enviado) return (
    <section ref={confirmacion} tabIndex={-1} className={`plain-card ${styles.enviado}`} aria-live="polite">
      <p className="eyebrow">Pedido enviado</p>
      <h2>Recibimos tu pedido</h2>
      <p className={styles.codigo}>{enviado.code}</p>
      <p>Todavía no es un viaje confirmado. La oficina revisa la disponibilidad, arma el precio y te escribe por WhatsApp al <strong>{enviado.phone}</strong> en horario de oficina.</p>
      <p className="muted">No se cobra nada ahora: el viaje se confirma recién cuando aceptás el precio. Guardá el código por si nos escribís.</p>
    </section>
  );

  return (
    <form className={styles.pedido} onSubmit={enviar} noValidate={!habilitado}>
      <TripItinerary publico isNew schedule={airport.schedule} legs={legs} setLegs={airport.update} serviceDate={serviceDate} endDate={endDate}
        setServiceDate={setServiceDate} setEndDate={setEndDate} currency="ARS" showDescriptions={false} />
      <div className="checkout-layout">
        <div className="checkout-main">
          <section className={`plain-card admin-section ${tripStyles.section}`}>
            <h2>Tus datos</h2>
            <p className="muted">La oficina te escribe a este teléfono con el precio del viaje.</p>
            <div className={`admin-form-grid ${styles.datos}`}>
              <label className="span-2">Nombre de referencia<input name="referenceName" required minLength={2} maxLength={120} placeholder="Familia, grupo o empresa" /></label>
              <label className="span-2">Referente del grupo<input name="name" required maxLength={120} autoComplete="name" /></label>
              <label>Teléfono de contacto (con código de área)<input name="phone" required maxLength={32} inputMode="tel" autoComplete="tel" placeholder="+54 9 2972 …" /></label>
              <label>Email (opcional)<input name="email" type="email" maxLength={200} autoComplete="email" /></label>
              <label>Pasajeros<input name="passengers" required inputMode="numeric" value={passengers}
                onChange={(event) => setPassengers(event.target.value.replace(/\D/g, "").slice(0, 3))} /></label>
              <label className="span-2">Observaciones (opcional)
                <textarea name="notes" maxLength={2000 - (flightInfo ? flightInfo.length + 1 : 0)} rows={3} placeholder="Equipaje, sillas para chicos, horario de vuelta, lo que tengamos que saber." /></label>
              <label className={styles.trampa} aria-hidden="true">No completar<input name="website" tabIndex={-1} autoComplete="off" /></label>
            </div>
          </section>
        </div>
        <aside className="checkout-summary plain-card">
          <h2 className="route-title">Resumen del viaje</h2>
          <div className="summary-list" aria-live="polite">
            {legs.length === 1 ? <>
              <div><span>Desde</span><strong>{leg.origin || "Por definir"}</strong></div>
              <div><span>Hasta</span><strong>{leg.destination || "Por definir"}</strong></div>
              <div><span>Salida</span><strong>{fechaLegible(leg.departure) || "Por definir"}</strong></div>
            </> : legs.map((item, index) => (
              <div key={index}><span>{item.legKind === "outing" ? "Paseo" : item.legKind === "return" ? "Vuelta" : `Tramo ${index + 1}`}</span><strong>{tramo(item)}</strong>
                <small className="muted">{salida(item) || "Salida por definir"}</small></div>
            ))}
            {flightNotes.map(note => <div key={note}><strong>{note}</strong></div>)}
            <div><span>Duración</span><strong>{dias} {dias === 1 ? "día" : "días"}</strong></div>
            <div><span>Pasajeros</span><strong>{passengers || "Por definir"}</strong></div>
            <div><span>Importe</span><strong>A cotizar</strong></div>
          </div>
          <p className="muted">Es un viaje en combi privada: el precio depende del recorrido y la oficina te lo manda antes de confirmar.</p>
          {error && <p className="form-alert error" role="alert">{error}</p>}
          {habilitado ? (
            <button className="button checkout-submit" type="submit" disabled={enviando}>{enviando ? "Enviando…" : "Pedir cotización"}</button>
          ) : (
            <p className="reserva-en-prueba" role="note">
              Pedidos online en prueba: todavía no se pueden enviar desde la web.{" "}
              <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(resumenWhatsApp)}`} target="_blank" rel="noreferrer">Pedilo por WhatsApp ↗</a>
            </p>
          )}
        </aside>
      </div>
    </form>
  );
}
