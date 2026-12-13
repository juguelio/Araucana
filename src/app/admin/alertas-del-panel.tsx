"use client";

import Link from "next/link";
import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { absenceLabel } from "@/lib/driver/absences";
import { buscarRecursos, type NaveBuscable, type Recursos } from "./panel-datos";
import type { Ausencia } from "./panel-jornada";
import { crearAlerta, resolverAlerta, resolverAlertas } from "./panel-alertas-actions";

type Aviso = { id: string; tipo: Recursos; recurso: string; nombre: string; mensaje: string; fecha: string; automatico?: boolean;
  /** Para el color: papel vencido (rojo), por vencer (ámbar), ausencia (gris) o alerta cargada a mano (azul). */
  nivel?: "vencido" | "proximo" | "ausencia" };
type Props = {
  dia: string; desde: string; hasta: string; busqueda: string;
  alertas: Aviso[]; papeles: { recurso: string; nombre: string; tipo: Recursos; label: string; level: "vencido" | "proximo" }[]; ausencias: Ausencia[];
  naves: NaveBuscable[]; choferes: { id: string; label: string }[];
};
const fechaCorta = (iso: string) => iso.slice(5).split("-").reverse().join("/");

type SeleccionDeAlerta = { tipo: Recursos; formulario: string; recursoInicial: string };
const EditorDeAlerta = createContext<{
  seleccion: SeleccionDeAlerta; seleccionar: (s: SeleccionDeAlerta) => void;
} | null>(null);

export function AlertasDeLaJornada({ recursos, children }: { recursos: Recursos; children: ReactNode }) {
  const [seleccion, seleccionar] = useState<SeleccionDeAlerta>({ tipo: recursos, formulario: "", recursoInicial: "" });
  return <EditorDeAlerta.Provider value={{ seleccion, seleccionar }}>{children}</EditorDeAlerta.Provider>;
}

export function AlertarRecurso({ tipo, id, nombre }: { tipo: Recursos; id: string; nombre: string }) {
  const editor = useContext(EditorDeAlerta);
  return <a className="panel-alertar-fila" href="#alertas" aria-label={`Crear alerta para ${tipo === "naves" ? "la nave" : "el chofer"} ${nombre}`} title="Crear alerta"
    onClick={() => editor?.seleccionar({ tipo, recursoInicial: id, formulario: crypto.randomUUID() })}>⚑ Alerta</a>;
}

export function AlertasDelPanel({ dia, desde, hasta, busqueda, alertas, papeles, ausencias, naves, choferes }: Props) {
  const { seleccion, seleccionar } = useContext(EditorDeAlerta)!;
  const { tipo, formulario, recursoInicial } = seleccion;
  const setFormulario = (id: string) => seleccionar({ tipo, formulario: id, recursoInicial: "" });
  const [verTodas, setVerTodas] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [ocupado, iniciar] = useTransition();
  const coincidencias = buscarRecursos(busqueda, naves, choferes);
  const avisos: Aviso[] = [...alertas];
  for (const p of papeles) {
    const aviso = { id: "papel-" + p.recurso, tipo: p.tipo, recurso: p.recurso, nombre: p.nombre, fecha: "", mensaje: p.label, automatico: true, nivel: p.level };
    if (p.level === "vencido") avisos.unshift(aviso);
    else avisos.push(aviso);
  }
  for (const a of ausencias.filter((a) => a.aprobada && a.desde <= hasta && a.hasta >= desde)) {
    avisos.push({ id: [a.driverId, a.desde, a.hasta, a.motivo].join("/"), tipo: "choferes", recurso: a.driverId,
      nombre: choferes.find((c) => c.id === a.driverId)?.label ?? "Chofer", fecha: a.desde,
      mensaje: absenceLabel(a.motivo) + " hasta el " + fechaCorta(a.hasta), automatico: true, nivel: "ausencia" });
  }
  const filtrados = avisos.filter((a) => !busqueda || coincidencias[a.tipo].has(a.recurso));
  const filas = filtrados.filter((a) => a.tipo === tipo);
  // Sólo las cargadas a mano se resuelven: papeles y ausencias se derivan del estado.
  const manuales = filas.filter((a) => !a.automatico);
  const opciones = tipo === "naves" ? naves.map((n) => ({ id: n.id, label: n.name })) : choferes;
  const nombreRecurso = tipo === "naves" ? "Nave" : "Chofer";
  function elegir(t: Recursos) {
    seleccionar({ ...seleccion, tipo: t, recursoInicial: "" }); setVerTodas(false); setMensaje("");
  }
  function guardar(datos: FormData) {
    iniciar(async () => {
      try {
        const error = await crearAlerta(datos);
        setMensaje(error ?? "Alerta registrada para la oficina.");
        if (!error) setFormulario("");
      } catch { setMensaje("No se pudo guardar la alerta. Volvé a intentar."); }
    });
  }
  return <section className="panel-alertas" id="alertas" aria-labelledby="alertas-titulo">
    <header><h2 id="alertas-titulo">Alertas operativas</h2>
      <p className="panel-ayuda">Papeles vencidos (rojo) o por vencer (ámbar), ausencias y avisos cargados a mano. Tocá el nombre para ir a la ficha.</p>
      <div className="panel-segmentos" role="group" aria-label="Alertas por recurso">
        {(["naves", "choferes"] as const).map((t) => <button key={t} disabled={ocupado} type="button" aria-pressed={tipo === t}
          onClick={() => elegir(t)} data-alerta={filtrados.some((a) => a.tipo === t && a.nivel === "vencido") || undefined}>
          {t === "naves" ? "Naves" : "Choferes"} <b>{filtrados.filter((a) => a.tipo === t).length}</b></button>)}
      </div>
      <button type="button" className="table-link" disabled={ocupado} aria-expanded={Boolean(formulario)}
        onClick={() => { setFormulario(formulario ? "" : crypto.randomUUID()); setMensaje(""); }}>{formulario ? "Cancelar" : "+ Nueva alerta"}</button>
    </header>
    {formulario && <form className="panel-alerta-form" onSubmit={(e) => { e.preventDefault(); guardar(new FormData(e.currentTarget)); }}>
      <input type="hidden" name="tipo" value={tipo}/><input type="hidden" name="fecha" value={dia}/><input type="hidden" name="id" value={formulario}/>
      <label>{nombreRecurso}<select key={tipo + formulario} required name="recurso" defaultValue={recursoInicial}><option value="">Elegir {nombreRecurso.toLowerCase()}</option>
        {opciones.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
      <label>Detalle para la oficina<input required maxLength={300} name="mensaje" key={formulario} autoFocus placeholder="¿Qué hay que atender?"/></label>
      <button className="button" disabled={ocupado}>Guardar alerta</button>
    </form>}
    {mensaje && <p role="status">{mensaje}</p>}
    {manuales.length > 1 && <button type="button" className="ghost-button" disabled={ocupado}
      title="Resuelve de una vez las alertas cargadas a mano de este filtro. Los papeles vencidos y las ausencias se van solos cuando se regularizan."
      onClick={() => {
        const cuantas = `${manuales.length} ${manuales.length === 1 ? "alerta" : "alertas"} de ${tipo}`;
        if (!window.confirm(`¿Resolver ${cuantas}?`)) return;
        iniciar(async () => {
          try {
            const resueltas = await resolverAlertas(manuales.map((a) => a.id));
            setMensaje(resueltas ? `${resueltas} ${resueltas === 1 ? "alerta resuelta" : "alertas resueltas"}.` : "No quedaba ninguna pendiente.");
          } catch { setMensaje("No se pudieron resolver. Volvé a intentar."); }
        });
      }}>Resolver todas ({manuales.length})</button>}
    {!filas.length ? <p className="muted">Sin alertas de {tipo} {busqueda ? "para la búsqueda" : "en este período"}.</p> :
      <ul>{(verTodas ? filas : filas.slice(0, 4)).map((a) => <li key={a.id} data-nivel={a.nivel ?? "manual"}>
        <div><Link className="table-link" href={`/admin/${a.tipo}/${a.recurso}`}>{a.nombre}</Link>
          <span>{a.mensaje}</span></div><small>{fechaCorta(a.fecha)}</small>
        {!a.automatico && <button className="ghost-button" disabled={ocupado} onClick={() => iniciar(async () => {
          try { await resolverAlerta(a.id); setMensaje("Alerta resuelta."); }
          catch { setMensaje("No se pudo resolver. Volvé a intentar."); }
        })}>Resolver</button>}</li>)}</ul>}
    {filas.length > 4 && <button className="table-link" onClick={() => setVerTodas(!verTodas)}>{verTodas ? "Ver menos" : `Ver las ${filas.length} alertas`}</button>}
  </section>;
}
