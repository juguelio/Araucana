"use client";

import { createContext, useContext, useMemo, useRef, type ReactNode } from "react";

type SwapGuard = {
  requestSwap: (action: () => void) => void;
  setNeedsConfirmation: (required: boolean) => void;
};

const SwapContext = createContext<SwapGuard>({
  requestSwap: action => action(),
  setNeedsConfirmation: () => {}
});

export function useAirportSwapGuard() {
  return useContext(SwapContext);
}

export function AirportSwapGuard({ children }: { children: ReactNode }) {
  const needsConfirmation = useRef(false);
  const pending = useRef<(() => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const guard = useMemo<SwapGuard>(() => ({
    setNeedsConfirmation(required) {
      needsConfirmation.current = required;
    },
    requestSwap(action) {
      if (!needsConfirmation.current) {
        action();
        return;
      }
      pending.current = action;
      dialog.current?.showModal();
    }
  }), []);

  function confirmSwap() {
    const action = pending.current;
    pending.current = null;
    dialog.current?.close();
    action?.();
  }

  return <SwapContext.Provider value={guard}>
    {children}
    <dialog ref={dialog} className="fleet-docs-modal" aria-label="¿Invertir el viaje?" onClose={() => { pending.current = null; }}>
      <div className="trip-search-confirm">
        <p><strong>¿Invertir el viaje?</strong> Vas a tener que elegir de nuevo los vuelos de la ida y la vuelta.</p>
        <div className="trip-search-confirm-actions">
          <button type="button" className="button" onClick={confirmSwap}>Sí, invertir</button>
          <button type="button" className="ghost-button" onClick={() => dialog.current?.close()}>No, dejarlo así</button>
        </div>
      </div>
    </dialog>
  </SwapContext.Provider>;
}
