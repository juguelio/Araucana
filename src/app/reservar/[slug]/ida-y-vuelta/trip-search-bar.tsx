"use client";

import { BookingRouteFieldsContext } from "@/components/booking-route-panel";

import { horaEfectivaDelVuelo, horarioVisibleDelVuelo } from "@/lib/airport/effective-time";
import { TemporalField } from "@/components/temporal/temporal-field";
import { Fragment, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { IconoAvion, IconoPin } from "@/components/route-place-icons";
import { RouteSwapButton } from "@/components/route-swap-button";
import { RoutePlacePicker } from "@/components/route-place-picker";
import Link from "next/link";
import "@/components/private-trip-search.css";
import { PrivateAirportChoiceContext, PrivateAirportContext, PrivateItineraryContext } from "../private-airport-context";
import { airportLocalDay, avisoItinerario, reliableEstimate } from "@/lib/airport/data-quality";
import { tramoDeVuelo } from "@/lib/airport/airports";
import { airlineName } from "@/lib/airport/airlines";
import { AirlineBadge } from "@/components/airline-badge";

/**
 * Barra de búsqueda al estilo de los buscadores de vuelos (pedido de Jugue, 17-nov: «como en Kiwi»,
 * pensado para alguien de 70 años). Cuatro campos grandes —Desde, Hacia, Ida y Vuelta— y cada uno
 * abre debajo su propio panel: los lugares, o los días y los vuelos. Todo se elige tocando; no hay
 * que escribir nada.
 *
 * Sirve para **uno o dos tramos**: el ida y vuelta usa dos y la reserva de un solo tramo usa uno
 * (ahí el paso anterior —las tres tarjetas— ya eligió el sentido). Con un tramo:
 * - no se muestran el botón «Invertir» ni el panel «¿Invertir el viaje?» (no hay orden que invertir);
 * - Desde/Hacia se ven pero **no se tocan**: el sentido lo fijó la tarjeta del paso 1 y permitir
 *   cambiarlo acá dejaría el formulario elegido por un lado y el vuelo por otro. Para cambiarlo se
 *   vuelve al paso 1.
 */

export type Sentido = "ARRIVAL" | "DEPARTURE";
export type Orden = Sentido;

export type VueloOpcion = {
  id: string;
  number: string;
  airline: string | null;
  origin?: string | null;
  source?: string;
  scheduledAt: string;
  estimatedAt: string | null;
  available: number | null;
};

export type TramoDeLaBarra = {
  sentido: Sentido;
  /** «Ida» o «Vuelta»: el lugar del tramo en el viaje. */
  etapa: string;
  /** «Llegada a Chapelco» / «Salida desde San Martín». */
  titulo: string;
  pregunta: string;
  fecha: string;
  /** El primer día que se puede elegir ("" = sin límite). */
  minimo: string;
  opciones: VueloOpcion[];
  elegido: string;
  cargando: boolean;
};

type Lugar = "CPC" | "SMA";
type Campo = "desde" | "hacia" | "alojamiento" | "paradas-ida" | "paradas-vuelta" | Sentido;

/**
 * Las dos puntas del viaje se listan en Desde y en Hacia, pero **nunca el mismo lugar en las dos**:
 * con San Martín elegido como salida, «¿Adónde va?» ofrecía «San Martín de los Andes» (un viaje de
 * un lugar a sí mismo). Se ofrece el otro extremo y nada más (20-nov).
 */
export function lugaresDelPanel(otro: Lugar): Lugar[] {
  return (["CPC", "SMA"] as const).filter((lugar) => lugar !== otro);
}

const LUGARES: Record<Lugar, { nombre: string; detalle: string }> = {
  CPC: { nombre: "Aeropuerto Chapelco", detalle: "El aeropuerto (CPC)" },
  SMA: { nombre: "San Martín de los Andes", detalle: "Te buscamos o te dejamos donde estés" }
};

const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const DIAS_LARGOS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function aFecha(dia: string) {
  const [y, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function aClave(fecha: Date) {
  return fecha.toISOString().slice(0, 10);
}

function sumarDias(dia: string, dias: number) {
  const fecha = aFecha(dia);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return aClave(fecha);
}

/** «mar 17 nov». */
export function diaCorto(dia: string) {
  const fecha = aFecha(dia);
  return `${DIAS[fecha.getUTCDay()]} ${fecha.getUTCDate()} ${MESES[fecha.getUTCMonth()]}`;
}

function diaLargo(dia: string) {
  const fecha = aFecha(dia);
  return `${DIAS_LARGOS[fecha.getUTCDay()]} ${fecha.getUTCDate()}/${String(fecha.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Hora de Argentina (UTC−3, sin horario de verano). */
export function hora(iso: string) {
  return new Date(new Date(iso).getTime() - 3 * 3600 * 1000).toISOString().slice(11, 16);
}

function resumenDelVuelo(vuelo: VueloOpcion) {
  const vigente = horaEfectivaDelVuelo(vuelo);
  return {
    dia: diaCorto(airportLocalDay(new Date(vigente))),
    horario: `${hora(vigente)}${reliableEstimate(vuelo) ? " (est.)" : ""} ${vuelo.number}`
  };
}

function hoyEnArgentina() {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Qué orden queda si en «Desde» o «Hacia» se elige un lugar. */
export function ordenPara(campo: "desde" | "hacia", lugar: Lugar): Orden {
  if (campo === "desde") return lugar === "CPC" ? "ARRIVAL" : "DEPARTURE";
  return lugar === "SMA" ? "ARRIVAL" : "DEPARTURE";
}

function IconoCalendario() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}

/**
 * Un lugar de otro servicio en Desde/Hacia (pantalla única de «Reservar», 19-nov): Villa Traful,
 * Villa La Angostura… Elegirlo lleva al alta por salida de ese recorrido, en la misma pantalla.
 */
export type LugarDeOtroServicio = { nombre: string; detalle: string; href: string; scroll?: boolean; point?: PickupPoint };

export function TripSearchBar({
  orden, tramos, routeSlug, confirmarCambio = false,
  onPedirOrden, onConfirmarCambio, onCancelarCambio, onFecha, onVuelo, agregarVuelta, quitarVueltaHref, lugaresExtra,
  onAbrirVuelos, locale = "es", abrirLaVuelta = false, openFirstFlight = false, flightOnly, unified = false, edicionDeVuelo
}: {
  /** Edición administrativa: cada extremo abre el selector que le corresponde. */
  edicionDeVuelo?: { lugar: string; alojamiento: ReactNode; errorDeCarga?: ReactNode; pieDeVuelos?: ReactNode };
  unified?: boolean;
  /** El sentido del viaje: define Desde/Hacia. Sin esto (un solo tramo) sale del único tramo. */
  orden?: Orden;
  /** Los tramos en el orden del viaje: uno (reserva simple) o dos (ida y vuelta). */
  tramos: TramoDeLaBarra[];
  routeSlug?: string;
  locale?: "es" | "en" | "pt";
  /** Pedir un orden: si cambia y ya hay vuelos elegidos, el formulario pregunta antes. */
  onPedirOrden?: (orden: Orden) => void;
  /** Pregunta «¿Invertir el viaje?» abierta: sólo existe con dos tramos. */
  confirmarCambio?: boolean;
  onConfirmarCambio?: () => void;
  onCancelarCambio?: () => void;
  onAbrirVuelos?: () => void;
  onFecha: (sentido: Sentido, fecha: string) => void;
  onVuelo: (sentido: Sentido, id: string) => void;
  /**
   * Un tramo: el segundo casillero de fecha es la vuelta, apagada. Tocarlo lleva al ida y vuelta con lo
   * ya elegido (pedido de Jugue, 18-nov: «que los selectores de fecha siempre sean dos»).
   */
  agregarVuelta?: { href: string; detalle?: string };
  /** Ida y vuelta: la cruz arriba a la derecha de la vuelta la saca y lleva a la reserva de un tramo. */
  quitarVueltaHref?: string;
  /**
   * Panel: los lugares de las rutas por salida, para reservar todo desde la misma pantalla (19-nov:
   * «que eso esté ya en el nombre de los lugares… cuando haya más rutas va a estar muy cluttered»).
   * `desde` se ofrece siempre; `hacia`, cuando sale de San Martín.
   */
  lugaresExtra?: { desde: LugarDeOtroServicio[]; hacia: LugarDeOtroServicio[] };
  /**
   * Se llegó desde «Agregar vuelta» (`?abrir=vuelta`): el segundo tramo abre su panel solo.
   * Antes el primer toque sólo agregaba la vuelta y había que tocar de nuevo para ver los vuelos
   * (pedido de Jugue, 20-nov).
   */
  abrirLaVuelta?: boolean;
  openFirstFlight?: boolean;
  flightOnly?: { remove?: () => void };
}) {
  const t = (es: string, en: string, pt: string) => locale === "en" ? en : locale === "pt" ? pt : es;
  const id = useId();
  const privateCheckout = useContext(PrivateAirportContext);
  const routeFields = useContext(BookingRouteFieldsContext);
  const itinerary = useContext(PrivateItineraryContext);
  const privateChoice = useContext(PrivateAirportChoiceContext);
  const raiz = useRef<HTMLDivElement>(null);
  const initialLeg = abrirLaVuelta ? tramos[1] : openFirstFlight ? tramos[0] : undefined;
  const [abierto, setAbierto] = useState<Campo | null>(initialLeg?.sentido ?? (privateCheckout ? "paradas-ida" : null));
  /** El primer día de la tira de cada tramo: se corre de a una semana con las flechas. */
  const [inicioTira, setInicioTira] = useState<Partial<Record<Sentido, string>>>({});
  /**
   * El tramo al que se acaba de pasar solo (con la ida elegida se abre la vuelta). Mientras siga abierto,
   * el panel lo anuncia bien a la vista (pedido de Jugue, 18-nov: «la transición tiene que ser mucho más notable»).
   */
  const [recienPaso, setRecienPaso] = useState<Sentido | null>(
    abrirLaVuelta && tramos.length > 1 ? tramos[1].sentido : null
  );

  // Llegada desde «Agregar vuelta»: se baja hasta la vuelta para que el panel entre a la vista.
  useEffect(() => {
    if (!abrirLaVuelta) return;
    const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    raiz.current?.querySelector<HTMLElement>("[data-abierto]")
      ?.scrollIntoView({ behavior: suave ? "smooth" : "auto", block: "center" });
  }, [abrirLaVuelta]);

  // Con un solo tramo el sentido es el del tramo; con dos manda el orden del viaje.
  const sentidoBase: Sentido = orden ?? tramos[0]?.sentido ?? "ARRIVAL";
  const desde: Lugar = sentidoBase === "ARRIVAL" ? "CPC" : "SMA";
  const hacia: Lugar = sentidoBase === "ARRIVAL" ? "SMA" : "CPC";
  /**
   * Desde/Hacia se editan si el formulario deja cambiar el sentido (`onPedirOrden`). Desde el 18-nov
   * la reserva de un tramo también: es el mismo recuadro que el ida y vuelta, con las mismas flechas.
   */
  const lugaresFijos = !onPedirOrden && !lugaresExtra;
  const editandoVuelo = Boolean(edicionDeVuelo);
  const soloVuelo = Boolean(flightOnly);

  // Al cerrar el panel, los controles de abajo se mueven. Esperar al clic permite activarlos con ese mismo toque.
  useEffect(() => {
    if (!abierto) return;
    function afuera(event: MouseEvent) {
      if (soloVuelo && event.target instanceof Element && event.target.closest('[role="option"]') &&
        event.target.closest(".private-trip-row") === raiz.current?.closest(".private-trip-row")) return;
      if (!editandoVuelo && raiz.current && !raiz.current.contains(event.target as Node)) setAbierto(null);
    }
    function tecla(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('[role="combobox"][aria-expanded="true"]')) return;
      const campo = abierto;
      setAbierto(null);
      raiz.current?.querySelector<HTMLButtonElement>(`[data-private-panel="${campo}"], [data-campo="${campo}"]`)?.focus();
    }
    document.addEventListener("click", afuera, true);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("click", afuera, true);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto, editandoVuelo, soloVuelo]);

  // Al abrir un panel, el foco va a lo que está elegido (o a lo primero), para seguir con el teclado.
  useEffect(() => {
    if (!abierto) return;
    const panel = raiz.current?.querySelector<HTMLElement>(".trip-search-panel");
    const firstInput = abierto.startsWith("paradas-") ? panel?.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled])') : null;
    const destino = firstInput ?? panel?.querySelector<HTMLElement>("[aria-pressed='true'], [aria-checked='true']") ??
      panel?.querySelector<HTMLElement>("button:not([disabled])");
    if (!soloVuelo) destino?.focus({ preventScroll: !firstInput });
  }, [abierto, soloVuelo]);

  // Al pasar solo a la vuelta, la pantalla se acomoda: el casillero de la vuelta arriba y el panel debajo,
  // con el anuncio a la vista (en el celular quedaba tapado por el encabezado del sitio).
  useEffect(() => {
    if (!recienPaso) return;
    const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    raiz.current?.querySelector<HTMLElement>(`[data-campo="${recienPaso}"]`)
      ?.scrollIntoView({ behavior: suave ? "smooth" : "auto", block: "start" });
  }, [recienPaso]);

  function alternar(campo: Campo) {
    if ((campo === "ARRIVAL" || campo === "DEPARTURE") && campo !== abierto) onAbrirVuelos?.();
    if (confirmarCambio) onCancelarCambio?.();
    setRecienPaso(null);
    setAbierto((actual) => (actual === campo ? null : campo));
  }

  function elegirLugar(campo: "desde" | "hacia", lugar: Lugar) {
    const nuevo = ordenPara(campo, lugar);
    if (nuevo !== sentidoBase) onPedirOrden?.(nuevo);
    // Se sigue al campo siguiente, como en Kiwi: de «Desde» a «Hacia», y de «Hacia» al día de ida
    // (el tramo de ida es siempre el del orden elegido). Si hay que confirmar, el panel espera.
    if (campo === "hacia") onAbrirVuelos?.();
    setAbierto(campo === "desde" ? "hacia" : nuevo);
  }

  function elegirVuelo(tramo: TramoDeLaBarra, vueloId: string) {
    onVuelo(tramo.sentido, vueloId);
    if (edicionDeVuelo) return;
    // Después de la ida se abre la vuelta, si todavía no tiene vuelo; si no (o si es un solo
    // tramo), se cierra.
    const otro = tramos.find((t) => t.sentido !== tramo.sentido);
    const siguiente = tramo === tramos[0] && otro && !otro.elegido ? otro.sentido : null;
    setAbierto(siguiente);
    setRecienPaso(siguiente);
  }

  const tramoAbierto = tramos.find((tramo) => tramo.sentido === abierto) ?? null;
  const panelId = `${id}-panel`;
  const hoy = hoyEnArgentina();

  function campoLugar(campo: "desde" | "hacia") {
    const lugar = campo === "desde" ? desde : hacia;
    const esCampoVuelo = Boolean(edicionDeVuelo) && lugar === "CPC";
    const vuelo = esCampoVuelo ? tramos[0].opciones.find(opcion => opcion.id === tramos[0].elegido) : null;
    const contenido = (
      <>
        <span className="trip-search-label">{campo === "desde" ? t("Desde", "From", "Origem") : t("Hacia", "To", "Destino")}</span>
        <span className="trip-search-chip">
          {lugar === "CPC" ? <IconoAvion /> : <IconoPin />}
          {edicionDeVuelo && lugar === "SMA"
            ? <span className="trip-search-transfer-place" title={edicionDeVuelo.lugar}>{edicionDeVuelo.lugar}</span>
            : LUGARES[lugar].nombre}
        </span>
        {esCampoVuelo && <small className="trip-search-airport-flight">{vuelo
          ? `${vuelo.number} · ${horarioVisibleDelVuelo(vuelo, { indicarEstimada: true })}` : "Elegir vuelo"} ▾</small>}
        {edicionDeVuelo && lugar === "SMA" && <small className="trip-search-airport-flight">Cambiar alojamiento&nbsp;▾</small>}
      </>
    );
    // Sin `onPedirOrden` el sentido no se puede cambiar acá: el lugar se muestra como dato del viaje.
    if (edicionDeVuelo) {
      const panel = esCampoVuelo ? sentidoBase : "alojamiento";
      return <button type="button" className="trip-search-field trip-search-place" data-campo={panel}
        data-abierto={abierto === panel || undefined} aria-expanded={abierto === panel}
        aria-controls={panelId} onClick={() => alternar(panel)}>{contenido}</button>;
    }
    if (lugaresFijos) {
      return (
        <div className="trip-search-field trip-search-place" data-campo={campo} data-fijo="true">
          {contenido}
        </div>
      );
    }
    const options = lugaresDelPanel(campo === "desde" ? hacia : desde);
    const extras = campo === "desde" ? lugaresExtra?.desde : desde === "SMA" ? lugaresExtra?.hacia : [];
    return (
      <div className="trip-search-field trip-search-place" data-abierto={abierto === campo || undefined}>
        <button
          type="button"
          className="trip-search-place trip-place-trigger"
          data-campo={campo}
          data-abierto={abierto === campo || undefined}
          aria-expanded={abierto === campo}
          aria-controls={panelId}
          onClick={() => alternar(campo)}
        >
          {contenido}
        </button>
        <RoutePlacePicker current={LUGARES[lugar].nombre} field={campo} locale={locale}
          names={[...options.map(option => LUGARES[option].nombre), ...(extras ?? []).map(extra => extra.nombre)]}
          pointFor={name => extras?.find(extra => extra.nombre === name)?.point}
          linkFor={name => extras?.find(extra => extra.nombre === name)}
          onChoose={(name) => {
            const option = options.find(option => LUGARES[option].nombre === name);
            if (option) elegirLugar(campo, option);
          }} />
      </div>
    );
  }

  function campoTramo(tramo: TramoDeLaBarra, quitarHref?: string) {
    const vuelo = tramo.opciones.find((opcion) => opcion.id === tramo.elegido) ?? null;
    const resumen = vuelo && resumenDelVuelo(vuelo);
    return (
      <div key={tramo.sentido} className="trip-search-leg-slot">
        <button
          type="button"
          className="trip-search-field trip-search-leg"
          data-con-cruz={quitarHref || flightOnly?.remove ? "true" : undefined}
          data-campo={tramo.sentido}
          data-abierto={abierto === tramo.sentido || undefined}
          data-listo={Boolean(vuelo) || undefined}
          data-siguiente={(recienPaso === tramo.sentido && abierto === tramo.sentido) || undefined}
          aria-expanded={abierto === tramo.sentido}
          aria-controls={panelId}
          onClick={() => alternar(tramo.sentido)}
        >
          <span className="trip-search-label">{tramo.etapa === "Ida" ? t("Ida", "Outbound", "Ida") : tramo.etapa === "Vuelta" ? t("Vuelta", "Return", "Volta") : tramo.etapa} · {tramo.sentido === "ARRIVAL" ? t("Llegada", "Arrival", "Chegada") : t("Salida", "Departure", "Partida")}</span>
          <span className="trip-search-value">
            {/* Con el vuelo elegido, el logo de la aerolínea dice más que el calendario. */}
            {vuelo ? <AirlineBadge code={vuelo.airline} size={28} /> : <IconoCalendario />}
            <span>
              {resumen?.dia ?? diaCorto(tramo.fecha)}
              {/* El « · » se esconde en el celular, donde la hora y el vuelo van en su propio renglón. */}
              {resumen
                ? <b><span className="trip-search-sep"> · </span>{resumen.horario}</b>
                : <em><span className="trip-search-sep"> · </span>{t("elegir vuelo", "choose flight", "escolher voo")}</em>}
            </span>
          </span>
        </button>
        {/* La cruz es hermana del botón (no puede ir adentro de otro botón). */}
        {flightOnly?.remove && <button type="button" className="trip-search-remove" aria-label="Quitar vuelta" onClick={flightOnly.remove}>✕</button>}
        {quitarHref ? (
          <Link
            href={quitarHref}
            scroll={false}
            className="trip-search-remove"
            aria-label="Sacar la vuelta y reservar un solo tramo"
            title="Sacar la vuelta"
          >
            <span aria-hidden="true">✕</span>
          </Link>
        ) : null}
      </div>
    );
  }

  /** La vuelta que todavía no está: se ve apagada y se toca para sumarla. */
  function campoAgregarVuelta(oferta: { href: string; detalle?: string }) {
    const otro: Sentido = sentidoBase === "ARRIVAL" ? "DEPARTURE" : "ARRIVAL";
    return (
      <Link href={oferta.href} scroll={false} className="trip-search-field trip-search-leg trip-search-add" data-vacio="true">
        <span className="trip-search-label">{t("Vuelta", "Return", "Volta")} · {otro === "ARRIVAL" ? t("Llegada", "Arrival", "Chegada") : t("Salida", "Departure", "Partida")}</span>
        <span className="trip-search-value">
          <span className="trip-search-add-icon" aria-hidden="true">+</span>
          <span>{t("Agregar vuelta", "Add return", "Adicionar volta")}</span>
        </span>
        {oferta.detalle ? <small className="trip-search-add-detail">{oferta.detalle}</small> : null}
      </Link>
    );
  }

  function panelLugar(campo: "desde" | "hacia") {
    const actual = campo === "desde" ? desde : hacia;
    const otro = campo === "desde" ? hacia : desde;
    const opciones = lugaresDelPanel(otro);
    return (
      <>
        <p className="trip-search-panel-title">{campo === "desde" ? t("¿Desde dónde sale?", "Where are you leaving from?", "De onde você sai?") : t("¿Adónde va?", "Where are you going?", "Para onde você vai?")}</p>
        <div className="trip-search-places" role="radiogroup" aria-label={campo === "desde" ? t("Desde", "From", "Origem") : t("Hacia", "To", "Destino")}>
          {opciones.map((lugar) => (
            <button
              key={lugar}
              type="button"
              role="radio"
              aria-checked={actual === lugar}
              className="trip-search-option"
              onClick={() => elegirLugar(campo, lugar)}
            >
              <span className="trip-search-option-icon">{lugar === "CPC" ? <IconoAvion /> : <IconoPin />}</span>
              <span className="trip-search-option-text">
                <b>{LUGARES[lugar].nombre}</b>
                <small>{LUGARES[lugar].detalle}</small>
              </span>
              {actual === lugar ? <span className="trip-search-tick" aria-hidden="true">✓</span> : null}
            </button>
          ))}
          {/* Los lugares de las rutas por salida: llevan a ese recorrido, en la misma pantalla. */}
          {(campo === "desde" ? lugaresExtra?.desde ?? [] : desde === "SMA" ? lugaresExtra?.hacia ?? [] : []).map((otro) => (
            <Link key={otro.href} href={otro.href} scroll={otro.scroll ?? false} className="trip-search-option" role="radio" aria-checked={false}>
              <span className="trip-search-option-icon"><IconoPin /></span>
              <span className="trip-search-option-text">
                <b>{otro.nombre}</b>
                <small>{otro.detalle}</small>
              </span>
            </Link>
          ))}
        </div>
      </>
    );
  }

  function panelTramo(tramo: TramoDeLaBarra) {
    const minimo = tramo.minimo || "";
    const pedido = inicioTira[tramo.sentido] ?? (minimo && tramo.fecha < minimo ? minimo : tramo.fecha);
    const inicio = minimo && pedido < minimo ? minimo : pedido;
    const dias = Array.from({ length: 7 }, (_, i) => sumarDias(inicio, i));
    const anterior = sumarDias(inicio, -7);
    const puedeVolver = !minimo || sumarDias(inicio, -1) >= minimo;
    const mover = (desdeDia: string) => setInicioTira((actual) => ({ ...actual, [tramo.sentido]: desdeDia }));
    const indice = tramos.indexOf(tramo);
    const previo = indice > 0 ? tramos[indice - 1] : null;
    const vueloPrevio = previo?.opciones.find((opcion) => opcion.id === previo.elegido) ?? null;
    const resumenPrevio = recienPaso === tramo.sentido && vueloPrevio ? resumenDelVuelo(vueloPrevio) : null;
    return (
      <>
        {/* Con la ida recién elegida, la vuelta se anuncia: lo que ya quedó listo y lo que sigue. */}
        {previo && resumenPrevio ? (
          <div className="trip-search-handoff" role="status">
            <span className="trip-search-handoff-check" aria-hidden="true">✓</span>
            <span className="trip-search-handoff-text">
              <b>{previo.etapa} lista</b>
              <span>{resumenPrevio.dia} · {resumenPrevio.horario}</span>
            </span>
          </div>
        ) : null}
        {tramos.length > 1 ? (
          <p className="trip-search-panel-kicker">
            {resumenPrevio ? `Ahora, la ${tramo.etapa.toLowerCase()}` : `Tramo ${indice + 1} de ${tramos.length} · ${tramo.etapa}`}
          </p>
        ) : null}
        <p className="trip-search-panel-title">{tramo.titulo}</p>
        {tramo.pregunta && <p className="trip-search-panel-help">{tramo.pregunta}</p>}

        <div className="trip-day-heading"><p className="trip-search-step">1. El día</p>
          <TemporalField kind="date" value={tramo.fecha} min={minimo} pickerLabel={t("Ver calendario", "View calendar", "Ver calendário")}
            onValueChange={dia => { if (dia) { mover(dia); if (dia !== tramo.fecha) onFecha(tramo.sentido, dia); } }} />
        </div>
        <div className="trip-search-days">
          <button type="button" className="trip-search-arrow" aria-label="Días anteriores" disabled={!puedeVolver}
            onClick={() => mover(minimo && anterior < minimo ? minimo : anterior)}>‹<span className="trip-search-arrow-text"> Días anteriores</span></button>
          <div className="trip-search-day-list">
            {dias.map((dia) => {
              const fecha = aFecha(dia);
              return (
                <button
                  key={dia}
                  type="button"
                  className="trip-search-day"
                  aria-pressed={dia === tramo.fecha}
                  aria-label={`${diaLargo(dia)}${dia === hoy ? ", hoy" : ""}`}
                  onClick={() => { if (dia !== tramo.fecha) onFecha(tramo.sentido, dia); }}
                >
                  <small>{dia === hoy ? "hoy" : DIAS[fecha.getUTCDay()]}</small>
                  <b>{fecha.getUTCDate()}</b>
                  <small>{MESES[fecha.getUTCMonth()]}</small>
                </button>
              );
            })}
          </div>
          <button type="button" className="trip-search-arrow" aria-label="Días siguientes"
            onClick={() => mover(sumarDias(inicio, 7))}><span className="trip-search-arrow-text">Días siguientes </span>›</button>
        </div>

        <p className="trip-search-step">2. El vuelo del {diaLargo(tramo.fecha)}</p>
        {edicionDeVuelo?.errorDeCarga ?? (tramo.cargando ? (
          <p className="trip-search-empty" role="status">Buscando vuelos…</p>
        ) : tramo.opciones.length === 0 ? (
          <p className="trip-search-empty">
            {tramos.length === 1 || privateCheckout || !routeSlug
              ? "No hay vuelos para reservar ese día. Probá otro día."
              : <>
                  No hay vuelos para reservar ese día. Probá otro día, o si su vuelo no figura, reservá ese tramo solo desde{" "}
                  <Link className="table-link" href={unified && quitarVueltaHref ? quitarVueltaHref : `/reservar/${routeSlug}?date=${tramo.fecha}`}>la reserva de un tramo</Link>.
                </>}
          </p>
        ) : (
          <div className="trip-search-flights">
            {tramo.opciones.map((vuelo) => {
              const elegido = vuelo.id === tramo.elegido;
              // `origin` es el otro extremo del vuelo en los dos sentidos: «desde Aeroparque» / «hacia Aeroparque».
              const detalle = [
                reliableEstimate(vuelo) && t("Hora estimada", "Estimated time", "Horário estimado"),
                airlineName(vuelo.airline), tramoDeVuelo({ direction: tramo.sentido, origin: vuelo.origin })
              ]
                .filter(Boolean).join(" · ");
              return (
                <button
                  key={vuelo.id}
                  type="button"
                  className="trip-search-flight"
                  aria-pressed={elegido}
                  onClick={() => elegirVuelo(tramo, vuelo.id)}
                >
                  <b className="trip-search-flight-time">{horarioVisibleDelVuelo(vuelo)}</b>
                  {/* Logo de la aerolínea (pedido de Jugue, 17-nov): se reconoce antes que el número. */}
                  <AirlineBadge code={vuelo.airline} size={44} />
                  <span className="trip-search-flight-text">
                    <b>Vuelo {vuelo.number}</b>
                    {detalle ? <small>{detalle}</small> : null}
                    {vuelo.source === "ITINERARIO" ? <small>{avisoItinerario}</small> : null}
                  </span>
                  <span className="trip-search-flight-seats">
                    {elegido ? "✓ Elegido" : flightOnly || privateCheckout || vuelo.available === null ? "Elegir vuelo" : `${vuelo.available} ${vuelo.available === 1 ? "lugar" : "lugares"}`}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </>
    );
  }

  function botonInvertir() {
    return onPedirOrden ? (
      <RouteSwapButton
        label={unified ? "Invertir origen y destino" : "Invertir: cambiar desde y hacia"}
        disabled={routeFields?.pending}
        onClick={() => {
          setAbierto(null);
          if (unified && routeFields) routeFields.swap();
          else onPedirOrden(sentidoBase === "ARRIVAL" ? "DEPARTURE" : "ARRIVAL");
        }}
      />
    ) : null;
  }

  const openAirportField = useCallback((side: "from" | "to" | null) => {
    setAbierto(side === "from" ? "desde" : side === "to" ? "hacia" : null);
    setRecienPaso(null);
  }, []);

  function lugarPrivado(campo: "desde" | "hacia", tramo: TramoDeLaBarra, indice: number) {
    const aeropuerto = campo === (tramo.sentido === "ARRIVAL" ? "desde" : "hacia");
    const clave = indice === 0 ? "paradas-ida" : "paradas-vuelta";
    const contenido = <>
      <span className="trip-search-label">{campo === "desde" ? "Desde" : "Hacia"}</span>
      <span className="trip-search-chip">{aeropuerto ? <IconoAvion /> : <IconoPin />}
        <span id={aeropuerto ? undefined : panelId + clave}>{aeropuerto ? LUGARES.CPC.nombre : privateCheckout?.placeLabel(indice, tramo.sentido)}</span>
      </span>
    </>;
    if (aeropuerto && routeFields) {
      return routeFields.airportField({ side: campo === "desde" ? "from" : "to", stop: privateCheckout?.firstStop(indice, tramo.sentido),
        open: abierto === campo, onOpenChange: openAirportField, children: contenido });
    }
    if (aeropuerto) return <div className="trip-search-field trip-search-place" data-fijo="true" data-campo={campo}>{contenido}</div>;
    return <button type="button" className="trip-search-field trip-search-place"
      aria-label={campo === "desde" ? "Desde" : "Hacia"} aria-describedby={panelId + clave} data-campo={campo} data-private-panel={clave} data-abierto={abierto === clave || undefined}
      aria-controls={panelId} aria-expanded={abierto === clave} onClick={() => alternar(clave)}>
      {contenido}
      <small className="trip-place-map-hint">Ubicar en el mapa</small>
    </button>;
  }

  const indicePrivado = abierto === "paradas-ida" ? 0 : abierto === "paradas-vuelta" ? 1 : -1;
  const tramoPrivado = privateCheckout && tramos[indicePrivado];
  const tituloParadas = tramoPrivado ? `${tramoPrivado.etapa} · ${tramoPrivado.sentido === "ARRIVAL" ? "Dónde bajan" : "Dónde se buscan"}` : "";

  return (
    <div className="trip-search" ref={raiz} data-flight-only={flightOnly ? true : undefined}>
      {flightOnly ? campoTramo(tramos[0]) : privateCheckout ? (
        <div className="trip-search-bar private-trip-bar" data-tramos={tramos.length}>
          {tramos.map((tramo, i) => (
            <Fragment key={tramo.sentido}>
              <div className="private-trip-row" data-private-leg={i === 0 ? "ida" : "vuelta"}>
                <div className="trip-search-places-row">
                  {lugarPrivado("desde", tramo, i)}
                  {i === 0 && botonInvertir()}
                  {lugarPrivado("hacia", tramo, i)}
                </div>
                {campoTramo(tramo, i === 1 ? quitarVueltaHref : undefined)}
              </div>
              {i === 0 && itinerary?.rows}
            </Fragment>
          ))}
          <div className="private-trip-tools">
            {privateChoice}
            <div className="private-trip-actions">
              {itinerary && <button type="button" className="trip-search-add-return" disabled={itinerary.full}
                onClick={() => { setAbierto(null); setRecienPaso(null); itinerary.add(); }}>
                <span aria-hidden="true">+</span> Agregar parada
              </button>}
              {tramos.length === 1 && agregarVuelta && <Link className="trip-search-add-return" scroll={false} href={agregarVuelta.href}>
                <span aria-hidden="true">+</span> Agregar vuelta
              </Link>}
            </div>
          </div>
        </div>
      ) : (
        <div className="trip-search-bar" data-tramos={tramos.length} data-unified={unified || undefined}>
          {!unified && <div className="trip-search-places-row">
            {campoLugar("desde")}
            {/* Invertir: con dos tramos cambia el orden del viaje; con uno, pasa de llegada a salida. */}
            {botonInvertir()}
            {campoLugar("hacia")}
          </div>}
          {!unified && privateChoice}
          {/* Siempre dos fechas, mitad y mitad: ida y vuelta, o la ida y la vuelta para agregar. */}
          {!edicionDeVuelo && <div className="trip-search-dates">
            {tramos.map((tramo, indice) => campoTramo(tramo, indice === 1 ? quitarVueltaHref : undefined))}
            {tramos.length === 1 && agregarVuelta ? campoAgregarVuelta(agregarVuelta) : null}
          </div>}
          {unified && privateChoice}
        </div>
      )}

      {confirmarCambio && onConfirmarCambio && onCancelarCambio ? (
        <div className="trip-search-confirm" role="alert">
          <p><strong>¿Invertir el viaje?</strong> Los vuelos que ya eligió se borran y hay que elegirlos de nuevo.</p>
          <div className="trip-search-confirm-actions">
            <button type="button" className="button" onClick={() => { onConfirmarCambio(); setAbierto(null); }}>Sí, invertir</button>
            <button type="button" className="ghost-button" onClick={onCancelarCambio}>No, dejarlo así</button>
          </div>
        </div>
      ) : null}

      {abierto && !(privateCheckout && (abierto === "desde" || abierto === "hacia")) && !confirmarCambio && (indicePrivado < 0 || tramoPrivado) ? (
        <div
          // La clave cambia con el campo: al pasar de la ida a la vuelta el panel vuelve a entrar, con su animación.
          key={`panel-${abierto}`}
          className="trip-search-panel" data-temporal-overlay-root
          id={panelId}
          role="group"
          data-paso={recienPaso && abierto === recienPaso ? "siguiente" : undefined}
          aria-label={abierto === "alojamiento" ? "Alojamiento del pasajero" : tituloParadas || (tramoAbierto ? tramoAbierto.titulo : abierto === "desde" ? t("Desde", "From", "Origem") : t("Hacia", "To", "Destino"))}
        >
          {!edicionDeVuelo && <button type="button" className="trip-search-close" aria-label="Cerrar" onClick={() => setAbierto(null)}>✕</button>}
          {tramoPrivado && privateCheckout ? (
            <>
              <p className="trip-search-panel-title">{tituloParadas}</p>
              {privateCheckout.renderPlaces(indicePrivado, tramoPrivado.sentido)}
              <button type="button" className="button private-trip-done" onClick={() => {
                setAbierto(null);
                raiz.current?.querySelector<HTMLButtonElement>(`[data-private-panel="${abierto}"]`)?.focus();
              }}>Listo</button>
            </>
          ) : abierto === "alojamiento" ? edicionDeVuelo?.alojamiento
            : abierto === "desde" || abierto === "hacia" ? panelLugar(abierto) : tramoAbierto ? panelTramo(tramoAbierto) : null}
          {tramoAbierto && edicionDeVuelo?.pieDeVuelos}
        </div>
      ) : null}
    </div>
  );
}
