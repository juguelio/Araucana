import { dateOnly, emptyLeg, localDateTime, pointsForLeg, type Leg } from "./data";

export function departureDay(leg: Leg) {
  return leg.departure.slice(0, 10) || leg.departureDate || "";
}

export function lastDay(legs: readonly Leg[]) {
  // Mientras se completa una fila nueva, mantener el fin del último tramo fechado.
  for (let i = legs.length - 1; i >= 0; i--) {
    const day = legs[i].arrival.slice(0, 10) || departureDay(legs[i]);
    if (day) return day;
  }
  return "";
}

export function tripEnd(legs: readonly Leg[], start: string, extension: string) {
  const end = lastDay(legs);
  const latest = extension > end ? extension : end;
  return latest > start ? latest : "";
}

export function legRoute(leg: Leg) {
  return [leg.origin, leg.destination, leg.legKind === "outing" && leg.origin].filter(Boolean).join(" → ");
}

export function pendingDeparture(leg: Leg) {
  return leg.departureDate ? leg.departureDate.split("-").reverse().join("/") + " · Hora a definir" : "";
}

// El destino de un paseo es el lugar visitado. Solo al trazar el recorrido
// agregamos el regreso, sin guardar otra fila ni alterar la base.
export function routePlaces(leg: Leg) {
  const origin = { name: leg.origin, point: leg.originPoint };
  return [origin, ...pointsForLeg(leg), { name: leg.destination, point: leg.destinationPoint },
    ...(leg.legKind === "outing" ? [origin] : [])];
}

export function linkLegs(legs: readonly Leg[]) {
  let base = legs[0];
  return legs.map((leg, index) => {
    // Sin marca son recorridos anteriores, que podían ser independientes.
    if (index && leg.originMode === "auto") {
      leg = { ...leg, origin: base.destination, originPoint: base.destinationPoint ?? null };
    }
    if (leg.legKind === "return") {
      leg = { ...leg, destination: legs[0].origin, destinationPoint: legs[0].originPoint ?? null };
    }
    if (leg.legKind !== "outing") base = leg;
    return leg;
  });
}

export function appendLeg(legs: readonly Leg[], kind: "transfer" | "return") {
  const hasReturn = legs.at(-1)?.legKind === "return";
  if (kind === "return" && hasReturn) return [...legs];
  const index = legs.length - Number(hasReturn);
  const base = legs.slice(0, index).reverse().find(leg => leg.legKind !== "outing") ?? legs[0];
  const next: Leg = {
    ...emptyLeg, legKind: kind, originMode: "auto", country: base.country,
    zone: base.arrivalZone ?? base.zone, ...(kind === "return" && { arrivalZone: legs[0].zone })
  };
  return linkLegs([...legs.slice(0, index), next, ...legs.slice(index)]);
}

/** Fechas locales en orden. Una salida sin hora no borra la última hora conocida. */
export function itineraryError(legs: readonly Leg[], start: string, editing = false) {
  let previousDay = "";
  let previousTime: Date | null = null;
  for (const [i, leg] of legs.entries()) {
    const day = departureDay(leg);
    const departure = leg.departure ? localDateTime(leg.departure, leg.zone) : null;
    const arrival = leg.arrival ? localDateTime(leg.arrival, leg.arrivalZone ?? leg.zone) : null;
    if ((leg.departure && !departure) || (leg.arrival && !arrival) || (leg.departureDate && leg.departure)) {
      return "Revisá los horarios de los tramos.";
    }
    if (i === 0 && (leg.legKind === "outing" || leg.legKind === "return")) return "El viaje debe comenzar con la ida.";
    if (leg.legKind === "return" && i !== legs.length - 1) return "La vuelta debe ser el último tramo.";
    if (leg.legKind === "outing" && pointsForLeg(leg).length) return "Cada paseo admite un único destino.";
    const legacy = editing && !leg.legKind;
    if (!legacy && i === 0 && (!departure || day !== start)) return "Elegí el día y la hora de salida del viaje.";
    if (!legacy && !dateOnly(day)) return `Elegí la fecha de salida del tramo ${i + 1}.`;
    if (!legacy && (day < previousDay || (previousTime && departure && departure < previousTime))) {
      return `El tramo ${i + 1} sale antes de que termine el tramo ${i}.`;
    }
    const knownStart = departure ?? (legacy ? null : previousTime);
    if (arrival && ((knownStart && arrival <= knownStart) || (!departure && leg.arrival.slice(0, 10) < day))) {
      return `La llegada del tramo ${i + 1} tiene que ser después de la salida.`;
    }
    previousTime = arrival ?? departure ?? previousTime;
    previousDay = leg.arrival.slice(0, 10) || day || previousDay || start;
  }
}
