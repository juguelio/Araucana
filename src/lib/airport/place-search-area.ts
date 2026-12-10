export const airportSearchCenter = { lat: -40.153, lng: -71.344 };
export const airportSearchBounds = { south: -40.22, west: -71.48, north: -40.04, east: -71.07 };
// Búsqueda del panel para privados y viajes especiales: Neuquén y el corredor andino hasta El Bolsón.
export const regionalPlaceSearchBounds = { south: -42.2, west: -72.2, north: -36, east: -67.4 };
export const airportSearchLocality = "San Martín de los Andes";

export function normalizePlaceText(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function splitPlaceQuery(query: string) {
  const [name, ...context] = query.split(",").map((part) => part.trim()).filter(Boolean);
  // LocationIQ también escribe las direcciones como «421, Eduardo Elordi, …».
  if (/^\d{1,5}[a-z]?$/i.test(name ?? "") && /\p{L}/u.test(context[0] ?? "")) {
    const [street, ...area] = context;
    return { name: `${street} ${name}`, context: area.join(", ") };
  }
  return { name: name ?? "", context: context.join(", ") };
}

export function splitStreetAddress(name: string) {
  const match = /^(.*\p{L}.*?)\s+(\d+[a-z]?)$/iu.exec(name);
  return match ? { street: match[1], number: match[2].toLowerCase() } : null;
}

/** Busca por el nombre distintivo aunque el pasajero confunda hotel y hostal. */
export function lodgingSearchQuery(query: string) {
  const { name, context } = splitPlaceQuery(query);
  if (splitStreetAddress(name)) return null;
  const normalized = normalizePlaceText(name);
  const prefix = /^(?:hotel(?:es)?|hote|hostal|hosteria|hostel|cab(?:ana)?s?|apart(?: hotel)?)\s+/;
  if (!prefix.test(normalized)) return null;
  const distinctive = normalized
    .replace(prefix, "")
    .replace(/^(?:(?:de|del|la|las|el|los)(?:\s+|$))+/, "");
  if (distinctive.length < 3) return null;
  return [distinctive, context].filter(Boolean).join(", ");
}

export function prioritizeLocalPlaces<T>(places: T[], label: (place: T) => string) {
  const locality = normalizePlaceText(airportSearchLocality);
  const local = (place: T) => normalizePlaceText(label(place)).includes(locality);
  return [...places].sort((a, b) => Number(local(b)) - Number(local(a)));
}

export function intersectionStreets(query: string) {
  const streets = query.split(",", 1)[0].trim().replace(/^(?:la\s+)?(?:esquina|esq\.?)\s+(?:de\s+)?/i, "");
  // Conservar la segunda parte vacía para poder pedir todas las esquinas de una calle.
  const explicit = streets.split(/\s+(?:esquina|esq\.?)(?:\s+(?:con|de))?(?:\s+|$)|\s*&\s*/i);
  return explicit.length > 1 ? explicit : streets.split(/\s+y(?:\s+|$)/i);
}

export function isIntersectionQuery(query: string) {
  const parts = intersectionStreets(query);
  return parts.length === 2 && parts[0].trim().length >= 2;
}
