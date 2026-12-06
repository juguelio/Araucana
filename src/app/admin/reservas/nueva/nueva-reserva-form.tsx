"use client";

import { ReferralAgencyField } from "@/components/referral-agency-field";

import Link from "next/link";
import { configuredStopPoints, routeStopPoint } from "@/lib/booking/route-stops";
import { RoutePlacePicker } from "@/components/route-place-picker";
import { useEffect, useMemo, useRef, useActionState, useState } from "react";
import { createAdminReservationAction } from "../actions";
import { FieldError } from "../../form-ui";
import { initialAdminFormState } from "../../form-state";
import {
  PassengerFields, QuantityPicker, initialPassenger, validateCheckoutPassenger, type PassengerFieldErrors, type PassengerForm
} from "@/app/reservar/[slug]/passenger-fields";
import { seatsFromFares, type FareCounts } from "@/lib/booking/passenger-fares";
import { reservationPriceOverride } from "@/lib/booking/admin-price";
import type { SalidaOption } from "./salida-picker-utils";
import { ViajeSearchBar, diaCorto, type ClaveTramo } from "./viaje-search-bar";
import { precioDelTramo, terminalDeSubidaATraful, totalDelViaje, unificarLugares, type RutaDelPanel } from "./viaje-utils";
import { useViaje } from "./use-viaje";
import "./salida-picker.css";
import "./alta-template.css";

export type { SalidaOption } from "./salida-picker-utils";

/**
 * Alta manual de reserva con el template del aeropuerto (pedido de Jugue, 18-nov: «adaptá esta página
 * al nuevo template»):
 * - arriba, el recuadro del viaje: Desde ⇄ Hacia y dos fechas (la ida, y la vuelta para agregar);
 * - con las salidas elegidas aparecen solos «Dónde baja» (si la ruta tiene paradas), los pasajeros y
 *   los datos del titular, sin «Continuar»;
 * - al costado, el resumen con el total y un botón que dice qué falta.
 *
 * Con vuelta se crean las dos reservas juntas (mismo pasajero, mismo viaje). Los errores vuelven del
 * server action con el nombre del campo que falló y cada uno se marca en su lugar (#242). Los campos
 * son controlados para que un error no borre lo que ya se cargó.
 *
 * Los datos del titular son **el mismo formulario** que el del aeropuerto (`PassengerFields`, pedido
 * de Jugue, 19-nov: «quiero que sean iguales»): código de país con banderas, nacionalidad con buscador
 * y las mismas validaciones antes de mandar. Como el aeropuerto del panel, el email y el documento son
 * opcionales (19-nov): el alta se guarda igual sin DNI y la reserva queda marcada «Falta documento»
 * hasta que alguien lo complete (#122 pedía exigirlo; el mostrador no siempre lo tiene a mano).
 */
const VACIOS = {
  customPrice: "",
  referredBy: ""
};

type Draft = typeof VACIOS;

const tarifas = [
  { tipo: "full", campo: "passengerCount", etiqueta: "Pasajeros con tarifa completa", minimo: 1 },
  { tipo: "half", campo: "halfFareCount", etiqueta: "Menores de 4 a 8 años · media tarifa", minimo: 0 },
  { tipo: "free", campo: "freeFareCount", etiqueta: "Menores de 4 años · sin cargo", minimo: 0 }
] as const;

function formatPrice(cents: number, currency = "ARS") {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(cents / 100);
}

type NuevaReservaProps = {
  submissionKey: string;
  initialDate?: string;
  schedules: SalidaOption[];
  rutas?: RutaDelPanel[];
  /** El recorrido del servicio elegido arriba (pantalla única de «Reservar», 19-nov). */
  inicio?: { origen: string; destino: string } | null;
  /** El aeropuerto en Desde/Hacia (pantalla única de «Reservar», 19-nov). */
  aeropuerto?: React.ComponentProps<typeof ViajeSearchBar>["aeropuerto"];
  /** El corporativo desde el que se abrió la reserva: viene escrito en «Derivada por» (5-dic). */
  agencia?: string;
  unified?: boolean;
  confirmSmaTerminal?: boolean;
};

export function NuevaReservaForm({ schedules: salidasCrudas, rutas: rutasCrudas = [], inicio = null, aeropuerto = null, agencia = "",
  unified = false, confirmSmaTerminal = false, submissionKey, initialDate }: NuevaReservaProps) {
  // Un nombre por lugar (con o sin tilde es el mismo) y todas las rutas activas, aunque no tengan
  // salidas cargadas (19-nov: «te están faltando rutas»).
  const { salidas: schedules, rutas } = useMemo(() => unificarLugares(salidasCrudas, rutasCrudas), [salidasCrudas, rutasCrudas]);
  const [state, formAction, pending] = useActionState(createAdminReservationAction, initialAdminFormState);
  const [claveDeAlta] = useState(submissionKey);
  const [draft, setDraft] = useState<Draft>({ ...VACIOS, referredBy: agencia });
  const [pasajero, setPasajero] = useState<PassengerForm>(initialPassenger);
  const formRef = useRef<HTMLFormElement>(null);
  // Los errores vienen del servidor o de revisar el pasajero antes de mandar (como el aeropuerto); cada
  // uno se borra cuando se corrige su campo.
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [mensajeLocal, setMensajeLocal] = useState("");
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    setErrores(state.status === "error" ? state.fieldErrors : {});
    setMensajeLocal("");
  }, [state]);
  const cantidadErrores = Object.keys(errores).length;
  const mensaje = mensajeLocal || state.message;

  function actualizarPasajero(nombre: keyof PassengerForm, valor: string) {
    setPasajero((actual) => ({ ...actual, [nombre]: valor }));
    setErrores((actual) => {
      if (!actual[nombre]) return actual;
      const siguiente = { ...actual };
      delete siguiente[nombre];
      return siguiente;
    });
  }

  /** Antes de mandar, el pasajero se revisa igual que en el aeropuerto: el error queda en su campo. */
  function revisarAntesDeMandar(event: React.FormEvent<HTMLFormElement>) {
    if (!viajeListo || faltaTerminal) {
      event.preventDefault();
      terminalRef.current?.focus();
      return;
    }
    const encontrados = validateCheckoutPassenger(pasajero, true, true);
    const cantidad = Object.keys(encontrados).length;
    if (!cantidad) return;
    event.preventDefault();
    setErrores(encontrados as Record<string, string>);
    setMensajeLocal(cantidad > 1 ? `Hay ${cantidad} datos del pasajero para revisar.` : Object.values(encontrados)[0] ?? "Revisá los datos del pasajero.");
    setIntento((n) => n + 1);
  }

  const { barra, origen, destino, salidaIda, salidaVuelta, vuelta, viajeListo, moneda, paradaIda, paradaVuelta,
    setParadaIda, setParadaVuelta, rutaSinSalidas } = useViaje(schedules, rutas, inicio, { dia: initialDate });
  const terminalRef = useRef<HTMLInputElement>(null);
  const [terminalConfirmada, setTerminalConfirmada] = useState(false);
  const puntoDeSubida = confirmSmaTerminal ? terminalDeSubidaATraful(salidaIda) : null;
  const faltaTerminal = Boolean(puntoDeSubida && !terminalConfirmada);
  // Los pasajeros.
  const [pasajerosPorTarifa, setPasajerosPorTarifa] = useState<FareCounts>({ full: 1, half: 0, free: 0 });
  const { half: media, free: sinCargo } = pasajerosPorTarifa;
  const lugares = seatsFromFares(pasajerosPorTarifa);


  // Lugares: nunca más que los libres de las salidas elegidas.
  const maxLugares = Math.max(1, Math.min(24, salidaIda?.availableSeats ?? 24, salidaVuelta?.availableSeats ?? 24));
  useEffect(() => {
    setPasajerosPorTarifa((actual) => {
      if (seatsFromFares(actual) <= maxLugares) return actual;
      const full = Math.min(actual.full, maxLugares);
      const half = Math.min(actual.half, maxLugares - full);
      const free = Math.min(actual.free, maxLugares - full - half);
      return { full, half, free };
    });
  }, [maxLugares]);

  function actualizarCantidad(tipo: keyof FareCounts, valor: number) {
    setPasajerosPorTarifa((actual) => ({ ...actual, [tipo]: valor }));
    setErrores((actual) => {
      if (!tarifas.some(({ campo }) => actual[campo])) return actual;
      const siguiente = { ...actual };
      for (const { campo } of tarifas) delete siguiente[campo];
      return siguiente;
    });
  }

  const tramosDelPrecio = [
    ...(salidaIda ? [{ salida: salidaIda, parada: paradaIda }] : []),
    ...(salidaVuelta ? [{ salida: salidaVuelta, parada: paradaVuelta }] : [])
  ];
  const total = totalDelViaje(tramosDelPrecio, { lugares, media, sinCargo });
  const precioManual = reservationPriceOverride(draft.customPrice, draft.referredBy);
  const precioAjustado = precioManual !== undefined;

  const campo = (name: keyof Draft) => ({
    name,
    value: draft[name],
    "aria-invalid": Boolean(errores[name]),
    "aria-describedby": errores[name] ? `error-${name}` : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setDraft((prev) => ({ ...prev, [name]: event.target.value }))
  });

  useEffect(() => {
    if (!cantidadErrores) return;
    const primero = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!primero) return;
    primero.focus();
    primero.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [state, intento, cantidadErrores]);

  // Con el viaje listo aparecen las secciones de abajo: la barra queda arriba y ellas justo debajo
  // (como en el aeropuerto: no se pierde de vista lo que se eligió).
  const listoAntes = useRef(viajeListo);
  useEffect(() => {
    if (viajeListo && !listoAntes.current) {
      const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      formRef.current?.querySelector<HTMLElement>(".trip-search")?.scrollIntoView({ behavior: suave ? "smooth" : "auto", block: "start" });
    }
    listoAntes.current = viajeListo;
  }, [viajeListo]);

  // El documento no entra acá: el alta se puede guardar sin DNI (19-nov) y la reserva queda marcada.
  const datosListos = Boolean(pasajero.firstName.trim() && pasajero.lastName.trim() && pasajero.phone.trim());
  const etapas = [
    { titulo: "El viaje", hecha: viajeListo && !faltaTerminal },
    { titulo: "Pasajeros", hecha: viajeListo },
    { titulo: "Datos del titular", hecha: viajeListo && datosListos }
  ];
  const activa = etapas.findIndex((etapa) => !etapa.hecha);

  /** El botón del resumen dice qué falta; si falta una salida, abre ese casillero de la barra. */
  function abrirCasillero(clave: ClaveTramo) {
    const boton = formRef.current?.querySelector<HTMLButtonElement>(`[data-campo="${clave}"]`);
    boton?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (boton?.getAttribute("aria-expanded") !== "true") boton?.click();
  }

  const routePoints = useMemo(() => configuredStopPoints(rutas), [rutas]);
  const conParadas = [
    salidaIda?.stopFares?.length ? { clave: "ida" as const, salida: salidaIda, parada: paradaIda, cambiar: setParadaIda } : null,
    salidaVuelta?.stopFares?.length ? { clave: "vuelta" as const, salida: salidaVuelta, parada: paradaVuelta, cambiar: setParadaVuelta } : null
  ].filter((tramo) => tramo !== null);

  return (
    <form className="checkout-layout alta-template" action={formAction} onSubmit={revisarAntesDeMandar} ref={formRef} noValidate>
      <input type="hidden" name="submissionKey" value={claveDeAlta} />
      <div className="checkout-main">
        <section className="form-panel checkout-panel">
          <ol className="wizard-steps checkout-progress" aria-label="Pasos de la reserva">
            {etapas.map((etapa, i) => (
              <li key={etapa.titulo} data-active={activa === i} data-done={etapa.hecha} aria-current={activa === i ? "step" : undefined}>
                <span>{etapa.hecha ? "✓" : i + 1}</span>
                {etapa.titulo}
              </li>
            ))}
          </ol>

          {mensaje && (
            <div className="form-alert error" role="alert" id="alta-resumen">
              <p>{mensaje}</p>
              {cantidadErrores > 1 && (
                <ul>
                  {Object.entries(errores).map(([name, mensaje]) => (
                    <li key={name}>
                      <a href={`#campo-${name}`} onClick={(event) => {
                        event.preventDefault();
                        const campo = formRef.current?.querySelector<HTMLElement>(`#campo-${name}[tabindex], [name="${name}"]:not([type="hidden"])`);
                        campo?.focus();
                      }}>{mensaje}</a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="alta-viaje-head">
            <p className="eyebrow">El viaje</p>
            <h2 className="route-title">{vuelta.activa ? "Ida y vuelta" : "Sólo ida"}</h2>
            {!unified && <p className="muted">Tocá cada recuadro: desde dónde sale, adónde va, y el día y la salida. La vuelta se suma con «Agregar vuelta».</p>}
          </div>

          <ViajeSearchBar {...barra} aeropuerto={aeropuerto} rutaSinSalidas={rutaSinSalidas} recorridoElegido={unified}
            onDia={(tramo, dia) => {
              if (tramo === "ida") setTerminalConfirmada(false);
              barra.onDia(tramo, dia);
            }}
            onSalida={(tramo, id) => {
              if (tramo === "ida" && id !== salidaIda?.id) setTerminalConfirmada(false);
              barra.onSalida(tramo, id);
            }} />
          <input type="hidden" name="scheduleId" value={salidaIda?.id ?? ""} />
          {vuelta.activa ? <input type="hidden" name="returnScheduleId" value={salidaVuelta?.id ?? ""} /> : null}
          <FieldError id="error-scheduleId" message={errores.scheduleId} />
          <FieldError id="error-returnScheduleId" message={errores.returnScheduleId} />

          {puntoDeSubida && (
            <label className="checkbox-row">
              <input type="checkbox" ref={terminalRef} checked={terminalConfirmada}
                onChange={event => setTerminalConfirmada(event.target.checked)} />
              Confirmo la subida en la {puntoDeSubida}
            </label>
          )}

          {viajeListo ? (
            <div className="pickup-flow alta-secciones">
              {conParadas.length ? (
                <section className="leg-card" aria-label="Dónde baja">
                  {/* Una sección con su número; la ida y la vuelta van adentro, cada una con su ruta. */}
                  <header className="leg-head">
                    <span className="leg-badge" aria-hidden="true">1</span>
                    <div className="leg-head-text">
                      <span className="leg-kicker">Paradas</span>
                      <h3 className="leg-title">¿Dónde baja?</h3>
                    </div>
                  </header>
                  {conParadas.map((tramo) => (
                    <div key={tramo.clave} className="alta-paradas">
                      <p className="alta-paradas-tramo">
                        <b>{tramo.clave === "ida" ? "Ida" : "Vuelta"}</b> · {tramo.salida.from} → {tramo.salida.to}
                      </p>
                      <RoutePlacePicker field="hacia" pointFor={name => routeStopPoint(name, routePoints)} names={[tramo.salida.to, ...(tramo.salida.stopFares ?? []).map(fare => fare.name)]}
                        current={tramo.parada || tramo.salida.to} onChoose={name => tramo.cambiar(name === tramo.salida.to ? "" : name)} />
                      <div className="alta-paradas-opciones" role="radiogroup" aria-label={`Dónde baja en la ${tramo.clave}`}>
                        {[{ name: "", label: tramo.salida.to, priceCents: tramo.salida.priceCents ?? 0 }, ...(tramo.salida.stopFares ?? []).map((fare) => ({ name: fare.name, label: fare.name, priceCents: fare.priceCents }))].map((opcion) => (
                          <button
                            key={opcion.name || "destino"}
                            type="button"
                            role="radio"
                            aria-checked={tramo.parada === opcion.name}
                            className="alta-parada"
                            onClick={() => tramo.cambiar(opcion.name)}
                          >
                            <b>{opcion.label}</b>
                            <small>{opcion.name ? "Parada en el camino" : "Destino final"} · {formatPrice(opcion.priceCents, tramo.salida.currency)}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </section>
              ) : null}
              <input type="hidden" name="boardingStop" value={salidaIda?.boardingStop ?? ""} />
              <input type="hidden" name="dropoffStop" value={salidaIda?.dropoffStop ?? paradaIda} />
              {vuelta.activa && <input type="hidden" name="returnBoardingStop" value={salidaVuelta?.boardingStop ?? ""} />}
              {vuelta.activa ? <input type="hidden" name="returnDropoffStop" value={salidaVuelta?.dropoffStop ?? paradaVuelta} /> : null}

              <section className="leg-card alta-pasajeros" aria-label="Pasajeros">
                <header className="leg-head">
                  <span className="leg-badge" aria-hidden="true">{conParadas.length ? 2 : 1}</span>
                  <div className="leg-head-text">
                    <span className="leg-kicker">Pasajeros</span>
                    <h3 className="leg-title">¿Cuántos viajan?</h3>
                  </div>
                </header>
                <input type="hidden" name="passengerCount" value={lugares} />
                <input type="hidden" name="halfFareCount" value={media} />
                <input type="hidden" name="freeFareCount" value={sinCargo} />
                <div className="alta-cantidades">
                  {tarifas.map(({ tipo, campo, etiqueta, minimo }) => (
                    <QuantityPicker
                      key={tipo}
                      id={`campo-${campo}`}
                      label={etiqueta}
                      value={pasajerosPorTarifa[tipo]}
                      min={minimo}
                      max={maxLugares - lugares + pasajerosPorTarifa[tipo]}
                      disabled={pending}
                      error={errores[campo]}
                      onChange={(valor) => actualizarCantidad(tipo, valor)}
                    />
                  ))}
                </div>
                <p className="muted alta-nota">
                  Lugares a reservar: <strong>{lugares}</strong>.{" "}
                  {salidaVuelta
                    ? `Quedan ${salidaIda?.availableSeats} libres en la ida y ${salidaVuelta.availableSeats} en la vuelta.`
                    : `Quedan ${salidaIda?.availableSeats} libres en esta salida.`} Los menores de 4 no pagan pero ocupan lugar.
                </p>
                {salidaIda?.bookingMode === "SEATED" && lugares === 1 && !media && !sinCargo ? (
                  <label className="checkbox-row">
                    <input type="checkbox" name="requestDisabilityFare" />
                    Solicitar viaje gratuito por discapacidad
                  </label>
                ) : null}
              </section>

              <section className="leg-card alta-titular" aria-label="Datos del titular">
                <header className="leg-head">
                  <span className="leg-badge" aria-hidden="true">{conParadas.length ? 3 : 2}</span>
                  <div className="leg-head-text">
                    <span className="leg-kicker">Titular</span>
                    <h3 className="leg-title">Datos del pasajero</h3>
                  </div>
                  {datosListos ? <span className="leg-check" aria-label="Datos completos">✓</span> : null}
                </header>
                {/* El mismo formulario del pasajero que el aeropuerto y la reserva web. */}
                <PassengerFields
                  passenger={pasajero}
                  fieldErrors={errores as PassengerFieldErrors}
                  optionalIdentity
                  optionalDocument
                  disabled={pending}
                  onChange={actualizarPasajero}
                />
                {/* Precio y derivado: los mismos campos y textos que el aeropuerto del panel. */}
                <div className="checkout-fields">
                  <ReferralAgencyField value={draft.referredBy} disabled={pending} onChange={name =>
                    setDraft(current => ({ ...current, referredBy: name }))} />
                  <label id="campo-customPrice">
                    Precio total {vuelta.activa ? "del ida y vuelta" : "de la reserva"} ({moneda})
                    <input placeholder={draft.referredBy ? "0" : formatPrice(total, moneda)} inputMode="decimal" disabled={pending} {...campo("customPrice")} />
                    {vuelta.activa && <small>El importe se reparte entre los dos tramos.</small>}
                    <FieldError id="error-customPrice" message={errores.customPrice} />
                  </label>
                </div>
              </section>
            </div>
          ) : null}
        </section>
      </div>

      <aside className="checkout-summary plain-card">
        <p className="eyebrow">Resumen</p>
        <h2 className="route-title">{vuelta.activa ? "Ida y vuelta" : "Reserva"}</h2>
        <div className="summary-list">
          <span>Ida: <strong>{salidaIda ? `${diaCorto(salidaIda.dayKey)} · ${salidaIda.timeLabel}` : "—"}</strong></span>
          <span>Recorrido: <strong>{origen || "—"} → {paradaIda || destino || "—"}</strong></span>
          {vuelta.activa ? (
            <>
              <span>Vuelta: <strong>{salidaVuelta ? `${diaCorto(salidaVuelta.dayKey)} · ${salidaVuelta.timeLabel}` : "—"}</strong></span>
              <span>Recorrido: <strong>{destino} → {paradaVuelta || origen}</strong></span>
            </>
          ) : null}
          <span>Lugares: <strong>{lugares}</strong></span>
          {media ? <span>Menores con media tarifa: <strong>{media}</strong></span> : null}
          {sinCargo ? <span>Menores de 4 sin cargo: <strong>{sinCargo}</strong></span> : null}
          {salidaIda && !precioAjustado ? (
            <span>Tarifa: <strong>
              {formatPrice(precioDelTramo(salidaIda, paradaIda), moneda)} la ida
              {salidaVuelta ? ` · ${formatPrice(precioDelTramo(salidaVuelta, paradaVuelta), moneda)} la vuelta` : ""}, por persona
            </strong></span>
          ) : null}
          {precioAjustado ? <span>Precio total ajustado por administración</span> : null}
        </div>
        <strong className="price">{salidaIda && precioManual !== null ? formatPrice(precioManual ?? total, moneda) : "—"}</strong>
        {!salidaIda ? (
          <button className="button checkout-submit" type="button" onClick={() => abrirCasillero("ida")}>Elegí la salida de ida</button>
        ) : vuelta.activa && !salidaVuelta ? (
          <button className="button checkout-submit" type="button" onClick={() => abrirCasillero("vuelta")}>Elegí la salida de la vuelta</button>
        ) : faltaTerminal ? (
          <button className="button checkout-submit" type="button" onClick={() => terminalRef.current?.focus()}>Confirmá la parada de subida</button>
        ) : (
          <button className="button checkout-submit" type="submit" disabled={pending}>
            {pending ? "Guardando…" : vuelta.activa ? "Crear ida y vuelta" : "Crear reserva"}
          </button>
        )}
        <Link className="ghost-button alta-cancelar" href="/admin/reservas">Cancelar</Link>
      </aside>
    </form>
  );
}
