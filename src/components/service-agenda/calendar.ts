import { fechaUTC, sumarDias } from "@/lib/school-runs/week";

const mesLargo = new Intl.DateTimeFormat("es-AR", { month: "long", timeZone: "UTC" });
const fechaLarga = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });

export function tituloMes(inicio: Date) {
  const nombre = mesLargo.format(inicio);
  return `${nombre[0].toUpperCase()}${nombre.slice(1)} ${inicio.getUTCFullYear()}`;
}

export function etiquetaDia(date: string, cantidad: number, singular: string, plural: string) {
  return `${fechaLarga.format(fechaUTC(date)!)}, ${cantidad} ${cantidad === 1 ? singular : plural}`;
}

// Las fechas contiguas sólo completan la grilla de lunes a domingo. No se solicitan servicios de otros meses.
export function bordesMes(inicio: Date, dias: string[]) {
  const antes = (inicio.getUTCDay() + 6) % 7;
  const despues = (7 - (antes + dias.length) % 7) % 7;
  return {
    antes: Array.from({ length: antes }, (_, i) => sumarDias(dias[0], i - antes)),
    despues: Array.from({ length: despues }, (_, i) => sumarDias(dias[dias.length - 1], i + 1))
  };
}

export const weekdays = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
export const nombreDia = (indice: number) => weekdays[indice].slice(0, 3);

export function semanasMes(dias: string[]) {
  if (!dias.length) return [];
  const { antes, despues } = bordesMes(fechaUTC(dias[0])!, dias);
  const celdas = [...antes.map(() => ""), ...dias, ...despues.map(() => "")];
  return Array.from({ length: celdas.length / 7 }, (_, i) => celdas.slice(i * 7, i * 7 + 7));
}
