"use client";

/**
 * Lo que se ve del chequeo de la mañana (`panel-chequeo.ts`): arriba de todo, lo que hay que resolver
 * antes de salir, cada cosa con su botón; y abajo de la jornada, la hoja de cada chofer lista para
 * mandar por WhatsApp.
 */
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { whatsappShareUrl } from "@/lib/booking/voucher";
import { whatsappDigitos } from "@/lib/airport/route-order";
import type { ServicioDeJornada } from "@/lib/operations/jornada";
import { franjaDeHoja, mensajeDeHoja, type Chequeo, type Problema } from "./panel-chequeo";

type Abrir = (servicio: ServicioDeJornada, nave?: string) => void;
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function Grupo({ titulo, tono, ayuda, children }: { titulo: string; tono: "bloquea" | "aviso"; ayuda?: string; children: ReactNode }) {
  return <li className="panel-chequeo-grupo" data-tono={tono}>
    <h3>{titulo}{ayuda && <small className="muted"> · {ayuda}</small>}</h3>
    <ul>{children}</ul>
  </li>;
}

function Renglon({ dia, problema, accion, abrir }: { dia: string; problema: Problema; accion: string; abrir: Abrir }) {
  const { servicio, vehicleId, turno, quien, motivo } = problema;
  return <li><button type="button" onClick={() => abrir(servicio, vehicleId)} data-area={servicio.area}
    aria-label={`${accion} · ${servicio.titulo} · ${quien}`}>
    <span className="panel-chequeo-hora">{franjaDeHoja(dia, servicio, turno).split("–")[0]}</span>
    <span><strong>{quien}</strong><small>{motivo} · {servicio.titulo}</small></span>
    <span className="panel-jornada-combo-accion">{accion}</span>
  </button></li>;
}

export function ChequeoDelDia({ dia, chequeo, abrir, sinNave, resumen, hrefManana }: {
  dia: string; chequeo: Chequeo; abrir: Abrir; hrefManana: string;
  /** Cada servicio sin nave, como lo dibuja la jornada (se puede arrastrar a una nave). */
  sinNave: (servicio: ServicioDeJornada) => ReactNode;
  resumen: Array<{ rotulo: string; valor: number; href: string }>;
}) {
  const { pendientes, sinChofer, navesRestringidas, choferesNoDisponibles, viajesLargos, hojas, mananaSinNave } = chequeo;
  const sinTelefono = hojas.filter((h) => !h.telefono).length;
  const listos = [
    !chequeo.sinNave.length && "Todo con nave",
    !sinChofer.length && "Todo con chofer",
    !navesRestringidas.length && "Naves en uso con papeles al día",
    !choferesNoDisponibles.length && "Choferes asignados disponibles",
    !viajesLargos.length && "Sin viajes largos con un solo chofer"
  ].filter(Boolean) as string[];
  return <section className="plain-card admin-section panel-chequeo" id="chequeo" aria-labelledby="chequeo-titulo" data-listo={!pendientes || undefined}>
    <header className="panel-chequeo-cabeza">
      <div>
        <h2 id="chequeo-titulo">Chequeo del día</h2>
        <p className="panel-chequeo-estado">{pendientes ? `${plural(pendientes, "cosa", "cosas")} para resolver antes de salir` : "Todo asignado: listo para salir"}</p>
        <p className="panel-ayuda">Mira todas las áreas del día, no sólo las elegidas abajo. Tocá un renglón para asignar o cambiar; lo que ya está bien aparece al pie con ✓.</p>
      </div>
      <dl className="panel-chequeo-resumen">{resumen.map((cifra) => <div key={cifra.rotulo}>
        <dt><a href={cifra.href}>{cifra.rotulo}</a></dt><dd>{cifra.valor}</dd></div>)}</dl>
    </header>
    <ol className="panel-chequeo-lista">
      {chequeo.sinNave.length > 0 && <Grupo titulo={`Sin nave · ${chequeo.sinNave.length}`} tono="bloquea" ayuda="tocá para asignar o arrastrá a una nave">
        {chequeo.sinNave.map((s) => sinNave(s))}
      </Grupo>}
      {navesRestringidas.length > 0 && <Grupo titulo={`Naves restringidas en uso · ${navesRestringidas.length}`} tono="bloquea" ayuda="papeles vencidos">
        {navesRestringidas.map((p) => <Renglon key={p.servicio.clave + p.vehicleId} dia={dia} problema={p} accion="Cambiar nave" abrir={abrir} />)}
      </Grupo>}
      {choferesNoDisponibles.length > 0 && <Grupo titulo={`Choferes no disponibles · ${choferesNoDisponibles.length}`} tono="bloquea" ayuda="ausencia o papeles vencidos">
        {choferesNoDisponibles.map((p) => <Renglon key={p.servicio.clave + p.vehicleId} dia={dia} problema={p} accion="Cambiar chofer" abrir={abrir} />)}
      </Grupo>}
      {sinChofer.length > 0 && <Grupo titulo={`Sin chofer · ${sinChofer.length}`} tono="bloquea">
        {sinChofer.map((p) => <Renglon key={p.servicio.clave + p.vehicleId} dia={dia} problema={p} accion="Asignar chofer" abrir={abrir} />)}
      </Grupo>}
      {viajesLargos.length > 0 && <Grupo titulo={`Viajes largos con un solo chofer · ${viajesLargos.length}`} tono="aviso" ayuda="revisá relevo o descanso">
        {viajesLargos.map((p) => <Renglon key={p.servicio.clave + p.vehicleId} dia={dia} problema={p} accion="Revisar" abrir={abrir} />)}
      </Grupo>}
    </ol>
    <footer className="panel-chequeo-pie">
      {listos.map((texto) => <span key={texto} className="panel-chequeo-ok">✓ {texto}</span>)}
      <a className="panel-chequeo-enlace" href="#hojas" data-tono={sinTelefono ? "aviso" : undefined}>
        Hojas del día · {plural(hojas.length, "chofer", "choferes")}{sinTelefono ? ` · ${sinTelefono} sin WhatsApp` : ""}</a>
      <Link className="panel-chequeo-enlace" href={hrefManana} data-tono={mananaSinNave ? "aviso" : undefined}>
        Mañana · {mananaSinNave ? `${mananaSinNave} sin nave` : "todo con nave"} →</Link>
    </footer>
  </section>;
}

/** La hoja de cada chofer que trabaja el día, con el WhatsApp ya escrito. */
export function HojasDelDia({ dia, chequeo }: { dia: string; chequeo: Chequeo }) {
  // El enlace a la app tiene que ser absoluto para WhatsApp: se arma con el dominio desde el que se abrió el Panel.
  const [origen, setOrigen] = useState("");
  const [copiado, setCopiado] = useState<string | null>(null);
  useEffect(() => setOrigen(window.location.origin), []);
  if (!chequeo.hojas.length) return null;
  return <section className="plain-card admin-section panel-hojas" id="hojas" aria-labelledby="hojas-titulo">
    <header><h2 id="hojas-titulo">Hojas del día</h2>
      <p className="panel-ayuda">Lo que hace cada chofer, en orden. «Mandar por WhatsApp» abre el mensaje ya escrito con sus servicios y el enlace a su app; el envío lo hacés vos.</p></header>
    <ul className="panel-hojas-lista">{chequeo.hojas.map((hoja) => {
      const mensaje = mensajeDeHoja(dia, hoja, `${origen}/chofer`);
      const enlace = hoja.telefono ? whatsappShareUrl(whatsappDigitos(hoja.telefono) ?? hoja.telefono, mensaje) : null;
      return <li key={hoja.choferId} className="panel-hoja" data-ausente={hoja.ausencia ? true : undefined}>
        <header><Link href={`/admin/choferes/${hoja.choferId}`}><strong>{hoja.chofer}</strong></Link>
          <small className="muted">{plural(hoja.servicios.length, "servicio", "servicios")}</small>
          {hoja.ausencia && <span className="panel-restriccion">{hoja.ausencia}</span>}</header>
        <ol>{[...hoja.servicios].sort((a, b) => a.turno.desde - b.turno.desde).map(({ servicio, nave, turno }) =>
          <li key={servicio.clave} data-area={servicio.area}><span className="panel-chequeo-hora">{franjaDeHoja(dia, servicio, turno)}</span>
            <span><strong>{servicio.corto}</strong><small>{[servicio.origen && servicio.destino && servicio.origen !== servicio.destino
              ? `${servicio.origen} → ${servicio.destino}` : "", nave].filter(Boolean).join(" · ")}</small></span></li>)}</ol>
        <div className="inline-actions">
          {enlace ? <a className="button panel-hoja-whatsapp" href={enlace} target="_blank" rel="noreferrer">Mandar por WhatsApp</a>
            : <Link className="ghost-button" href={`/admin/choferes/${hoja.choferId}`}>Cargar teléfono</Link>}
          <button type="button" className="table-link" onClick={() => {
            navigator.clipboard?.writeText(mensaje).then(() => setCopiado(hoja.choferId), () => setCopiado(null));
          }}>{copiado === hoja.choferId ? "Copiada" : "Copiar hoja"}</button>
        </div>
      </li>;
    })}</ul>
  </section>;
}
