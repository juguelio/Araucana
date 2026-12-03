"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

export function EditarPartidaModal({ flightId, mes, number, children }: {
  flightId: string; mes: string; number: string; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      node.close();
      document.body.style.overflow = overflow;
      document.getElementById(`partida-${flightId}`)?.focus({ preventScroll: true });
    };
  }, [flightId]);

  function close() {
    router.replace(`/admin/aeropuerto/rutas?mes=${mes}`, { scroll: false });
  }

  return <dialog ref={dialog} className="airport-edit-dialog" aria-labelledby="airport-edit-title"
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="airport-edit-content">
      <header>
        <h2 id="airport-edit-title">Editar vuelo {number}</h2>
        <button type="button" onClick={close} className="ghost-button" aria-label="Cerrar">×</button>
      </header>
      {children}
      <footer className="form-actions">
        <button type="submit" form="airport-edit-form" className="button">Guardar cambios</button>
        <button className="ghost-button" type="button" onClick={close}>Cancelar</button>
      </footer>
    </div>
  </dialog>;
}
