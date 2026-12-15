import { reservationPriceOverrideFields } from "@/lib/booking/admin-price";
import { airportPickupPointSchema } from "./pickup-point-schema";
import { privateTransferSchema, privatePassengerCount, type PrivateTransfer } from "./private-transfer";
import { z } from "zod";
import { fareCounts, hasFullFare, sinAdultoMensaje } from "@/lib/booking/passenger-fares";
// El aeropuerto no exige documento (#206, #208) ni email (#239): el checkout los marca «(opcional)».
import {
  adminOptionalDocumentPassengerSchema as adminPassengerSchema,
  optionalContactPassengerSchema as passengerSchema,
  groupContactSchema, referredBySchema
} from "@/lib/booking/validation";

/**
 * Vuelo privado: el pasajero lo carga porque no figura en la lista del día (charter, avión
 * particular, taxi aéreo). No lo publica ninguna aerolínea, así que lo valida el servidor y queda
 * marcado con `source: "PASAJERO"` para que la operación lo revise.
 */
export const privateFlightSchema = z.object({
  number: z
    .string()
    .trim()
    .min(2, "Ingresá el número de vuelo o la matrícula (ej. LV-BET).")
    .max(24, "El número de vuelo es demasiado largo."),
  airline: z.string().trim().max(60).optional(),
  origin: z.string().trim().max(80).optional(),
  /** Fecha y hora local argentina en ISO con offset: `2026-11-05T14:30:00-03:00`. */
  scheduledAt: z
    .string()
    .min(10, "Ingresá la fecha y hora del vuelo.")
    .refine((valor) => !Number.isNaN(Date.parse(valor)), "La fecha y hora del vuelo no son válidas.")
});

const adminPrivateFlightSchema = privateFlightSchema.extend({
  pickupTime: z.iso.time({ precision: -1 }).optional()
});

export { airportPickupPointSchema };

/**
 * Idempotencia del alta (#139): la clave la genera el formulario del pasajero (`crypto.randomUUID()`)
 * y es la misma mientras dure ese intento. El servidor, si ya existe una reserva con esa clave,
 * devuelve **esa** en vez de crear otra y ocupar un segundo lugar. Opcional: cualquier cliente que
 * no la mande se comporta como antes.
 */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "La clave de idempotencia es demasiado corta.")
  .max(80, "La clave de idempotencia es demasiado larga.")
  .regex(/^[A-Za-z0-9._:-]+$/, "La clave de idempotencia tiene caracteres inválidos.");

/** Dónde se busca o se deja al pasajero. Compartido por el tramo único y por cada tramo del ida y vuelta. */
const airportPickupFields = {
  pickupName: z.string().max(120).optional(),
  pickupAddress: z.string().max(160).optional(),
  pickupPoint: airportPickupPointSchema.optional(),
  pickupNotes: z.string().max(300).optional()
};

/** Un tramo suelto del ida y vuelta: el vuelo de ese sentido y su pickup. */
const airportLegFields = z.object({
  flightNumber: z.string().min(3, "Ingresá el número de vuelo."),
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida."),
  ...airportPickupFields,
  /** Cuando viene, el vuelo no se busca: se reutiliza el del mismo número o se crea. */
  privateFlight: privateFlightSchema.optional()
});

/** Contrato del flujo público del aeropuerto: la reserva va atada a un vuelo, no a una salida fija. */
const airportReservationFields = z.object({
  routeSlug: z.string().min(1),
  flightNumber: z.string().min(3, "Ingresá el número de vuelo."),
  direction: z.enum(["ARRIVAL", "DEPARTURE"]),
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida."),
  passengerCount: z.coerce.number().min(1, "Al menos un pasajero.").pipe(z.int32()).default(1),
  halfFareCount: z.int32().min(0).optional(),
  /** Menores de 4 años: no pagan, pero ocupan un lugar. */
  freeFareCount: z.int32().min(0).optional(),
  /** Bultos de equipaje deportivo (esquí, snowboard, bici): se cobran por bulto. */
  sportsLuggageCount: z.number().int().min(0, "Cantidad inválida.").max(24, "Máximo 24 bultos por reserva.").optional(),
  passenger: passengerSchema,
  ...airportPickupFields,
  /** Clave del intento de alta, para no duplicar la reserva si el pasajero reintenta (#139). */
  idempotencyKey: idempotencyKeySchema.optional(),
  /** Cuando viene, el vuelo no se busca: se reutiliza el del mismo número o se crea. */
  privateFlight: privateFlightSchema.optional()
});

const halfFareFitsSeats = ({ halfFareCount = 0, freeFareCount = 0, passengerCount }: { halfFareCount?: number; freeFareCount?: number; passengerCount: number }) =>
  halfFareCount + freeFareCount <= passengerCount;
const halfFareCountError = {
  path: ["halfFareCount"],
  message: "La cantidad de menores no puede superar los lugares reservados."
};

const faresHaveFull = ({ halfFareCount = 0, freeFareCount = 0, passengerCount }: { halfFareCount?: number; freeFareCount?: number; passengerCount: number }) =>
  hasFullFare(fareCounts(passengerCount, halfFareCount, freeFareCount));
const noFullFareError = { path: ["freeFareCount"], message: sinAdultoMensaje };

export const airportReservationSchema = airportReservationFields
  .refine(halfFareFitsSeats, halfFareCountError)
  .refine(faresHaveFull, noFullFareError);
function stopsMatchCount(transfer: PrivateTransfer | undefined, count: number) {
  return !transfer || privatePassengerCount(transfer.stops) === count;
}

const airportContact = z.union([adminPassengerSchema, groupContactSchema]);
const missingSurname = { path: ["passenger", "lastName"], message: "Ingresá el apellido del pasajero." };
const stopCountError = { message: "La suma de pasajeros de las paradas debe coincidir con el total del grupo." };

export const adminAirportReservationSchema = airportReservationFields.extend({
  passenger: airportContact,
  privateFlight: adminPrivateFlightSchema.optional(),
  privateTransfer: privateTransferSchema.optional(),
  ...reservationPriceOverrideFields,
  referredBy: referredBySchema
})
  .refine(v => v.passenger.lastName !== "" || Boolean(v.privateTransfer?.referenceName), missingSurname)
  .refine(v => stopsMatchCount(v.privateTransfer, v.passengerCount), stopCountError)
  .refine(halfFareFitsSeats, halfFareCountError)
  .refine(faresHaveFull, noFullFareError);

export type AirportReservationInput = z.infer<typeof airportReservationSchema>;
export type AdminAirportReservationInput = z.infer<typeof adminAirportReservationSchema>;
export type PrivateFlightInput = z.infer<typeof adminPrivateFlightSchema>;

/**
 * Ida y vuelta (#36): dos tramos y los datos del pasajero **una sola vez**. Cada tramo lleva su
 * propio vuelo, su fecha y su pickup (el de la llegada es el destino; el de la salida, el origen).
 *
 * `firstLeg` dice **cuál de los dos va primero en el calendario**, porque el ida y vuelta se arma
 * en los dos sentidos: el pasajero puede llegar a San Martín y volver (`ARRIVAL`), o salir de San
 * Martín y regresar después (`DEPARTURE`). Los sentidos de cada tramo no cambian —la llegada
 * siempre es CPC → SMA—, lo que cambia es el orden: con `DEPARTURE` primero, la salida es la ida y
 * la llegada es la vuelta.
 */
const airportRoundTripFields = z.object({
  routeSlug: z.string().min(1),
  firstLeg: z.enum(["ARRIVAL", "DEPARTURE"]).default("ARRIVAL"),
  passengerCount: z.coerce.number().min(1, "Al menos un pasajero.").pipe(z.int32()).default(1),
  halfFareCount: z.int32().min(0).optional(),
  freeFareCount: z.int32().min(0).optional(),
  sportsLuggageCount: z.number().int().min(0, "Cantidad inválida.").max(24, "Máximo 24 bultos por reserva.").optional(),
  passenger: passengerSchema,
  /** Clave del intento de alta: los dos tramos se crean juntos, la clave es del viaje (#139). */
  idempotencyKey: idempotencyKeySchema.optional(),
  arrival: airportLegFields,
  departure: airportLegFields
});

/**
 * El segundo tramo no puede ser antes del primero, en cualquiera de los dos órdenes. Va por
 * `superRefine` —y no por `.refine(fn, errorFn)`— porque el error depende del orden: zod ignora
 * una función como mapa de error y publica `Invalid input` sin path.
 */
const roundTripChronology = (
  { arrival, departure, firstLeg }: { arrival: { serviceDate: string }; departure: { serviceDate: string }; firstLeg: "ARRIVAL" | "DEPARTURE" },
  context: z.RefinementCtx
) => {
  const vuelta = firstLeg === "ARRIVAL" ? "departure" : "arrival";
  const [primero, segundo] = firstLeg === "ARRIVAL" ? [arrival, departure] : [departure, arrival];
  if (segundo.serviceDate < primero.serviceDate) {
    context.addIssue({
      code: "custom",
      path: [vuelta, "serviceDate"],
      message: firstLeg === "ARRIVAL" ? "La vuelta no puede ser antes de la llegada." : "La vuelta no puede ser antes de la salida."
    });
  }
};

export const airportRoundTripSchema = airportRoundTripFields
  .refine(halfFareFitsSeats, halfFareCountError)
  .refine(faresHaveFull, noFullFareError)
  .superRefine(roundTripChronology);

/** Alta desde el panel: los datos de identidad del pasajero son opcionales. */
export const adminAirportRoundTripSchema = airportRoundTripFields
  .extend({
    passenger: airportContact, referredBy: referredBySchema,
    arrival: airportLegFields.extend({ ...reservationPriceOverrideFields, privateTransfer: privateTransferSchema.optional() }),
    departure: airportLegFields.extend({ ...reservationPriceOverrideFields, privateFlight: adminPrivateFlightSchema.optional(), privateTransfer: privateTransferSchema.optional() })
  })
  .refine(v => v.passenger.lastName !== "" || Boolean(v.arrival.privateTransfer?.referenceName && v.departure.privateTransfer?.referenceName), missingSurname)
  .refine(v => !(v.firstLeg === "ARRIVAL" ? v.departure : v.arrival).privateTransfer?.itinerary?.length,
    "Las paradas intermedias se cargan en la ida.")
  .refine(v => stopsMatchCount(v.arrival.privateTransfer, v.passengerCount) && stopsMatchCount(v.departure.privateTransfer, v.passengerCount), stopCountError)
  .refine(halfFareFitsSeats, halfFareCountError)
  .refine(faresHaveFull, noFullFareError)
  .superRefine(roundTripChronology);

/** Lo que manda el cliente: `firstLeg` es opcional (por defecto el viaje arranca con la llegada). */
export type AirportRoundTripInput = z.input<typeof airportRoundTripSchema>;
export type AdminAirportRoundTripInput = z.input<typeof adminAirportRoundTripSchema>;
/** Lo ya validado por el alta del panel: incluye los campos que el público no tiene (`referredBy`). */
export type AdminAirportRoundTripOutput = z.output<typeof adminAirportRoundTripSchema>;

