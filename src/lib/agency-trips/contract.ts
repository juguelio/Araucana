import { z } from "zod";
import { MAX_STORED_PASSENGERS } from "@/lib/booking/passenger-fares";
import { argentina, localDateTime, timezones } from "@/lib/special-trips/data";

export const agencyTripsPath = "/api/v1/agencias/viajes-especiales";
export const widgetSessionsPath = "/api/v1/agencias/widget/sesiones";
export const activationMinutes = 2;
export const widgetMinutes = 30;
export const referenceSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, "Usá de 1 a 100 letras, números, puntos, guiones o guiones bajos.");
const count = z.number({ error: "Indicá el total de pasajeros." }).int("Ingresá un número entero de pasajeros.")
  .min(1, "Indicá al menos un pasajero.").max(MAX_STORED_PASSENGERS, "La cantidad supera el máximo admitido.");
const place = z.string().trim().max(500).default("");

const tramoSchema = z.strictObject({
  origen: place, destino: place, descripcion: z.string().trim().max(4000).default(""),
  salida: z.string().max(16).default(""), llegada: z.string().max(16).default(""),
  zona: z.enum(timezones).default(argentina), zonaLlegada: z.enum(timezones).optional(),
  pais: z.enum(["AR", "CL", "AR_CL"]).default("AR")
}).superRefine((leg, ctx) => {
  if (!(leg.origen && leg.destino) && !leg.descripcion) {
    ctx.addIssue({ code: "custom", path: ["origen"], message: "Indicá origen y destino, o describí el recorrido." });
  }
  const start = localDateTime(leg.salida, leg.zona);
  const end = localDateTime(leg.llegada, leg.zonaLlegada ?? leg.zona);
  if (leg.salida && !start) ctx.addIssue({ code: "custom", path: ["salida"], message: "Revisá la fecha y hora local de salida." });
  if (leg.llegada && (!end || (start && end <= start))) {
    ctx.addIssue({ code: "custom", path: ["llegada"], message: "Revisá la fecha y hora de llegada. Debe ser posterior a la salida." });
  }
});

export const createAgencyTripSchema = z.strictObject({
  referencia: referenceSchema, pasajeros: count, tramos: z.array(tramoSchema).min(1).max(200)
}).superRefine((trip, ctx) => {
  if (!trip.tramos[0]?.salida) ctx.addIssue({ code: "custom", path: ["tramos", 0, "salida"], message: "Indicá el día y la hora de la primera salida." });
});

export const changePassengersSchema = z.strictObject({ clave: referenceSchema, pasajeros: count });
export type CreateAgencyTrip = z.output<typeof createAgencyTripSchema>;
export type PassengerChange = z.output<typeof changePassengersSchema>;
export type ReceivedChange = {
  numero: string; clave: string; pasajeros: number; estado: "pendiente" | "aplicado" | "sustituido" | "rechazado";
  creado: string; resuelto: string | null;
};
export type AgencyTripReceipt = {
  numero: string; referencia: string; pasajeros: number | null; estado: string; primeraNaveAsignada: boolean;
  tramos: { origen: string; destino: string; descripcion: string; salida: string; llegada: string; zona: string; zonaLlegada: string; pais: string }[];
  pedidos: ReceivedChange[];
};
