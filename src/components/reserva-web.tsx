"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * La web pública muestra el buscador completo aunque la reserva online esté apagada
 * (`PUBLIC_BOOKING_ENABLED`): se elige servicio, recorrido, día y salida o vuelo, pero no hay botón
 * para confirmar. El servidor ya rechaza la reserva con el interruptor apagado; esto saca el botón.
 * Sin proveedor (panel, o web con la reserva prendida) todo sigue igual.
 */
const ReservaWebContext = createContext<{ confirmable: boolean; locale: "es" | "en" | "pt" }>({ confirmable: true, locale: "es" });

export function ReservaWebProvider({ confirmable, locale, children }: {
  confirmable: boolean; locale: "es" | "en" | "pt"; children: ReactNode;
}) {
  return <ReservaWebContext.Provider value={{ confirmable, locale }}>{children}</ReservaWebContext.Provider>;
}

export function useReservaConfirmable() {
  return useContext(ReservaWebContext).confirmable;
}

const textos = {
  es: { aviso: "Reserva online en prueba: todavía no se puede confirmar desde la web.", consulta: "Consultanos por WhatsApp" },
  en: { aviso: "Online booking is being tested: it can't be confirmed on the web yet.", consulta: "Ask us on WhatsApp" },
  pt: { aviso: "Reserva online em teste: ainda não é possível confirmar pela web.", consulta: "Fale conosco pelo WhatsApp" }
};

/** Va donde iría «Reservar» mientras la reserva online está apagada. */
export function AvisoReservaEnPrueba() {
  const { locale } = useContext(ReservaWebContext);
  const t = textos[locale];
  return (
    <p className="reserva-en-prueba" role="note">
      {t.aviso} <a href="https://wa.me/5492944649049" target="_blank" rel="noreferrer">{t.consulta} ↗</a>
    </p>
  );
}
