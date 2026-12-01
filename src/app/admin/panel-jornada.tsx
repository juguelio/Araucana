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
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Paginador } from "@/components/admin-list/paginador";
import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import { Cifras, ChipsDeFiltro } from "@/components/modulo/modulo";
import { paginar } from "@/lib/admin/list-order";
import { diasDeSemana, fechaUTC, lunesDe } from "@/lib/school-runs/week";
import { diasDelServicio, sinNave, type AreaJornada, type ServicioDeJornada } from "@/lib/operations/jornada";
import { armarPlan, opcionesDeRegreso, proyectarDisponibilidad, type ChoferPanel, type ContextoPanel, type NavePanel } from "./panel-disponibilidad";
import {
  ETIQUETA_AREA, ahoraEnArgentina, buscarRecursos, diasDelMes, hora, horaPlan, hrefPanel, parametrosPanel,
  type Recursos, type Vista
} from "./panel-datos";
import "@/components/weekly-calendar/weekly-calendar.css";

export type NaveDelPanel = NavePanel & { internalNumber: string | null; licensePlate: string | null };
export type Vencimiento = { dia: string; vehicleId: string; nave: string; que: string };

type Contexto = { dia: string; vista: Vista; area?: AreaJornada; recursos: Recursos; busqueda: string };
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

function Agenda({ dia, area, vista, recursos, busqueda, serviciosDe, vencimientosDe, hoy, coincidencias }: Contexto & {
  vista: "semana" | "mes"; serviciosDe: (dia: string) => ServicioDeJornada[]; vencimientosDe: (dia: string) => Vencimiento[]; hoy: string;
  coincidencias: ReturnType<typeof buscarRecursos>;
}) {
  const mensual = vista === "mes";
  const dias = mensual ? diasDelMes(dia) : diasDeSemana(lunesDe(dia));
  const titulo = mensual ? mesLargo.format(fechaUTC(dia)!) : "Agenda de la semana";
  const cards = dias.map((fecha) => {
    const fechaDia = fechaUTC(fecha)!;
    const href = hrefPanel(fecha, "dia", area, recursos, busqueda);
    const visibles = serviciosDe(fecha).filter((s) => (!area || s.area === area) && (!busqueda || s.unidades.some((u) =>
      coincidencias.naves.has(u.vehicleId) || (u.driverId && coincidencias.choferes.has(u.driverId)))));
    const faltan = busqueda ? [] : visibles.filter(sinNave);
    const vencen = vencimientosDe(fecha).filter((v) => !busqueda || coincidencias.naves.has(v.vehicleId));
    const aviso = faltan.length ? `${faltan.length} sin nave` : vencen.length ? `Vence ${vencen[0].que}` : "";
    const cuenta = visibles.length ? plural(visibles.length, "servicio", "servicios") : "Sin servicios";
    const etiqueta = [fechaCompleta.format(fechaDia), cuenta, faltan.length ? `${faltan.length} sin nave` : "",
      ...vencen.map((v) => `Vence ${v.que} · ${v.nave}`)].filter(Boolean).join(" · ");
    if (mensual) return <Link key={fecha} href={href} className="weekly-calendar-day panel-jornada-mes-dia"
      aria-label={etiqueta} data-today={fecha === hoy} data-alerta={Boolean(aviso)}>
      <header><strong>{fechaDia.getUTCDate()}</strong></header>
      <span className="panel-jornada-mes-total">{cuenta}</span>
      <span className="panel-jornada-mes-num" aria-hidden="true">{visibles.length || ""}</span>
      {aviso && <small className="panel-jornada-mes-aviso">{aviso}</small>}
    </Link>;
    return <article key={fecha} className="weekly-calendar-day" aria-label={etiqueta} data-today={fecha === hoy}>
      <header><span>{diaCorto.format(fechaDia)}</span><strong>{fechaDia.getUTCDate()}</strong></header>
      <p className="weekly-calendar-count">{cuenta}</p>
      <div className="weekly-calendar-cards">
        {faltan.slice(0, 4).map((s) => <Link key={s.clave} href={href} className="weekly-calendar-card">
          <span className="weekly-calendar-kicker">{s.sinHorario ? "Sin horario" : horaPlan(fecha, minutosDelDia(fecha, s.desde))} · {ETIQUETA_AREA[s.area]}</span>
          <strong>{s.titulo}</strong>
          <span className="weekly-calendar-status" data-tone="warning">Sin nave</span>
        </Link>)}
        {faltan.length > 4 && <Link href={href} className="weekly-calendar-card"><strong>y {faltan.length - 4} más sin nave</strong></Link>}
        {vencen.map((v) => <Link key={`${v.vehicleId}:${v.que}`} href={`/admin/naves/${v.vehicleId}`} className="weekly-calendar-card">
          <strong>Vence {v.que} · {v.nave}</strong>
        </Link>)}
        {!faltan.length && visibles.slice(0, 2).map((s) => <Link key={s.clave} href={href} className="weekly-calendar-card">
          <span>{s.sinHorario ? "Sin horario" : horaPlan(fecha, minutosDelDia(fecha, s.desde))} · {ETIQUETA_AREA[s.area]}</span><strong>{s.titulo}</strong>
        </Link>)}
      </div>
      <Link className="weekly-calendar-day-link" href={href}>Ver el día →</Link>
    </article>;
  });

  return <section className="admin-section panel-jornada-agenda" aria-label={titulo}>
    <h2 className="panel-jornada-titulo-calendario">{titulo}</h2>
    {mensual ? <div className="panel-jornada-mes" aria-label="Calendario mensual">
      {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => <span key={d} className="muted panel-jornada-dia-semana">{d}</span>)}
      {Array.from({ length: (fechaUTC(dias[0])!.getUTCDay() + 6) % 7 }, (_, index) => <div key={`vacio-${index}`} aria-hidden="true" />)}
      {cards}
    </div> : <div className="weekly-calendar-scroll" role="region" aria-label="Calendario semanal"><div className="weekly-calendar-grid">{cards}</div></div>}
  </section>;
}

/** El reloj del Panel: corre sólo si se mira hoy, y la página se refresca sola cada 5 minutos. */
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

export function PanelJornada({ vista, dia, area, recursos, busqueda, pagina, servicios, naves, choferes, traslados, vencimientos, ahora: ahoraInicial, comprobantes }: Contexto & {
  pagina: number; servicios: ServicioDeJornada[]; naves: NaveDelPanel[]; choferes: ChoferPanel[]; traslados: Record<string, number>;
  vencimientos: Vencimiento[]; ahora: number; comprobantes: number;
}) {
  const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const hoy = ahoraEnArgentina(ahoraInicial).dia;
  const ahora = useAhora(ahoraInicial, vista === "dia" && dia === hoy, seleccion !== null);

  // Al guardar, la acción vuelve al Panel con un aviso: la URL cambia y el selector se cierra.
  const query = useSearchParams().toString();
  const queryPrevia = useRef(query);
  useEffect(() => {
    if (queryPrevia.current !== query) setSeleccion(null);
    queryPrevia.current = query;
  }, [query]);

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
  const coincidencias = useMemo(() => buscarRecursos(busqueda, naves, choferes), [busqueda, naves, choferes]);

  if (vista !== "dia") return <Agenda vista={vista} dia={dia} area={area} recursos={recursos} busqueda={busqueda}
    serviciosDe={serviciosDe} vencimientosDe={vencimientosDe} hoy={hoy} coincidencias={coincidencias} />;

  const ctx: ContextoPanel = { naves, choferes, traslados };
  const nombreNave = new Map(naves.map((n) => [n.id, n.name]));
  const nombreChofer = (id: string | null | undefined) => (id && choferes.find((c) => c.id === id)?.label) || "Sin chofer";
  const esHoy = dia === hoy;
  // Hoy, ahora; otro día, cómo arranca (si viene) o cómo terminó (si ya pasó).
  const aLas = esHoy ? ahoraEnArgentina(ahora).minutos : dia > hoy ? 0 : 1440;
  const momento = esHoy ? `a las ${hora(aLas)}` : dia > hoy ? "al empezar el día" : "al terminar el día";

  const plan = armarPlan(servicios, dia);
  const delDia = serviciosDe(dia);
  const visibles = delDia.filter((s) => !area || s.area === area);
  const pendientes = visibles.filter(sinNave);
  const flota = proyectarDisponibilidad(plan, dia, aLas, ctx);
  const libres = flota.filter((d) => !d.activo && d.destino).length;
  const opciones = (dia < hoy ? [] : opcionesDeRegreso(armarPlan(pendientes, dia), plan, dia, aLas, ctx)).filter(({ par }) =>
    !busqueda || coincidencias.naves.has(par.nave) || coincidencias.choferes.has(par.chofer));
  const conPropuesta = new Set(opciones.map(({ turno }) => turno.servicio.clave));
  const sinPropuesta = pendientes.filter((s) => !conPropuesta.has(s.clave));

  const porNave = recursos === "naves";
  const campo = porNave ? "vehicleId" : "driverId";
  const deLaFila = (id: string) => visibles.filter((s) => s.unidades.some((u) => u[campo] === id));
  const ids = new Set<string>(porNave ? coincidencias.naves : coincidencias.choferes);
  if (busqueda) {
    for (const unidad of visibles.flatMap((s) => s.unidades)) {
      if (porNave ? unidad.driverId && coincidencias.choferes.has(unidad.driverId) : coincidencias.naves.has(unidad.vehicleId)) {
        const id = unidad[campo];
        if (id) ids.add(id);
      }
    }
  }
  // Primero las que trabajan (por hora del primer servicio), después las libres.
  const primerServicio = (id: string) => Math.min(...deLaFila(id).filter((s) => !s.sinHorario).map((s) => s.desde), Infinity);
  const filas = (porNave ? naves.map((n) => ({ id: n.id, label: n.name, seats: n.seats })) : choferes.map((c) => ({ ...c, seats: 0 })))
    .filter((fila) => !busqueda || ids.has(fila.id))
    .sort((a, b) => primerServicio(a.id) - primerServicio(b.id) || a.label.localeCompare(b.label, "es"));
  const listado = paginar(filas, pagina, RECURSOS_POR_PAGINA);

  // La regla: de 6 a 22 como mínimo, más si hay servicios antes o después; de a dos horas.
  const enLinea = listado.items.flatMap((fila) => deLaFila(fila.id)).filter((s) => !s.sinHorario);
  const inicio = Math.max(0, Math.floor(Math.min(360, ...enLinea.map((s) => minutosDelDia(dia, s.desde))) / DOS_HORAS) * DOS_HORAS);
  const fin = Math.min(1440, Math.ceil(Math.max(1320, ...enLinea.map((s) => minutosDelDia(dia, s.hasta))) / DOS_HORAS) * DOS_HORAS);
  const pos = (minutos: number) => (100 * (Math.min(Math.max(minutos, inicio), fin) - inicio)) / (fin - inicio);
  // La pastilla del ahora tapa la hora de la regla que tiene al lado: esa no se escribe.
  const marcas = Array.from({ length: (fin - inicio) / DOS_HORAS + 1 }, (_, i) => inicio + i * DOS_HORAS)
    .filter((t) => !esHoy || Math.abs(t - aLas) > (fin - inicio) / 16);
  const estiloRegla = { "--tramos": (fin - inicio) / DOS_HORAS, ...(esHoy ? { "--ahora": pos(aLas) } : {}) } as CSSProperties;

  const abrir = (servicio: ServicioDeJornada, nave?: string) => setSeleccion({ servicio, nave });
  const vencenHoy = vencimientosDe(dia);

  return <div className="panel-jornada-dia">
    <Cifras etiqueta="Resumen de la jornada" cifras={[
      { rotulo: area ? "Servicios del área" : "Servicios del día", valor: visibles.length },
      { rotulo: "Sin nave", valor: pendientes.length, alerta: pendientes.length > 0, href: "#pendientes",
        detalle: opciones.length ? `${plural(conPropuesta.size, "con propuesta", "con propuesta")}` : null },
      { rotulo: `Naves libres ${momento}`, valor: libres },
      { rotulo: "Comprobantes por validar", valor: comprobantes, alerta: comprobantes > 0, href: "#cobros" }
    ]} />

    {dia >= hoy && <section className="plain-card admin-section panel-jornada-regresos" aria-labelledby="panel-regresos-titulo">
      <header><h2 id="panel-regresos-titulo">Aprovechar la vuelta</h2>
        <p className="muted">Servicios sin nave que una nave puede hacer desde donde termina su viaje, con el mismo chofer. Es una sugerencia: al guardar se revisan los cruces.</p></header>
      {opciones.length ? <ul>
        {opciones.map(({ turno, par, disponibilidad }) => <li key={`${turno.servicio.clave}:${par.nave}`}>
          <div><strong>{disponibilidad.nave.name} · {nombreChofer(par.chofer)}</strong>
            <small>Libre en {disponibilidad.destino} desde {horaPlan(dia, disponibilidad.libera!)}</small></div>
          <div><strong>{horaPlan(dia, turno.desde)} · {turno.servicio.origen} → {turno.servicio.destino ?? "¿?"}</strong>
            <small>{ETIQUETA_AREA[turno.servicio.area]} · {turno.servicio.titulo} · {turno.servicio.pasajeros} pasajeros{disponibilidad.nave.seats ? ` de ${disponibilidad.nave.seats} lugares` : ""}</small></div>
          <button type="button" className="ghost-button modulo-asignar" aria-label={`Revisar ${turno.servicio.titulo} con ${disponibilidad.nave.name}`}
            onClick={() => abrir(turno.servicio, par.nave)}>Revisar asignación</button>
        </li>)}
      </ul> : <p className="muted">{pendientes.length
        ? "Ninguna nave termina un viaje donde y antes de que salga un servicio sin nave (o falta el tiempo de traslado entre esos lugares)."
        : "No hay servicios sin nave."}</p>}
    </section>}

    <section className="plain-card admin-section panel-jornada-pendientes" id="pendientes">
      <header><h2>Sin nave{opciones.length ? " y sin propuesta" : ""}</h2>
        {porNave && sinPropuesta.length > 0 && <p className="muted panel-jornada-ayuda">Arrastralo a una nave de la jornada, o asignalo desde acá.</p>}</header>
      <div className="panel-jornada-incidentes">
        {sinPropuesta.length ? sinPropuesta.map((s) => <article key={s.clave} className="panel-list-item"
          draggable={porNave} data-pendiente={s.clave}
          onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData(ARRASTRE, s.clave); }}
          onDragEnd={() => setSobre(null)}>
          <div><strong>{s.titulo}</strong>
            <small className="muted">{s.sinHorario ? "Sin horario" : `${horaPlan(dia, minutosDelDia(dia, s.desde))}–${horaPlan(dia, minutosDelDia(dia, s.hasta))}`}
              {s.origen ? ` · ${s.origen} → ${s.destino ?? "¿?"}` : ""}{s.pasajeros ? ` · ${plural(s.pasajeros, "pasajero", "pasajeros")}` : ""} · {ETIQUETA_AREA[s.area]}</small></div>
          <button type="button" className="ghost-button modulo-asignar" onClick={() => abrir(s)}>Asignar nave y chofer</button>
        </article>) : <p className="muted">{pendientes.length ? "Los servicios sin nave tienen una propuesta arriba." : "Todos los servicios de esta vista tienen nave."}</p>}
      </div>
    </section>

    <section className="plain-card admin-section panel-jornada-tablero" id="jornada">
      <header className="panel-jornada-tablero-cabeza"><h2>{porNave ? "Jornada de la flota" : "Jornada de choferes"}{esHoy ? <small className="muted"> · Hoy · {hora(aLas)}</small> : null}</h2>
        <ChipsDeFiltro etiqueta="Agrupar jornada por" actual={recursos} filtros={[
          { id: "naves", etiqueta: "Por nave", href: `${hrefPanel(dia, "dia", area, "naves", busqueda)}#jornada` },
          { id: "choferes", etiqueta: "Por chofer", href: `${hrefPanel(dia, "dia", area, "choferes", busqueda)}#jornada` }
        ]} />
      </header>
      {busqueda && <p className="muted" role="status">{listado.total
        ? `${plural(listado.total, porNave ? "nave" : "chofer", porNave ? "naves" : "choferes")} para «${busqueda}».`
        : `Sin resultados para «${busqueda}» en esta vista.`}</p>}
      {!!listado.items.length && <div className="panel-jornada-regla" style={estiloRegla}><strong>{porNave ? "Nave" : "Chofer"}</strong>
        <span>{marcas.map((t) => <small key={t} data-borde={t === inicio ? "inicio" : t === fin ? "fin" : undefined} style={{ "--en": pos(t) } as CSSProperties}>{hora(t)}</small>)}
          {esHoy && aLas >= inicio && aLas <= fin && <b className="panel-jornada-ahora" aria-label={`Ahora, ${hora(aLas)}`}>{hora(aLas)}</b>}</span>
      </div>}
      <div className="panel-jornada-lineas" data-hoy={esHoy || undefined} style={estiloRegla}>
        {listado.items.map((fila) => {
          const nave = porNave ? flota.find((d) => d.nave.id === fila.id) : undefined;
          const turno = porNave ? undefined : plan.find((t) => t.desde <= aLas && aLas < t.hasta && t.unidades.some((u) => u.driverId === fila.id));
          const tarjetas = deLaFila(fila.id);
          const conHorario = tarjetas.filter((s) => !s.sinHorario);
          const sinHorario = tarjetas.filter((s) => s.sinHorario);
          const estado = nave
            ? nave.destino ? `${nave.activo ? `Libera ${horaPlan(dia, nave.desde)}` : "Libre"} en ${nave.destino}` : "Dónde se libera: sin dato"
            : turno ? `En servicio hasta ${horaPlan(dia, turno.hasta)}` : esHoy ? `Sin servicio a las ${hora(aLas)}` : plural(conHorario.length, "servicio", "servicios");
          return <div key={fila.id} className="panel-jornada-linea" data-sobre={sobre === fila.id || undefined}
            onDragOver={(e) => { if (porNave && e.dataTransfer.types.includes(ARRASTRE)) { e.preventDefault(); setSobre(fila.id); } }}
            onDragLeave={(e) => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setSobre(null); }}
            onDrop={(e) => {
              if (!porNave) return;
              const clave = e.dataTransfer.getData(ARRASTRE);
              const servicio = pendientes.find((s) => s.clave === clave);
              setSobre(null);
              if (!servicio) return;
              e.preventDefault();
              abrir(servicio, fila.id);
            }}>
            <div className="panel-jornada-recurso"><strong>{fila.label}{fila.seats ? ` · ${fila.seats} lug.` : ""}</strong>
              <small className="muted">{estado}</small>
              {nave && nave.proximo !== null && <small className="muted">Próximo servicio {horaPlan(dia, nave.proximo)}</small>}
              {sinHorario.map((s) => <small key={s.clave} className="muted">{s.titulo} · sin horario</small>)}</div>
            <div className="panel-jornada-pista">
              {conHorario.map((s) => {
                const desde = minutosDelDia(dia, s.desde), hasta = minutosDelDia(dia, s.hasta);
                const etiqueta = `${horaPlan(dia, desde)}–${horaPlan(dia, hasta)}`;
                const otras = s.unidades.filter((u) => u[campo] !== fila.id).length;
                const avance = esHoy ? Math.min(1, Math.max(0, (aLas - desde) / Math.max(1, hasta - desde))) : 0;
                const conQuien = porNave ? nombreChofer(s.unidades.find((u) => u.vehicleId === fila.id)?.driverId)
                  : nombreNave.get(s.unidades.find((u) => u.driverId === fila.id)?.vehicleId ?? "") ?? "";
                return <button key={s.clave} type="button" className="panel-jornada-bloque" data-area={s.area}
                  data-estado={esHoy ? (avance >= 1 ? "hecho" : avance > 0 ? "curso" : undefined) : undefined}
                  onClick={() => abrir(s)} title={`${s.titulo} · ${etiqueta} · ${conQuien}${otras ? ` · +${otras} ${porNave ? "naves" : "choferes"}` : ""}`}
                  style={{ "--desde": `${pos(desde)}%`, "--duracion": `${pos(hasta) - pos(desde)}%`, "--avance": avance } as CSSProperties}>
                  <strong>{s.corto}</strong><small>{etiqueta}</small>
                </button>;
              })}
              {!conHorario.length && <small className="panel-jornada-vacio muted">{area ? "Sin servicios en esta área" : "Sin servicios"}</small>}
            </div>
          </div>;
        })}
      </div>
      {porNave && <p className="muted panel-jornada-nota">Una nave sin servicios antes cuenta en San Martín. Los tiempos de traslado salen de la duración de las rutas cargadas.</p>}
      <Paginador page={listado.page} totalPages={listado.totalPages} total={listado.total} desde={listado.desde} hasta={listado.hasta}
        etiqueta={porNave ? "naves" : "choferes"} hrefPagina={(numero) => `${hrefPanel(dia, "dia", area, recursos, busqueda, numero)}#jornada`} />
    </section>

    {vencenHoy.length > 0 && <p className="flights-note">{vencenHoy.map((v) => `Vence ${v.que} · ${v.nave}`).join(" · ")}</p>}

    {seleccion && <div hidden><ServiceCrewButton key={`${seleccion.servicio.clave}:${seleccion.nave ?? ""}`}
      kind={seleccion.servicio.asignar.kind} id={seleccion.servicio.asignar.id} privateId={seleccion.servicio.asignar.privateId}
      day={seleccion.servicio.asignar.day} title={seleccion.servicio.titulo}
      subtitle={[seleccion.servicio.sinHorario ? "Sin horario" : `${horaPlan(dia, minutosDelDia(dia, seleccion.servicio.desde))}–${horaPlan(dia, minutosDelDia(dia, seleccion.servicio.hasta))}`,
        seleccion.servicio.pasajeros ? plural(seleccion.servicio.pasajeros, "pasajero", "pasajeros") : "",
        seleccion.nave ? `Nave sugerida: ${nombreNave.get(seleccion.nave) ?? ""}` : ""].filter(Boolean).join(" · ")}
      open onOpenChange={(abierto) => { if (!abierto) setSeleccion(null); }} initialVehicleId={seleccion.nave} /></div>}
  </div>;
}
