"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties, type MouseEvent } from "react";
import { PrintButton } from "@/app/reservas/[code]/voucher/print-button";
import {
  DISENO_INICIAL, LIMITES_NOMBRES, hojasDelCartel, limitesDelEncabezado, nombresDelCartel,
  normalizarDiseno, papelDelCartel, type DisenoCartel, type Grupo
} from "./cartel";
import { PrintSizeControl } from "@/components/print-size-control";
import { asignarNombre } from "./distribucion";
import { PageAssignments } from "./page-assignments";

const puntosEditables = (puntos: number) => Math.max(LIMITES_NOMBRES.min, Math.round(puntos));

export function CartelEditor({ flightId, number, backHref, grupos, pie }: {
  flightId: string; number: string; backHref: string; grupos: Grupo[]; pie: string;
}) {
  const porReserva = useSearchParams().get("porReserva") === "1";
  const storageKey = `araucana:cartel:v1:${flightId}`;
  const [diseno, setDiseno] = useState<DisenoCartel>(DISENO_INICIAL);
  const [ready, setReady] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [seleccionado, setSeleccionado] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) setDiseno(normalizarDiseno(JSON.parse(saved)));
    } catch { /* El editor también funciona si el navegador no permite guardar ajustes. */ }
    setReady(true);
  }, [storageKey]);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(diseno));
      setGuardado(true);
    } catch { setGuardado(false); }
  }, [diseno, ready, storageKey]);

  // El texto para recibir al grupo sólo vive en esta vista, fuera de la reserva y del diseño guardado.
  const [ediciones, setEdiciones] = useState<Record<string, string>>({});
  const originales = useMemo(() => nombresDelCartel(grupos), [grupos]);
  const impresos = useMemo(() => grupos.map((grupo, i) => ({
    ...grupo,
    nombres: grupo.nombres.map((texto, j) => ediciones[grupo.ids?.[j] ?? `${i}-${j}`]?.trim().replace(/\s+/g, " ") || texto)
  })), [grupos, ediciones]);
  const nombres = useMemo(() => nombresDelCartel(impresos), [impresos]);
  const hojas = useMemo(() => hojasDelCartel(impresos, porReserva, diseno), [impresos, porReserva, diseno]);
  const papel = papelDelCartel(diseno.orientacion);
  const limites = limitesDelEncabezado(diseno.orientacion);
  const nombreElegido = nombres.find(nombre => nombre.id === seleccionado) ?? nombres[0];
  const original = originales.find(nombre => nombre.id === nombreElegido?.id);
  const puntosDeNombre = (id: string) => {
    const hoja = hojas.find(hoja => hoja.ids.includes(id));
    return hoja ? puntosEditables(hoja.puntosPorNombre[hoja.ids.indexOf(id)]) : 60;
  };
  const cambiar = (update: Partial<DisenoCartel>) => setDiseno(actual => normalizarDiseno({ ...actual, ...update }));
  const reservas = grupos.filter(grupo => grupo.nombres.length).length;
  const ajustados = hojas.flatMap(hoja => hoja.ajustados);
  const paginas = hojas.map(hoja => hoja.ids);
  const incluidos = new Set(paginas.flat());
  const excluidos = nombres.filter(nombre => !incluidos.has(nombre.id)).map(nombre => nombre.id);
  function distribuir(id: string, destino: number | "nueva" | "excluir") {
    cambiar({ distribucion: asignarNombre(paginas, excluidos, id, destino) });
  }
  function juntarEnUnaHoja() {
    cambiar({ distribucion: { hojas: [paginas.flat()], excluidos } });
  }
  function distribucionAutomatica() {
    cambiar({ distribucion: null });
  }
  function cambiarModo(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    distribucionAutomatica();
    // Cambiar de modo sin perder el texto temporal de los carteles.
    window.history.pushState(null, "", event.currentTarget.href);
  }

  return (
    <main className="cartel-aeropuerto" data-orientacion={diseno.orientacion} style={{
      "--papel-ancho": papel.ancho, "--papel-alto": papel.alto,
      "--logo-mm": diseno.logoMm, "--bienvenida-pt": diseno.bienvenidaPt
    } as CSSProperties}>
      <div className="cartel-aeropuerto-controles">
        <a className="ghost-button" href={backHref}>Volver a vuelos</a>
        <h1>Cartel de bienvenida · {number}</h1>
        {hojas.length > 0 && <PrintButton />}
      </div>
      {!nombres.length ? <p>Este arribo todavía no tiene pasajeros para imprimir.</p> : (
        <div className="cartel-editor">
          <aside className="cartel-ajustes" aria-label="Ajustes de impresión">
            <h2>Preparar impresión</h2>
            <p className="cartel-ayuda">Los cambios se ven en la hoja y se aplican al imprimir.</p>
            <fieldset className="cartel-orientacion">
              <legend>Orientación de la hoja</legend>
              <div>
                {(["horizontal", "vertical"] as const).map(orientacion => (
                  <label key={orientacion}>
                    <input type="radio" name="orientacion" value={orientacion}
                      checked={diseno.orientacion === orientacion} onChange={() => cambiar({ orientacion })} />
                    <span className={`cartel-papel-icono ${orientacion}`} aria-hidden="true" />
                    {orientacion === "horizontal" ? "Horizontal" : "Vertical"}
                  </label>
                ))}
              </div>
            </fieldset>
            <nav className="cartel-aeropuerto-modo" aria-label="Cómo armar los carteles">
              <a href="?" onClick={cambiarModo} aria-current={!diseno.distribucion && !porReserva ? "page" : undefined}>Por vuelo</a>
              <a href="?porReserva=1" onClick={cambiarModo} aria-current={!diseno.distribucion && porReserva ? "page" : undefined}>Uno por reserva</a>
            </nav>
            <section className="cartel-ajustes-seccion" aria-label="Encabezado del cartel">
              <h3>Logo y bienvenida</h3>
              <PrintSizeControl label="Tamaño del logo" value={diseno.logoMm} min={12} max={limites.logoMaximo} unit="mm de alto"
                onChange={logoMm => cambiar({ logoMm })} />
              <PrintSizeControl label="Tamaño de Bienvenidos" value={diseno.bienvenidaPt} min={18} max={limites.bienvenidaMaxima} unit="pt"
                onChange={bienvenidaPt => cambiar({ bienvenidaPt })} />
            </section>
            <section className="cartel-ajustes-seccion" aria-label="Tamaño de los nombres">
              <h3>Nombres</h3>
              <p className="cartel-ayuda">En «Ajustar un nombre» podés editar el texto para imprimir.</p>
              <PrintSizeControl label="Todos los nombres" value={diseno.nombresPt ?? puntosEditables(hojas[0]?.puntos ?? 60)}
                min={LIMITES_NOMBRES.min} max={LIMITES_NOMBRES.max} unit="pt"
                onChange={nombresPt => cambiar({ nombresPt, individuales: {} })} />
              <button type="button" className="cartel-auto"
                onClick={() => cambiar({ nombresPt: null, individuales: {} })}>
                Ajustar nombres automáticamente
              </button>
              <p className="cartel-ayuda">{diseno.nombresPt == null && !Object.keys(diseno.individuales).length
                ? "Tamaño automático según el espacio disponible."
                : "Al cambiar todos los nombres se reemplazan los tamaños individuales."}</p>
              <details className="cartel-nombre-individual">
                <summary>Ajustar un nombre</summary>
                <label htmlFor="cartel-nombre">Nombre a ajustar</label>
                <select id="cartel-nombre" value={nombreElegido?.id} onChange={event => setSeleccionado(event.target.value)}>
                  {nombres.map((nombre, i) => <option key={nombre.id} value={nombre.id}>{i + 1}. {nombre.texto}</option>)}
                </select>
                {original && <>
                  <label htmlFor="texto-cartel">Nombre para imprimir</label>
                  <input id="texto-cartel" maxLength={120} value={ediciones[original.id] ?? original.texto}
                    placeholder={original.texto} onChange={event => setEdiciones({ ...ediciones, [original.id]: event.target.value })} />
                  <button type="button" className="cartel-auto" onClick={() => setEdiciones({ ...ediciones, [original.id]: original.texto })}>
                    Recuperar nombre original
                  </button>
                  <p className="cartel-ayuda">Solo para esta impresión. Si lo dejás vacío se usa el original. La reserva no cambia.</p>
                </>}
                {nombreElegido && <PrintSizeControl key={nombreElegido.id} label="Tamaño del nombre elegido"
                  value={diseno.individuales[nombreElegido.id] ?? diseno.nombresPt ?? puntosDeNombre(nombreElegido.id)}
                  min={LIMITES_NOMBRES.min} max={LIMITES_NOMBRES.max} unit="pt"
                  onChange={puntos => setDiseno(actual => ({
                    ...actual, individuales: { ...actual.individuales, [nombreElegido.id]: puntos }
                  }))} />}
              </details>
            </section>
            <button type="button" className="ghost-button cartel-restaurar" onClick={() => { setDiseno(DISENO_INICIAL); setEdiciones({}); }}>
              Restaurar diseño original
            </button>
            <p className="cartel-ayuda">{guardado
              ? "Ajustes guardados en este navegador para este vuelo."
              : "Los ajustes se aplican al cartel actual."}</p>
          </aside>
          <div className="cartel-vista-previa">
            <PageAssignments nombres={nombres} hojas={paginas} personalizada={Boolean(diseno.distribucion)}
              onMove={distribuir} onMerge={juntarEnUnaHoja} onReset={distribucionAutomatica} />
            <p className="cartel-aeropuerto-resumen" role="status" aria-live="polite">
              A4 {diseno.orientacion} · {hojas.length} {hojas.length === 1 ? "hoja" : "hojas"}
              {diseno.distribucion ? ` · ${incluidos.size} de ${nombres.length} nombres`
                : porReserva ? ` · ${reservas} ${reservas === 1 ? "reserva" : "reservas"}` : " · todos los pasajeros"}
            </p>
            {!hojas.length && <p className="cartel-sin-seleccion">Elegí los nombres que querés imprimir desde «Nombres por hoja».</p>}
            {ajustados.length > 0 && <p className="cartel-aviso" role="status">
              Para que entren completos, se ajustó el tamaño de {nombres.filter(n => ajustados.includes(n.id)).map(n => n.texto).join(", ")}.
            </p>}
            {hojas.map((hoja, index) => (
              <div className="cartel-aeropuerto-marco" key={hoja.ids.join(",")}>
                <p className="cartel-hoja-numero">Hoja {index + 1} · {hoja.nombres.length} {hoja.nombres.length === 1 ? "nombre" : "nombres"}</p>
                <section className="cartel-aeropuerto-hoja" aria-label={`Cartel ${index + 1} de ${hojas.length}`}
                  style={{ "--pt": hoja.puntos } as CSSProperties}>
                  <header>
                    <img src="/logo.svg" width={1200} height={600} alt="La Araucana Viajes" />
                    <p>Bienvenidos</p>
                  </header>
                  <ul data-columnas={hoja.columnas}>
                    {hoja.nombres.map((renglones, posicion) => <li key={hoja.ids[posicion]} data-nombre-id={hoja.ids[posicion]}
                      style={{ "--nombre-pt": hoja.puntosPorNombre[posicion] } as CSSProperties}>
                      {renglones.map((renglon, numero) => <span key={numero}>{renglon}</span>)}
                    </li>)}
                  </ul>
                  <footer>{pie}{porReserva ? ` · ${hoja.pasajeros} ${hoja.pasajeros === 1 ? "pasajero" : "pasajeros"}` : ""}</footer>
                </section>
              </div>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
