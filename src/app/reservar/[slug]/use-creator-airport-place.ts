"use client";

import { useEffectEvent, useLayoutEffect, useRef } from "react";
import type { AirportSelectedPlace } from "@/components/airport-place-search";

/** Un nuevo payload de la misma página puede incluir una copia del mismo lugar.
 * Sólo reemplazamos el pickup si el operador cambió la selección del encabezado. */
export function useCreatorAirportPlace(place: AirportSelectedPlace | undefined, replace: (place?: AirportSelectedPlace) => void) {
  const key = place ? JSON.stringify([place.label, place.lodgingName, place.point, place.precision, place.approximate, place.source]) : "";
  const previousKey = useRef(key);
  const applyPlace = useEffectEvent(() => replace(place));

  useLayoutEffect(() => {
    if (key !== previousKey.current) {
      previousKey.current = key;
      applyPlace();
    }
  }, [key]);
}
