"use client";

import { useId } from "react";
import type { NombreCartel } from "./distribucion";

export function PageAssignments({ nombres, hojas, personalizada, onMove, onMerge, onReset }: {
  nombres: NombreCartel[]; hojas: string[][]; personalizada: boolean;
  onMove: (id: string, destino: number | "nueva" | "excluir") => void;
  onMerge: () => void;
  onReset: () => void;
}) {
  const prefix = useId();
  return (
    <section className="cartel-distribucion" aria-label="Nombres por hoja">
      <div className="cartel-distribucion-titulo">
        <h2>Nombres por hoja</h2>
        <div className="cartel-distribucion-acciones">
          {hojas.length > 1 && <button type="button" className="ghost-button" onClick={onMerge}>Juntar nombres en una hoja</button>}
          {personalizada && <button type="button" className="cartel-auto" onClick={onReset}>Distribución automática</button>}
        </div>
      </div>
      <p id={`${prefix}-ayuda`} className="cartel-ayuda">
        Elegí una hoja para cada nombre. «Nueva hoja» lo separa de los demás. Por defecto, los traslados privados van separados.
      </p>
      <ul>
        {nombres.map((nombre, i) => {
          const pagina = hojas.findIndex(hoja => hoja.includes(nombre.id));
          return <li key={nombre.id}>
            <label htmlFor={`${prefix}-${nombre.id}`}>
              <span className="cartel-distribucion-indice">{i + 1}.</span> {nombre.texto}
              {nombre.privado && <span className="cartel-privado">Privado</span>}
            </label>
            <select id={`${prefix}-${nombre.id}`} aria-label={`Hoja de ${nombre.texto}`} aria-describedby={`${prefix}-ayuda`}
              value={pagina < 0 ? "excluir" : String(pagina)}
              onChange={event => {
                const valor = event.target.value;
                onMove(nombre.id, valor === "nueva" || valor === "excluir" ? valor : Number(valor));
              }}>
              {hojas.map((hoja, index) => <option key={hoja[0]} value={String(index)}>Hoja {index + 1}</option>)}
              <option value="nueva">Nueva hoja</option>
              <option value="excluir">No imprimir</option>
            </select>
          </li>;
        })}
      </ul>
    </section>
  );
}
