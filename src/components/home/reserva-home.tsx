"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

export type PestanaReserva = {
  clave: string;
  nombre: string;
  accion: string;
  ayuda: string;
  etiqueta: string | null;
  panel: ReactNode;
};

export function ReservaHome({ pestanas, textos }: { pestanas: PestanaReserva[]; textos: { label: string; close: string } }) {
  const id = useId();
  const [activa, setActiva] = useState(pestanas[0]?.clave);
  const [abierta, setAbierta] = useState(false);
  const [visitadas, setVisitadas] = useState<string[]>([]);
  const actual = pestanas.find(pestana => pestana.clave === activa) ?? pestanas[0];
  if (!actual) return null;

  function abrir(clave: string) {
    setActiva(clave);
    setAbierta(true);
    setVisitadas(prev => prev.includes(clave) ? prev : [...prev, clave]);
  }

  function navegar(event: KeyboardEvent<HTMLButtonElement>, indice: number) {
    const total = pestanas.length;
    const posiciones: Record<string, number> = {
      ArrowLeft: (indice + total - 1) % total, ArrowRight: (indice + 1) % total, Home: 0, End: total - 1
    };
    const siguiente = posiciones[event.key];
    if (siguiente === undefined) return;
    event.preventDefault();
    const { clave } = pestanas[siguiente];
    abrir(clave);
    document.getElementById(`${id}-tab-${clave}`)?.focus();
  }

  return (
    <div className="home-reserva">
      <div className="home-reserva-barra home-vidrio">
        <div className="home-reserva-pestanas" role="tablist" aria-label={textos.label}>
          {pestanas.map((pestana, indice) => (
            <button key={pestana.clave} id={`${id}-tab-${pestana.clave}`} type="button" role="tab"
              aria-selected={pestana.clave === actual.clave} tabIndex={pestana.clave === actual.clave ? 0 : -1}
              aria-controls={`${id}-panel-${pestana.clave}`} onClick={() => abrir(pestana.clave)}
              onKeyDown={event => navegar(event, indice)}>
              {pestana.nombre}
            </button>
          ))}
        </div>
        <p className="home-reserva-ayuda">
          <span>{actual.ayuda}</span>
          {actual.etiqueta && <span className="home-reserva-etiqueta">{actual.etiqueta}</span>}
        </p>
        <button type="button" className="home-reserva-boton" aria-expanded={abierta} aria-controls={`${id}-panel-${actual.clave}`}
          onClick={() => abierta ? setAbierta(false) : abrir(actual.clave)}>
          {abierta ? textos.close : actual.accion}
        </button>
      </div>
      {pestanas.map(pestana => (
        <div key={pestana.clave} id={`${id}-panel-${pestana.clave}`} className="home-reserva-panel" role="tabpanel"
          aria-labelledby={`${id}-tab-${pestana.clave}`} hidden={!abierta || pestana.clave !== actual.clave}>
          {visitadas.includes(pestana.clave) && pestana.panel}
        </div>
      ))}
    </div>
  );
}
