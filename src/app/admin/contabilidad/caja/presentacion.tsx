import type { Seleccion } from "./periodo";

export type Enlace = (filtros?: Partial<Seleccion>, ancla?: string) => string;
export type Importe = (centavos: number) => string;

export function formatearImportes(moneda: string): Importe {
  const decimales = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  if (!/^[A-Z]{3}$/.test(moneda)) {
    const numero = new Intl.NumberFormat("es-AR", decimales);
    return centavos => moneda + " " + numero.format(centavos / 100);
  }
  const fmt = new Intl.NumberFormat("es-AR", { style: "currency", currency: moneda, ...decimales });
  return centavos => fmt.format(centavos / 100);
}

export function cantidad(n: number, singular: string, plural = singular + "s") {
  return n.toLocaleString("es-AR") + " " + (n === 1 ? singular : plural);
}

const trazos = {
  listo: "m4 12 5 5L20 6",
  resumen: "M3 3h7v9H3zM14 3h7v5h-7zM3 16h7v5H3zM14 12h7v9h-7z",
  anterior: "m15 6-6 6 6 6",
  siguiente: "m9 6 6 6-6 6",
  desplegar: "m6 9 6 6 6-6",
  volver: "M20 12H4m6-6-6 6 6 6",
  entrada: "M18 6 6 18M6 7v11h11",
  salida: "M6 18 18 6M7 6h11v11",
  caja: "M20 8V6H5a2 2 0 0 1 0-4h13v4M3 4v14a2 2 0 0 0 2 2h15V8H5M21 12h-5a2 2 0 0 0 0 4h5z",
  aeropuerto: "m21 16-7-5V5c0-3-4-3-4 0v6l-7 5v2l7-2v3l-2 2v1l4-1 4 1v-1l-2-2v-3l7 2z",
  publico: "M5 18h14V6c0-4-14-4-14 0zM5 7h14M5 13h14M7 18v3m10-3v3M8 15.5h1m6 0h1",
  especiales: "M4 17H2V5h14l6 7v5h-2M8 17h8M2 11h19M14 5v6M8 5v6M8 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm12 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
  concesiones: "M8 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM21 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM8 6h9a3 3 0 1 1 0 6H7a3 3 0 1 0 0 6h9",
  excursiones: "M2 20 10 5l4 8 3-5 5 12zm5-9 3 2 2-2m2 2 2 4",
  oficina: "M3 21h18M5 21V3h10v18m0-12h4v12M8 7h1m2 0h1m-4 4h1m2 0h1M9 21v-5h2v5",
  persona: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 1 1 16 0",
  aviso: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v6m0 3v.1",
  consulta: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9.5 9a2.5 2.5 0 0 1 5 .25c0 1.8-2.5 2-2.5 4.25m0 3v.1",
  reserva: "M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4V6Zm12 1v2m0 2v2m0 2v2",
  detalle: "M5 6h14M5 12h14M5 18h9"
};

export function Icono({ nombre }: { nombre: string }) {
  const trazo = Object.hasOwn(trazos, nombre) ? trazos[nombre as keyof typeof trazos] : trazos.detalle;
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={trazo} /></svg>;
}
