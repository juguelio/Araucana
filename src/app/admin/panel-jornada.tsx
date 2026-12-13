"use client";

/**
 * El Panel operativo: la Jornada del día (o la agenda de la semana o del mes) con lo que falta cubrir,
 * qué nave puede «aprovechar la vuelta» y la línea de tiempo por nave o por chofer.
 *
 * El diseño y la idea son de la maqueta del Panel (Codex, 1-dic). Acá corre sobre la Jornada real
 * (`cargarJornada`) y asigna con el selector de siempre (`ServiceCrewButton`), que guarda en la fuente
 * de cada servicio con sus chequeos (cruces con salidas, vuelos, especiales, Chapelco y escolares).
 * Las sugerencias del Panel son eso: sugerencias.
 */
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useMemo, useOptimistic, useRef, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { useInicioContinuo } from "@/components/admin-list/scroll-continuo";
import { Paginador } from "@/components/admin-list/paginador";
import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import { ChipsDeFiltro } from "@/components/modulo/modulo";
import { paginar } from "@/lib/admin/list-order";
import { diasDeSemana, fechaUTC, lunesDe, sumarDias } from "@/lib/school-runs/week";
import { diasDelServicio, sinNave, type AreaJornada, type ServicioDeJornada } from "@/lib/operations/jornada";
import { absenceLabel } from "@/lib/driver/absences";
import { AlertarRecurso } from "./alertas-del-panel";
import { chequeoDelDia, type Restricciones } from "./panel-chequeo";
import { ChequeoDelDia, HojasDelDia } from "./panel-chequeo-vista";
import { avisosDeRegreso, type AvisoRegreso } from "./panel-regresos";
import { armarPlan, opcionesDeRegreso, proyectarDisponibilidad, type ChoferPanel, type ContextoPanel, type NavePanel, type Propuesta, type Turno } from "./panel-disponibilidad";
import {
  AREAS_DEL_PANEL, ETIQUETA_AREA, alternarArea, ahoraEnArgentina, buscarRecursos, diasDelMes, hora, horaPlan, hrefPanel, parametrosPanel,
  type Agrupacion, type Vista
} from "./panel-datos";
import "@/components/weekly-calendar/weekly-calendar.css";

export type NaveDelPanel = NavePanel & { internalNumber: string | null; licensePlate: string | null };
export type Vencimiento = { dia: string; vehicleId: string; nave: string; que: string };
/** Una ausencia de chofer (vacaciones, licencia, franco pedido) entre dos días, ambos incluidos. */
export type Ausencia = { driverId: string; desde: string; hasta: string; motivo: string; aprobada: boolean };

type Contexto = { dia: string; vista: Vista; area: AreaJornada[]; recursos: Agrupacion; busqueda: string };
type Seleccion = { servicio: ServicioDeJornada; nave?: string };

const fechaCompleta = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });
const diaCorto = new Intl.DateTimeFormat("es-AR", { weekday: "short", timeZone: "UTC" });
const mesLargo = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });
const ARRASTRE = "application/x-araucana-panel";
const RECURSOS_POR_PAGINA = 12;
const RELOJ_MS = 30_000;
const REFRESCO_MS = 5 * 60_000;
const DOS_HORAS = 120;

const minutosDelDia = (dia: string, instante: number) => (instante - Date.parse(`${dia}T00:00:00-03:00`)) / 60_000;
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function FiltrosDeServicio({ dia, vista, area, recursos, busqueda }: Contexto) {
  const router = useRouter();
  const [, transicion] = useTransition();
  const [marcadas, marcar] = useOptimistic(area);
  function filtrar(siguiente: AreaJornada[]) {
    transicion(() => {
      marcar(siguiente);
      router.push(hrefPanel(dia, vista, siguiente, recursos, busqueda), { scroll: false });
    });
  }
  return <div role="group" aria-label="Tipos de servicio" className="panel-servicios">
    <span>Servicios</span>
    <button type="button" aria-pressed={!marcadas.length} onClick={() => filtrar([])}>Todos</button>
    {AREAS_DEL_PANEL.map((id) => <button key={id} data-area={id} type="button" aria-pressed={marcadas.includes(id)}
      aria-label={`${marcadas.includes(id) ? "Quitar" : "Ver"} ${ETIQUETA_AREA[id]}`} onClick={() => filtrar(alternarArea(marcadas, id))}>
      {ETIQUETA_AREA[id]}{marcadas.includes(id) && <span aria-hidden="true"> ✓</span>}</button>)}
  </div>;
}

export function BuscadorDeRecursos({ dia, vista, area, recursos, busqueda }: Contexto) {
  const router = useRouter();
  const parametros = parametrosPanel(dia, vista, area, recursos);
  return <form className="flights-date panel-jornada-buscar" role="search" aria-label="Recursos del Panel" method="get" action="/admin"
    onSubmit={(event) => {
      event.preventDefault();
      const texto = String(new FormData(event.currentTarget).get("q") ?? "").trim();
      router.push(hrefPanel(dia, vista, area, recursos, texto), { scroll: false });
    }}>
    {Array.from(parametros, ([clave, valor]) => <input type="hidden" name={clave} key={clave} value={valor} />)}
    <input key={busqueda} name="q" type="search" maxLength={80} aria-label="Buscar nave o chofer"
      placeholder="Buscar nave, interno o chofer" defaultValue={busqueda} />
    <button className="button" type="submit">Buscar</button>
    {busqueda && <Link className="ghost-button" href={hrefPanel(dia, vista, area, recursos)} scroll={false}>Limpiar</Link>}
  </form>;
}

function Agenda({ dia, area, vista, recursos, busqueda, serviciosDe, vencimientosDe, ausentesDe, hoy, coincidencias }: Contexto & {
  vista: "semana" | "mes"; serviciosDe: (dia: string) => ServicioDeJornada[]; vencimientosDe: (dia: string) => Vencimiento[];
  ausentesDe: (dia: string) => Ausencia[]; hoy: string;
  coincidencias: ReturnType<typeof buscarRecursos>;
}) {
  const mensual = vista === "mes";
  const dias = mensual ? diasDelMes(dia) : diasDeSemana(lunesDe(dia));
  const titulo = mensual ? mesLargo.format(fechaUTC(dia)!) : "Agenda de la semana";
  const cards = dias.map((fecha) => {
    const fechaDia = fechaUTC(fecha)!;
    const href = hrefPanel(fecha, "dia", area, recursos, busqueda);
    const visibles = serviciosDe(fecha).filter((s) => (!area.length || area.includes(s.area)) && (!busqueda || s.unidades.some((u) =>
      coincidencias.naves.has(u.vehicleId) || (u.driverId && coincidencias.choferes.has(u.driverId)))));
    const faltan = busqueda ? [] : visibles.filter(sinNave);
    const vencen = vencimientosDe(fecha).filter((v) => !busqueda || coincidencias.naves.has(v.vehicleId));
    const ausentes = busqueda ? 0 : ausentesDe(fecha).filter((a) => a.aprobada).length;
    const aviso = faltan.length ? `${faltan.length} sin nave` : vencen.length ? `Vence ${vencen[0].que}` : "";
    const cuenta = visibles.length ? plural(visibles.length, "servicio", "servicios") : "Sin servicios";
    const etiqueta = [fechaCompleta.format(fechaDia), cuenta, faltan.length ? `${faltan.length} sin nave` : "",
      ...vencen.map((v) => `Vence ${v.que} · ${v.nave}`), ausentes ? plural(ausentes, "chofer ausente", "choferes ausentes") : ""].filter(Boolean).join(" · ");
    if (mensual) return <Link key={fecha} href={href} className="weekly-calendar-day panel-jornada-mes-dia"
      aria-label={etiqueta} data-today={fecha === hoy} data-alerta={Boolean(aviso)}>
      <header><strong>{fechaDia.getUTCDate()}</strong></header>
      <span className="panel-jornada-mes-total">{cuenta}</span>
      <span className="panel-jornada-mes-num" aria-hidden="true">{visibles.length || ""}</span>
      {aviso && <small className="panel-jornada-mes-aviso">{aviso}</small>}
    </Link>;
    return <article key={fecha} className="weekly-calendar-day" aria-label={etiqueta} data-today={fecha === hoy}>
      <header><span>{diaCorto.format(fechaDia)}</span><strong>{fechaDia.getUTCDate()}</strong></header>
      <p className="weekly-calendar-count">{cuenta}{ausentes ? ` · ${plural(ausentes, "chofer ausente", "choferes ausentes")}` : ""}</p>
      <div className="weekly-calendar-cards">
        {faltan.slice(0, 4).map((s) => <Link key={s.clave} href={href} className="weekly-calendar-card">
          <span className="weekly-calendar-kicker">{s.turnoDeclarado ?? (s.sinHorario ? "Sin horario" : horaPlan(fecha, minutosDelDia(fecha, s.desde)))} · {ETIQUETA_AREA[s.area]}</span>
          <strong>{s.titulo}</strong>
          <span className="weekly-calendar-status" data-tone="warning">Sin nave</span>
        </Link>)}
        {faltan.length > 4 && <Link href={href} className="weekly-calendar-card"><strong>y {faltan.length - 4} más sin nave</strong></Link>}
        {vencen.map((v) => <Link key={`${v.vehicleId}:${v.que}`} href={`/admin/naves/${v.vehicleId}`} className="weekly-calendar-card">
          <strong>Vence {v.que} · {v.nave}</strong>
        </Link>)}
        {!faltan.length && visibles.slice(0, 2).map((s) => <Link key={s.clave} href={href} className="weekly-calendar-card">
          <span>{s.turnoDeclarado ?? (s.sinHorario ? "Sin horario" : horaPlan(fecha, minutosDelDia(fecha, s.desde)))} · {ETIQUETA_AREA[s.area]}</span><strong>{s.titulo}{s.demora
            ? <span className="panel-demora" data-tono={s.demora.minutos > 0 ? "atrasado" : "adelantado"}>{s.demora.minutos > 0 ? `+${s.demora.minutos}′` : `${s.demora.minutos}′`}</span> : null}</strong>
        </Link>)}
      </div>
      <Link className="weekly-calendar-day-link" href={href}>Ver el día →</Link>
    </article>;
  });

  return <section className="admin-section panel-jornada-agenda" aria-label={titulo}>
    <h2 className="panel-jornada-titulo-calendario">{titulo}</h2>
    <p className="panel-ayuda">Cada día con sus servicios y los vencimientos de papeles. Para asignar, entrá al día con «Ver el día».</p>
    {mensual ? <div className="panel-jornada-mes" aria-label="Calendario mensual">
      {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => <span key={d} className="muted panel-jornada-dia-semana">{d}</span>)}
      {Array.from({ length: (fechaUTC(dias[0])!.getUTCDay() + 6) % 7 }, (_, index) => <div key={`vacio-${index}`} aria-hidden="true" />)}
      {cards}
    </div> : <div className="weekly-calendar-scroll" role="region" aria-label="Calendario semanal"><div className="weekly-calendar-grid">{cards}</div></div>}
  </section>;
}

/** La jornada diaria actualiza el reloj y refresca la agenda cada cinco minutos. */
function useAhora(inicial: number, activo: boolean, pausado: boolean) {
  const router = useRouter();
  const [ahora, setAhora] = useState(inicial);
  useEffect(() => {
    if (!activo) return;
    const tic = () => setAhora(Date.now());
    tic();
    const reloj = window.setInterval(tic, RELOJ_MS);
    const refresco = window.setInterval(() => {
      if (!pausado && document.visibilityState === "visible") router.refresh();
    }, REFRESCO_MS);
    return () => { window.clearInterval(reloj); window.clearInterval(refresco); };
  }, [activo, pausado, router]);
  return ahora;
}

/** Avisa una sola vez al llegar la hora mientras se está trabajando en otra parte de la jornada. */
function AvisoDeLiberacion({ libres }: { libres: AvisoRegreso[] }) {
  const anteriores = useRef<Set<string> | null>(null);
  const [nuevas, setNuevas] = useState<string[]>([]);
  const clave = (a: AvisoRegreso) => a.nave.id + ":" + a.desde;
  useEffect(() => {
    const vistas = anteriores.current;
    const actuales = new Set(libres.map(clave));
    anteriores.current = actuales;
    if (!vistas) return;
    const nuevas = Array.from(actuales).filter((id) => !vistas.has(id));
    if (nuevas.length) setNuevas((previas) => [...new Set([...previas, ...nuevas])]);
  }, [libres]);
  const avisar = libres.filter((a) => nuevas.includes(clave(a)));
  return <div role="status">{avisar.length > 0 && <aside className="panel-liberacion-aviso">
    <strong>{avisar.length === 1 ? `${avisar[0].nave.name} se liberó en ${avisar[0].destino} según la agenda`
      : `${avisar.length} naves se liberaron según la agenda`}</strong>
    <a className="table-link" href="#regresos" onClick={() => setNuevas([])}>Ver regresos</a>
    <button type="button" className="table-link" onClick={() => setNuevas([])}>Cerrar aviso</button>
  </aside>}</div>;
}

export function PanelJornada({ vista, dia, area, recursos, busqueda, pagina, servicios, naves, choferes, traslados, vencimientos, ausencias, ahora: ahoraInicial,
  restricciones = { naves: {}, choferes: {} }, telefonos = {}, alertas }: Contexto & {
  pagina: number; servicios: ServicioDeJornada[]; naves: NaveDelPanel[]; choferes: ChoferPanel[]; traslados: Record<string, number>;
  vencimientos: Vencimiento[]; ausencias: Ausencia[]; ahora: number;
  /** Papeles vencidos de naves y choferes a la fecha del día (los calcula el servidor). */
  restricciones?: Restricciones;
  /** WhatsApp de cada chofer (la ficha del chofer), para mandarle la hoja del día. */
  telefonos?: Record<string, string | null>;
  /** Las alertas operativas: en el día van arriba, al lado del chequeo. */
  alertas?: ReactNode;
}) {
  const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
  const [incluirSinServicios, setIncluirSinServicios] = useState(false);
  const [lineaDeTiempo, setLineaDeTiempo] = useState(true);
  const [sobre, setSobre] = useState<string | null>(null);
  const ahora = useAhora(ahoraInicial, vista === "dia", seleccion !== null);
  const hoy = ahoraEnArgentina(ahora).dia;

  // Al guardar, la acción vuelve al Panel con un aviso: la URL cambia y el selector se cierra.
  const query = useSearchParams().toString();
  const desde = useInicioContinuo(pagina, 0);
  const queryPrevia = useRef(query);
  useEffect(() => {
    if (queryPrevia.current !== query && !desde) setSeleccion(null);
    queryPrevia.current = query;
  }, [query, desde]);

  const porDia = useMemo(() => {
    const mapa = new Map<string, ServicioDeJornada[]>();
    for (const servicio of servicios) {
      for (const fecha of servicio.sinHorario ? [new Date(servicio.desde - 3 * 3_600_000).toISOString().slice(0, 10)] : diasDelServicio(servicio)) {
        mapa.set(fecha, [...(mapa.get(fecha) ?? []), servicio]);
      }
    }
    return mapa;
  }, [servicios]);
  const serviciosDe = (fecha: string) => porDia.get(fecha) ?? [];
  const vencimientosDe = (fecha: string) => vencimientos.filter((v) => v.dia === fecha);
  const ausentesDe = (fecha: string) => ausencias.filter((a) => a.desde <= fecha && fecha <= a.hasta);
  const coincidencias = useMemo(() => buscarRecursos(busqueda, naves, choferes), [busqueda, naves, choferes]);

  if (vista !== "dia") return <Agenda vista={vista} dia={dia} area={area} recursos={recursos} busqueda={busqueda}
    serviciosDe={serviciosDe} vencimientosDe={vencimientosDe} ausentesDe={ausentesDe} hoy={hoy} coincidencias={coincidencias} />;

  const ctx: ContextoPanel = { naves, choferes, traslados };
  const nombreNave = new Map(naves.map((n) => [n.id, n.name]));
  const nombreChofer = (id: string | null | undefined) => (id && choferes.find((c) => c.id === id)?.label) || "Sin chofer";
  /** Los dos choferes de la nave, si el viaje lleva segundo: «Ana Prueba y Beto Ejemplo». */
  const nombresDe = (unidad?: ServicioDeJornada["unidades"][number]) => {
    if (!unidad) return "Sin chofer";
    const nombres = [unidad.driverId, unidad.coDriverId].filter((id): id is string => Boolean(id)).map((id) => nombreChofer(id));
    return nombres.length ? nombres.join(" y ") : "Sin chofer";
  };
  const esHoy = dia === hoy;
  // Hoy, ahora; otro día, cómo arranca (si viene) o cómo terminó (si ya pasó).
  const aLas = esHoy ? ahoraEnArgentina(ahora).minutos : dia > hoy ? 0 : 1440;
  const momento = esHoy ? `a las ${hora(aLas)}` : dia > hoy ? "al empezar el día" : "al terminar el día";

  const plan = armarPlan(servicios, dia);
  const delDia = serviciosDe(dia);
  const visibles = delDia.filter((s) => !area.length || area.includes(s.area));
  const pendientes = visibles.filter(sinNave);
  const flota = proyectarDisponibilidad(plan, dia, aLas, ctx);
  const libres = flota.filter((d) => !d.activo && d.destino).length;
  const avisos = avisosDeRegreso(servicios, dia, ahora, ctx).filter(({ servicio, nave, chofer }) =>
    (!area.length || area.includes(servicio.area)) && (!busqueda || coincidencias.naves.has(nave.id) || Boolean(chofer && coincidencias.choferes.has(chofer))));
  const libresParaRegreso = avisos.filter((a) => a.desde <= ahora);
  const revisar = visibles.filter((s) => dia >= hoy && s.area === "especiales" && s.unidades.length &&
    (!s.destino || !s.origen || s.llegadaItinerario == null) && s.unidades.some((u) => !busqueda ||
      coincidencias.naves.has(u.vehicleId) ||
      Boolean([u.driverId, u.coDriverId].some((id) => id && coincidencias.choferes.has(id)))));
  const opciones = (dia < hoy ? [] : opcionesDeRegreso(armarPlan(pendientes, dia), plan, dia, aLas, ctx)).filter(({ par, turno }) =>
    (!busqueda || coincidencias.naves.has(par.nave) || coincidencias.choferes.has(par.chofer)) &&
    !ausencias.some((a) => a.aprobada && a.driverId === par.chofer && a.desde <= ahoraEnArgentina(turno.servicio.hasta - 1).dia && a.hasta >= dia) &&
    !delDia.some((s) => s.sinHorario && s.unidades.some((u) => u.vehicleId === par.nave || u.driverId === par.chofer)));
  const conPropuesta = new Set(opciones.map(({ turno }) => turno.servicio.clave));

  const porNave = recursos === "naves";
  const porServicio = recursos === "servicios";
  const etiquetaFilas = porServicio ? "servicios" : recursos;
  const servicioPorClave = new Map(visibles.map((s) => [s.clave, s]));
  /** La unidad involucra al recurso de la fila: en la vista de choferes, también como segundo chofer. */
  const involucra = (unidad: ServicioDeJornada["unidades"][number], id: string) =>
    porNave ? unidad.vehicleId === id : (unidad.driverId === id || unidad.coDriverId === id);
  const deLaFila = (id: string) => porServicio ? [servicioPorClave.get(id)!] : visibles.filter((s) => s.unidades.some((u) => involucra(u, id)));
  const ids = new Set<string>(porNave ? coincidencias.naves : coincidencias.choferes);
  if (busqueda) {
    for (const unidad of visibles.flatMap((s) => s.unidades)) {
      if (porNave ? [unidad.driverId, unidad.coDriverId].some((id) => id && coincidencias.choferes.has(id)) : coincidencias.naves.has(unidad.vehicleId)) {
        if (porNave) { ids.add(unidad.vehicleId); continue; }
        for (const id of [unidad.driverId, unidad.coDriverId]) if (id && coincidencias.choferes.has(id)) ids.add(id);
      }
    }
  }
  // Primero las que trabajan (por hora del primer servicio), después las libres.
  const primerServicio = (id: string) => Math.min(...deLaFila(id).filter((s) => !s.sinHorario).map((s) => s.desde), Infinity);
  const filas = porServicio ? visibles.filter((s) => !busqueda || s.unidades.some((u) =>
    coincidencias.naves.has(u.vehicleId) || Boolean([u.driverId, u.coDriverId].some((id) => id && coincidencias.choferes.has(id)))))
    .sort((a, b) => AREAS_DEL_PANEL.indexOf(a.area) - AREAS_DEL_PANEL.indexOf(b.area) || a.desde - b.desde || a.clave.localeCompare(b.clave))
    .map((s) => ({ id: s.clave, label: s.corto, seats: 0 })) : (porNave ? naves.map((n) => ({ id: n.id, label: n.name, seats: n.seats })) : choferes.map((c) => ({ ...c, seats: 0 })))
    .filter((fila) => (!busqueda || ids.has(fila.id)) && (!area.length || incluirSinServicios || deLaFila(fila.id).length > 0))
    .sort((a, b) => primerServicio(a.id) - primerServicio(b.id) || a.label.localeCompare(b.label, "es"));
  const listado = paginar(filas, pagina, RECURSOS_POR_PAGINA);

  const filasVisibles = desde ? filas.slice(desde - 1, listado.hasta) : listado.items;

  // Un turno de jornada completa ocupa la franja visible, sin forzar dos marcas de medianoche.
  const enLinea = filasVisibles.flatMap((fila) => deLaFila(fila.id))
    .concat(porNave ? opciones.map(({ turno }) => turno.servicio) : [])
    .filter((s) => !s.sinHorario && s.turnoDeclarado !== "Jornada completa");
  const inicio = Math.max(0, Math.floor(Math.min(480, esHoy ? aLas : 480, ...enLinea.map((s) => minutosDelDia(dia, s.desde))) / DOS_HORAS) * DOS_HORAS);
  const fin = Math.min(1440, Math.ceil(Math.max(1200, esHoy ? aLas : 1200, ...enLinea.map((s) => minutosDelDia(dia, s.hasta))) / DOS_HORAS) * DOS_HORAS);
  const pos = (minutos: number) => (100 * (Math.min(Math.max(minutos, inicio), fin) - inicio)) / (fin - inicio);
  // La pastilla del ahora tapa la hora de la regla que tiene al lado: esa no se escribe.
  const marcas = Array.from({ length: (fin - inicio) / DOS_HORAS + 1 }, (_, i) => inicio + i * DOS_HORAS)
    .filter((t) => !esHoy || Math.abs(t - aLas) > (fin - inicio) / 16);
  const estiloRegla = { "--tramos": (fin - inicio) / DOS_HORAS, ...(esHoy ? { "--ahora": pos(aLas) } : {}) } as CSSProperties;

  const abrir = (servicio: ServicioDeJornada, nave?: string) => setSeleccion({ servicio, nave });
  const vencenHoy = vencimientosDe(dia);
  const ausentesHoy = new Map(ausentesDe(dia).map((a) => [a.driverId, a]));
  const ausentes = [...ausentesHoy.values()].filter((a) => a.aprobada).length;
  const franja = (s: ServicioDeJornada) => s.turnoDeclarado ?? (s.sinHorario ? "Sin horario" : `${horaPlan(dia, minutosDelDia(dia, s.desde))}–${horaPlan(dia, minutosDelDia(dia, s.hasta))}`);
  const recorrido = (s: Pick<ServicioDeJornada, "origen" | "destino">) => s.origen || s.destino ? `${s.origen ?? "¿?"} → ${s.destino ?? "¿?"}` : "";
  // El viaje que deja la nave donde sale la propuesta: el que termina cuando se libera.
  const viajeAnterior = ({ par, disponibilidad }: Propuesta): Turno | undefined =>
    plan.find((t) => t.hasta === disponibilidad.libera && t.unidades.some((u) => u.vehicleId === par.nave));
  const propuestasDe = (nave: string) => opciones.filter(({ par }) => par.nave === nave);

  // El chequeo de la mañana mira toda la operación del día, no sólo las áreas elegidas.
  const ausentesDelDia: Record<string, string> = Object.fromEntries([...ausentesHoy.values()].filter((a) => a.aprobada)
    .map((a) => [a.driverId, absenceLabel(a.motivo)]));
  const chequeo = chequeoDelDia({ dia, servicios: delDia, manana: serviciosDe(sumarDias(dia, 1)), restricciones, ausentes: ausentesDelDia,
    naves: nombreNave, choferes: new Map(choferes.map((c) => [c.id, c.label])), telefonos });
  const primerNombre = (nombre: string) => nombre.split(/\s+/)[0];
  /** Algo de esta unidad impide salir: nave con papeles vencidos, sin chofer o chofer no disponible. */
  const conflicto = (unidades: ServicioDeJornada["unidades"]) => unidades.some((u) => restricciones.naves[u.vehicleId] || !u.driverId ||
    ausentesDelDia[u.driverId] || restricciones.choferes[u.driverId]);
  const itemSinNave = (s: ServicioDeJornada) => <li key={s.clave} draggable={porNave} data-pendiente={s.clave}
    onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData(ARRASTRE, s.clave); }}
    onDragEnd={() => setSobre(null)}>
    <button type="button" data-area={s.area} onClick={() => abrir(s)} aria-label={`Asignar nave y chofer · ${s.titulo}`}>
      <span className="panel-chequeo-hora">{s.turnoDeclarado ?? (s.sinHorario ? "s/h" : horaPlan(dia, minutosDelDia(dia, s.desde)))}</span>
      <span><strong>{s.titulo}</strong>
        <small>{[recorrido(s), s.pasajeros ? plural(s.pasajeros, "pasajero", "pasajeros") : "", ETIQUETA_AREA[s.area],
          conPropuesta.has(s.clave) ? "se puede combinar ↓" : ""].filter(Boolean).join(" · ")}</small></span>
      <span className="panel-jornada-combo-accion">Asignar</span>
    </button>
  </li>;

  return <div className="panel-jornada-dia">
    <div className="panel-arranque" data-con-alertas={alertas ? true : undefined}>
      <ChequeoDelDia dia={dia} chequeo={chequeo} abrir={abrir} sinNave={itemSinNave}
        hrefManana={hrefPanel(sumarDias(dia, 1), "dia", area, recursos, busqueda)} resumen={[
          { rotulo: "Servicios", valor: delDia.length, href: "#jornada" },
          { rotulo: `Naves libres ${momento}`, valor: libres, href: "#jornada" },
          { rotulo: "Choferes ausentes", valor: ausentes, href: hrefPanel(dia, "dia", area, "choferes", busqueda) + "#jornada" }
        ]} />
      {alertas}
    </div>

    {esHoy && <AvisoDeLiberacion key={[dia, area, busqueda].join("|")} libres={libresParaRegreso} />}
    {opciones.length > 0 && <section className="plain-card admin-section panel-jornada-regresos" id="vuelta" aria-labelledby="panel-regresos-titulo">
      <header><h2 id="panel-regresos-titulo">Aprovechar la vuelta</h2>
        <p className="panel-ayuda">La nave termina un viaje donde sale un servicio sin nave. Tocá la combinación para asignarla; al guardar se revisan los cruces.</p></header>
      <ul>
        {opciones.map((propuesta) => {
          const { turno, par, disponibilidad } = propuesta;
          const ida = viajeAnterior(propuesta);
          const espera = turno.desde - (disponibilidad.libera ?? turno.desde);
          return <li key={`${turno.servicio.clave}:${par.nave}`}>
            <button type="button" className="panel-jornada-combo" onClick={() => abrir(turno.servicio, par.nave)}
              aria-label={`Asignar ${turno.servicio.titulo} a ${disponibilidad.nave.name} con ${nombreChofer(par.chofer)}`}>
              <span className="panel-jornada-combo-nave"><strong>{disponibilidad.nave.name}</strong><small>{nombreChofer(par.chofer)}</small></span>
              <span className="panel-jornada-combo-tramo" data-area={ida?.servicio.area}>
                <small>{ida ? recorrido(ida.servicio) : `Termina en ${disponibilidad.destino}`}</small>
                <strong>llega {horaPlan(dia, disponibilidad.libera!)}</strong>
              </span>
              <span className="panel-jornada-combo-puente"><b>{disponibilidad.destino}</b><small>{espera >= 60 ? `${Math.floor(espera / 60)} h ${espera % 60 ? `${espera % 60} min` : ""}` : `${espera} min`}</small></span>
              <span className="panel-jornada-combo-tramo" data-area={turno.servicio.area} data-propuesta>
                <small>{recorrido(turno.servicio)}</small>
                <strong>sale {horaPlan(dia, turno.desde)} · {plural(turno.servicio.pasajeros, "pas.", "pas.")}</strong>
              </span>
              <span className="panel-jornada-combo-accion">Asignar</span>
            </button>
          </li>;
        })}
      </ul>
    </section>}

    <section className="plain-card admin-section panel-jornada-tablero" id="jornada" data-agenda={!lineaDeTiempo || undefined}>
      <header className="panel-jornada-tablero-cabeza"><h2>{porServicio ? "Jornada por servicio" : porNave ? "Jornada de la flota" : "Jornada de choferes"}{esHoy ? <small className="muted"> · Hoy · {hora(aLas)}</small> : null}</h2>
        <div className="inline-actions">
        {avisos.length > 0 && <a className="table-link" href="#regresos">{plural(avisos.length, "regreso para gestionar", "regresos para gestionar")}</a>}
        <a className="table-link" href={`/admin/naves/en-vivo/planilla?fecha=${dia}`}>Descargar planilla de flota</a>
        <ChipsDeFiltro etiqueta="Agrupar jornada por" actual={recursos} filtros={[
          { id: "naves", etiqueta: "Por nave", href: `${hrefPanel(dia, "dia", area, "naves", busqueda)}#jornada` },
          { id: "choferes", etiqueta: "Por chofer", href: `${hrefPanel(dia, "dia", area, "choferes", busqueda)}#jornada` },
          { id: "servicios", etiqueta: "Por servicio", href: `${hrefPanel(dia, "dia", area, "servicios", busqueda)}#jornada` }
        ]} /></div>
      </header>
      <p className="panel-ayuda">{porServicio ? "Cada servicio del día con su nave y su chofer. Tocá uno para asignar o cambiar."
        : porNave ? "Cada fila es una nave y cada bloque, un servicio. Tocá un bloque para cambiar nave o chofer; los marcados con «!» no pueden salir así."
        : "Cada fila es un chofer con sus servicios; la franja rayada es una ausencia. Tocá un bloque para cambiar nave o chofer."}
        {" "}Muestra sólo las áreas elegidas en los filtros.</p>
      <FiltrosDeServicio dia={dia} vista={vista} area={area} recursos={recursos} busqueda={busqueda} />
      <div className="panel-formato"><div className="panel-segmentos" role="group" aria-label="Formato de jornada">
        <button type="button" aria-pressed={!lineaDeTiempo} onClick={() => setLineaDeTiempo(false)}>Agenda</button>
        <button type="button" aria-pressed={lineaDeTiempo} onClick={() => setLineaDeTiempo(true)}>Línea de tiempo</button>
      </div>{!porServicio && area.length > 0 && <label className="panel-incluir-libres"><input type="checkbox" checked={incluirSinServicios}
        onChange={(e) => setIncluirSinServicios(e.target.checked)}/> Incluir {porNave ? "naves" : "choferes"} sin servicio seleccionado</label>}</div>
      {!busqueda && area.length > 0 && !listado.total && <p className="muted">Sin {etiquetaFilas} para esta selección.</p>}
      {busqueda && <p className="muted" role="status">{listado.total
        ? `${plural(listado.total, porServicio ? "servicio" : porNave ? "nave" : "chofer", etiquetaFilas)} para «${busqueda}».`
        : `Sin resultados para «${busqueda}» en esta vista.`}</p>}
      {!lineaDeTiempo && listado.total > 0 && <div className="panel-agenda-cabecera"><span>{porServicio ? "Servicio y equipo" : porNave ? "Nave y disponibilidad" : "Chofer y disponibilidad"}</span><span>Servicios de la jornada</span></div>}
      {lineaDeTiempo && !!filasVisibles.length && <div className="panel-jornada-regla" style={estiloRegla}><strong>{porServicio ? "Servicio" : porNave ? "Nave" : "Chofer"}</strong>
        <span>{marcas.map((t) => <small key={t} data-borde={t === inicio ? "inicio" : t === fin ? "fin" : undefined} style={{ "--en": pos(t) } as CSSProperties}>{hora(t)}</small>)}
          {esHoy && aLas >= inicio && aLas <= fin && <b className="panel-jornada-ahora" aria-label={`Ahora, ${hora(aLas)}`}>{hora(aLas)}</b>}</span>
      </div>}
      <div className="panel-jornada-lineas" data-hoy={esHoy || undefined} style={estiloRegla}>
        {filasVisibles.map((fila, indice) => {
          const porTipo = porServicio ? servicioPorClave.get(fila.id) : undefined;
          const cabeceraArea = porTipo && (indice === 0 || servicioPorClave.get(filasVisibles[indice - 1].id)?.area !== porTipo.area);
          const equipo = porTipo?.unidades.map((u) => [nombreNave.get(u.vehicleId), nombresDe(u)].filter(Boolean).join(" · ")).join(" / ");
          const nave = porNave ? flota.find((d) => d.nave.id === fila.id) : undefined;
          const ausencia = porNave ? undefined : ausentesHoy.get(fila.id);
          const turno = porNave ? undefined : plan.find((t) => t.desde <= aLas && aLas < t.hasta && t.unidades.some((u) => involucra(u, fila.id)));
          const tarjetas = deLaFila(fila.id);
          const restriccion = porTipo ? undefined : porNave ? restricciones.naves[fila.id] : restricciones.choferes[fila.id];
          const conHorario = tarjetas.filter((s) => !s.sinHorario);
          const sinHorario = tarjetas.filter((s) => s.sinHorario);
          const propuestas = porNave ? propuestasDe(fila.id) : [];
          const fines: number[] = [];
          const pisos = new Map<string, number>();
          for (const s of [...conHorario, ...propuestas.map((p) => p.turno.servicio)].sort((a, b) => a.desde - b.desde)) {
            const libre = fines.findIndex((fin) => fin <= s.desde);
            const piso = libre < 0 ? fines.length : libre;
            pisos.set(s.clave, piso);
            fines[piso] = s.hasta;
          }
          const estado = ausencia ? `${absenceLabel(ausencia.motivo)}${ausencia.aprobada ? "" : " (pendiente)"}`
            : nave ? nave.destino ? `${nave.activo ? `Libera ${horaPlan(dia, nave.desde)}` : "Libre"} en ${nave.destino}` : "Lugar de liberación a confirmar"
            : turno ? turno.servicio.turnoDeclarado ? `Turno · ${turno.servicio.turnoDeclarado}` : `En servicio hasta ${horaPlan(dia, turno.hasta)}` : esHoy ? `Sin servicio a las ${hora(aLas)}` : plural(conHorario.length, "servicio", "servicios");
          return <Fragment key={fila.id}>{cabeceraArea && <h3 className="panel-grupo-area" data-area={porTipo.area}>{ETIQUETA_AREA[porTipo.area]}</h3>}
          <div className="panel-jornada-linea" data-sobre={sobre === fila.id || undefined} data-ausente={ausencia?.aprobada || undefined} data-restringida={restriccion ? true : undefined}
            onDragOver={(e) => { if (porNave && e.dataTransfer.types.includes(ARRASTRE)) { e.preventDefault(); setSobre(fila.id); } }}
            onDragLeave={(e) => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setSobre(null); }}
            onDrop={(e) => {
              if (!porNave) return;
              const clave = e.dataTransfer.getData(ARRASTRE);
              const servicio = chequeo.sinNave.find((s) => s.clave === clave);
              setSobre(null);
              if (!servicio) return;
              e.preventDefault();
              abrir(servicio, fila.id);
            }}>
            <div className="panel-jornada-recurso">
              {porTipo ? <><Link href={porTipo.href}><strong>{porTipo.corto}</strong></Link><small className="muted">{equipo || "Sin nave asignada"}</small></> : <>
              <Link href={porNave ? `/admin/naves/${fila.id}` : `/admin/choferes/${fila.id}`}><strong>{fila.label}</strong>{fila.seats ? <small> · {fila.seats} lug.</small> : null}</Link>
              {restriccion && <span className="panel-restriccion" title={porNave ? "Papeles vencidos: no debería salir" : "Papeles del chofer vencidos"}>{restriccion}</span>}
              <small className="muted" data-estado={ausencia ? "ausente" : undefined}>{estado}{nave && nave.proximo !== null ? ` · próximo ${horaPlan(dia, nave.proximo)}` : ""}</small>
              <AlertarRecurso tipo={porNave ? "naves" : "choferes"} id={fila.id} nombre={fila.label}/></>}
              {sinHorario.map((s) => <button key={s.clave} type="button" className="panel-jornada-sinhora" onClick={() => abrir(s)}>{s.titulo} · sin horario</button>)}</div>
            <div className="panel-jornada-pista" style={{ "--pisos": Math.max(1, fines.length) } as CSSProperties}>
              {conHorario.map((s) => {
                const desde = minutosDelDia(dia, s.desde), hasta = minutosDelDia(dia, s.hasta);
                const etiqueta = franja(s);
                const otras = porTipo ? 0 : s.unidades.filter((u) => !involucra(u, fila.id)).length;
                const avance = esHoy ? Math.min(1, Math.max(0, (aLas - desde) / Math.max(1, hasta - desde))) : 0;
                const unidadDeLaFila = s.unidades.find((u) => involucra(u, fila.id));
                const conQuien = porTipo ? equipo : porNave ? nombresDe(unidadDeLaFila)
                  : nombreNave.get(unidadDeLaFila?.vehicleId ?? "") ?? "";
                const doble = Boolean(unidadDeLaFila?.coDriverId);
                const propia = porTipo ? s.unidades : s.unidades.filter((u) => involucra(u, fila.id));
                const sinChofer = porNave && propia.some((u) => !u.driverId);
                return <button key={s.clave} type="button" className="panel-jornada-bloque" data-area={s.area} data-conflicto={conflicto(propia) || undefined}
                  data-turno={s.turnoDeclarado ? true : undefined} data-estado={esHoy && !s.turnoDeclarado ? (avance >= 1 ? "hecho" : avance > 0 ? "curso" : undefined) : undefined}
                  onClick={() => abrir(s)} title={`${ETIQUETA_AREA[s.area]} · ${s.titulo} · ${etiqueta}${recorrido(s) ? ` · ${recorrido(s)}` : ""} · ${conQuien}${otras ? ` · +${otras} ${porNave ? "naves" : "choferes"}` : ""}`}
                  style={{ "--piso": pisos.get(s.clave), "--desde": `${pos(desde)}%`, "--duracion": `${pos(hasta) - pos(desde)}%`, "--avance": avance } as CSSProperties}>
                  {!lineaDeTiempo && <span className="panel-agenda-area">{ETIQUETA_AREA[s.area]}</span>}
                  <strong>{s.corto}{doble && <span className="panel-jornada-doble" title="El viaje lleva dos choferes"> · 2 choferes</span>}{s.demora ? <span className="panel-demora" data-tono={s.demora.minutos > 0 ? "atrasado" : "adelantado"}
                    title={`La aerolínea informó ${horaPlan(dia, minutosDelDia(dia, s.demora.estimado))} en vez de ${horaPlan(dia, minutosDelDia(dia, s.demora.programado))}`}>
                    {s.demora.minutos > 0 ? `+${s.demora.minutos}′` : `${s.demora.minutos}′`}
                  </span> : null}</strong><small>{etiqueta}{s.destino && s.destino !== s.origen ? ` · → ${s.destino}` : ""}{sinChofer ? <b className="panel-jornada-falta"> · Sin chofer</b>
                    : conQuien ? ` · ${lineaDeTiempo && !porTipo ? primerNombre(conQuien) : conQuien}` : ""}</small>
                </button>;
              })}
              {/* La combinación posible, dibujada en la línea de la nave: la espera donde quedó y el servicio sin nave, punteado. */}
              {propuestas.map(({ turno, disponibilidad }) => <Fragment key={turno.servicio.clave}>
                <span className="panel-jornada-puente" aria-hidden="true"
                  style={{ "--desde": `${pos(disponibilidad.libera!)}%`, "--duracion": `${pos(turno.desde) - pos(disponibilidad.libera!)}%` } as CSSProperties}>
                  {pos(turno.desde) - pos(disponibilidad.libera!) > 7 && <small>{disponibilidad.destino}</small>}</span>
                <button type="button" className="panel-jornada-bloque" data-area={turno.servicio.area} data-propuesta
                  onClick={() => abrir(turno.servicio, fila.id)} title={`Se puede combinar: ${turno.servicio.titulo} · ${recorrido(turno.servicio)}`}
                  style={{ "--piso": pisos.get(turno.servicio.clave), "--desde": `${pos(turno.desde)}%`, "--duracion": `${pos(turno.hasta) - pos(turno.desde)}%` } as CSSProperties}>
                  <strong>+ {turno.servicio.corto}</strong><small>{recorrido(turno.servicio)} · {horaPlan(dia, turno.desde)}</small>
                </button>
              </Fragment>)}
              {!conHorario.length && !propuestas.length && <small className="panel-jornada-vacio muted">{ausencia?.aprobada ? estado : area.length ? "Sin servicios seleccionados" : "Sin servicios"}</small>}
            </div>
          </div></Fragment>;
        })}
      </div>
      {!porServicio && lineaDeTiempo && <p className="muted panel-jornada-nota">{porNave
        ? <>Punteado: un servicio sin nave que esa nave puede hacer después de su viaje. Una nave sin servicios antes cuenta en San Martín; los traslados salen de la duración de las rutas cargadas.</>
        : <>Las ausencias se cargan en Choferes.</>}</p>}
      <Paginador page={listado.page} totalPages={listado.totalPages} total={listado.total} desde={listado.desde} hasta={listado.hasta}
        etiqueta={etiquetaFilas} hrefPagina={(numero) => `${hrefPanel(dia, "dia", area, recursos, busqueda, numero)}#jornada`} />
    </section>

    <HojasDelDia dia={dia} chequeo={chequeo} />

    {(avisos.length > 0 || revisar.length > 0) && <section className="plain-card admin-section panel-jornada-regresos" id="regresos" aria-labelledby="titulo-liberaciones">
      <header><h2 id="titulo-liberaciones">Regresos para gestionar</h2>
        {avisos.length > 0 && <p className="panel-ayuda">Naves que terminan fuera de San Martín, según la agenda. Confirmá la llegada con el chofer antes de ofrecer lugares.</p>}</header>
      {avisos.length > 0 && <ul>{avisos.map((a) => {
        const minuto = minutosDelDia(dia, a.desde);
        const yaTermino = minuto <= aLas;
        const salida = Math.max(aLas, minuto);
        const retorno = new URLSearchParams({ fecha: dia, desde: a.destino, hacia: a.origen, hora: hora(salida), nave: a.nave.id });
        const choferOcupado = a.chofer && (ausentesDe(dia).some((ausencia) => ausencia.aprobada && ausencia.driverId === a.chofer) ||
          servicios.some((s) => s.clave !== a.servicio.clave && s.unidades.some((u) => u.driverId === a.chofer) &&
            (s.sinHorario ? serviciosDe(dia).includes(s) : minutosDelDia(dia, s.desde) <= salida && minutosDelDia(dia, s.hasta) > salida)));
        if (a.chofer && !choferOcupado) retorno.set("chofer", a.chofer);
        return <li className="panel-liberacion" data-libre={yaTermino || undefined} key={a.nave.id + ":" + a.desde}>
          <div><strong>{a.nave.name} · {a.destino}</strong>
            <span>{yaTermino ? "Libre según agenda desde" : "Liberación prevista"} {horaPlan(dia, minuto)}
              {a.nave.seats > 0 && ` · ${a.nave.seats} asientos`}</span>
            <small className="muted">{a.chofer ? `Chofer de ida: ${nombreChofer(a.chofer)}` : "Chofer a definir"}
              {choferOcupado ? " · requiere otro chofer" : ""}
              {a.proximo ? ` · Próximo servicio: ${horaPlan(dia, minutosDelDia(dia, a.proximo.desde))} en ${a.proximo.servicio.origen}` : " · Sin otro servicio en la agenda consultada"}</small>
          </div>
          <div className="inline-actions"><Link className="table-link" href={a.servicio.href}>Ver ida</Link>
            <Link className="ghost-button" href={`/admin/viajes-especiales/nuevo?${retorno}`}>Preparar regreso</Link></div>
        </li>;
      })}</ul>}
      {revisar.length > 0 && <details className="panel-revisar-llegada"><summary>Completar itinerario · {revisar.length}</summary>
        <ul>{revisar.map((s) => <li key={s.clave}><Link className="table-link" href={s.href + "/editar"}>{s.titulo}</Link>
          {" · Falta "}{[!s.origen && "el origen", !s.destino && "el destino", s.llegadaItinerario == null && "la hora de llegada"].filter(Boolean).join(", ")}.</li>)}</ul>
      </details>}
    </section>}

    {vencenHoy.length > 0 && <p className="flights-note">{vencenHoy.map((v) => <Fragment key={`${v.vehicleId}:${v.que}`}>
      <Link href={`/admin/naves/${v.vehicleId}`}>Vence {v.que} · {v.nave}</Link>{" "}</Fragment>)}</p>}

    {seleccion && <div hidden><ServiceCrewButton key={`${seleccion.servicio.clave}:${seleccion.nave ?? ""}`}
      kind={seleccion.servicio.asignar.kind} id={seleccion.servicio.asignar.id} privateId={seleccion.servicio.asignar.privateId}
      day={seleccion.servicio.asignar.day} title={seleccion.servicio.titulo}
      subtitle={[franja(seleccion.servicio), recorrido(seleccion.servicio),
        seleccion.servicio.pasajeros ? plural(seleccion.servicio.pasajeros, "pasajero", "pasajeros") : "",
        seleccion.nave ? `Nave sugerida: ${nombreNave.get(seleccion.nave) ?? ""}` : ""].filter(Boolean).join(" · ")}
      open onOpenChange={(abierto) => { if (!abierto) setSeleccion(null); }} initialVehicleId={seleccion.nave} /></div>}
  </div>;
}
