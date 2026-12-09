"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { agencyTripsPath, referenceSchema, type AgencyTripReceipt, type ReceivedChange } from "@/lib/agency-trips/contract";
import { MAX_STORED_PASSENGERS } from "@/lib/booking/passenger-fares";
import { statuses } from "@/lib/special-trips/data";
import { WidgetTripForm } from "./trip-form";
import styles from "./widget.module.css";

type Intent = { reference: string; passengers: number; key: string };
type Operation = "buscar" | "crear" | "corregir";

export function AgencyWidget({ id, initialReference }: { id: string; initialReference: string }) {
  const [grant, setGrant] = useState("");
  const [reference, setReference] = useState(initialReference);
  const [trip, setTrip] = useState<AgencyTripReceipt | null>(null);
  const [available, setAvailable] = useState(false);
  const [message, setMessage] = useState("Abriendo el widget…");
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState("");
  const opened = useRef(false);
  const intent = useRef<Intent | null>(null);
  const storageKey = `araucana.agencia.${id}.pedido`;
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    const url = new URL(location.href);
    const ticket = new URLSearchParams(url.hash.slice(1)).get("inicio");
    url.hash = "";
    history.replaceState(history.state, "", url);
    if (!ticket) {
      setMessage("Abrí el widget desde el panel de tu agencia.");
      return;
    }
    async function activate() {
      try {
        const response = await fetch(`/agencias/widget/${id}/sesion`, {
          method: "POST", credentials: "omit", cache: "no-store", headers: { Authorization: `Bearer ${ticket}` }
        });
        if (response.status === 401) {
          setMessage("El enlace venció o ya se usó. Volvé a abrir el widget desde el panel de tu agencia.");
          return;
        }
        if (!response.ok) throw new Error();
        const session = await response.json() as { grant: string };
        setGrant(session.grant);
        setMessage("");
      } catch {
        setMessage("Falló la conexión. Volvé a abrir el widget desde el panel de tu agencia.");
      }
    }
    void activate();
  }, [id]);

  function selectReference(value: string) {
    setReference(value);
    setTrip(null);
    setAvailable(false);
    setCount("");
    setMessage("");
  }
  function rememberReference(value: string) {
    const url = new URL(location.href);
    url.searchParams.set("referencia", value);
    history.replaceState(history.state, "", url);
  }
  function newTrip() {
    const value = crypto.randomUUID();
    selectReference(value);
    rememberReference(value);
    setAvailable(true);
  }
  async function send(operation: Operation, data?: unknown) {
    if (!grant || busy) return;
    if (!referenceSchema.safeParse(reference).success) {
      setMessage("Ingresá una referencia de hasta 100 letras, números, puntos, guiones o guiones bajos."); return;
    }
    rememberReference(reference);
    setBusy(true);
    setMessage("");
    const path = operation === "crear" ? agencyTripsPath : `${agencyTripsPath}/${encodeURIComponent(reference)}${operation === "corregir" ? "/cambios-de-pasajeros" : ""}`;
    try {
      const response = await fetch(path, {
        method: operation === "buscar" ? "GET" : "POST", credentials: "omit", cache: "no-store",
        headers: { Authorization: `Bearer ${grant}`, "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data)
      });
      const result = await response.json() as { viaje?: AgencyTripReceipt; pedido?: ReceivedChange; error?: { code: string; message: string; fields?: Record<string, string> } };
      if (!response.ok || !result.viaje) {
        if (response.status === 401) {
          setGrant("");
          setTrip(null);
          setAvailable(false);
          setMessage(`La sesión terminó. Volvé a abrir el widget desde el panel de tu agencia y consultá la referencia ${reference}.`);
          return;
        }
        if (operation === "buscar" && result.error?.code === "REFERENCIA_LIBRE") { setTrip(null); setAvailable(true); }
        const field = Object.entries(result.error?.fields ?? {})[0];
        setMessage(field ? `${field[0]} · ${field[1]}` : result.error?.message ?? "No se pudo completar la operación.");
        return;
      }
      setTrip(result.viaje);
      setAvailable(false);
      if (operation === "corregir" && result.pedido) {
        setCount("");
        intent.current = null;
        try { sessionStorage.removeItem(storageKey); } catch { /* El navegador puede restringir el almacenamiento del iframe. */ }
        setMessage(`Pedido ${result.pedido.numero} · ${result.pedido.estado}.`);
      } else { setMessage(response.status === 201 ? "Viaje creado." : "Viaje recuperado."); }
    } catch { setMessage("No llegó la respuesta. Consultá la referencia o reintentá el mismo envío."); }
    finally { setBusy(false); }
  }
  function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const passengers = Number(count);
    if (!intent.current) {
      try { intent.current = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as Intent | null; } catch { /* Sólo la memoria es necesaria. */ }
    }
    if (!intent.current || intent.current.reference !== reference || intent.current.passengers !== passengers) {
      intent.current = { reference, passengers, key: crypto.randomUUID() };
      try { sessionStorage.setItem(storageKey, JSON.stringify(intent.current)); } catch { /* Se conserva en memoria. */ }
    }
    void send("corregir", { clave: intent.current.key, pasajeros: passengers });
  }
  return <>
    <p role="status" aria-live="polite">{message}</p>
    {grant && <form onSubmit={event => { event.preventDefault(); void send("buscar"); }} aria-label="Buscar salida">
      <label>Referencia de la salida<input value={reference} maxLength={100} disabled={busy} onChange={event => selectReference(event.target.value.trim())} /></label>
      <div className="form-actions">
        <button className="ghost-button" type="submit" disabled={busy || !reference}>Consultar salida</button>
        <button className="ghost-button" type="button" disabled={busy} onClick={newTrip}>Nueva salida</button>
      </div>
    </form>}
    {available && <WidgetTripForm key={reference} reference={reference} disabled={!grant || busy} submit={input => { void send("crear", input); }} />}
    {trip && <section aria-label="Viaje de la agencia" className={styles.summary}>
      <h2>Salida {trip.referencia}</h2>
      <p>Número de viaje <output>{trip.numero}</output> · {statuses[trip.estado as keyof typeof statuses] ?? trip.estado}</p>
      <p>Pasajeros vigentes <strong>{trip.pasajeros ?? "Sin informar"}</strong></p>
      <ol>{trip.tramos.map((leg, index) => <li key={index}>{[leg.origen, leg.destino].filter(Boolean).join(" → ")} {leg.descripcion}
        {leg.salida && ` · ${leg.salida.replace("T", " ")} (${leg.zona})`}</li>)}</ol>
      {trip.pedidos.length > 0 && <><h3>Pedidos de pasajeros</h3><ul>{trip.pedidos.map(row =>
        <li key={row.numero}>{row.pasajeros} pasajeros · {row.estado} · {row.numero}</li>)}</ul></>}
      <form onSubmit={change}>
        <label>Nuevo total de pasajeros<input type="number" min={1} max={MAX_STORED_PASSENGERS} step={1} required disabled={busy}
          value={count} onChange={event => setCount(event.target.value)} /></label>
        <button className="button" disabled={!grant || busy}>{trip.primeraNaveAsignada ? "Solicitar cambio a Administración" : "Actualizar pasajeros"}</button>
      </form>
    </section>}
  </>;
}
