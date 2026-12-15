import { optionalPassengerEmailSchema, passengerEmailSchema } from "./passenger-email";
import { reservationPriceOverrideFields } from "./admin-price";
import { z } from "zod";
import { fareCounts, hasFullFare, sinAdultoMensaje } from "./passenger-fares";
import { normalizePassengerDocument, normalizePassengerPhone, passengerDocumentError, phoneFormatError } from "./passenger-contact";

const passengerFieldsSchema = z.object({
  firstName: z.string().min(2, "Ingresa el nombre del pasajero."),
  lastName: z.string().min(2, "Ingresa el apellido del pasajero."),
  email: passengerEmailSchema,
  phone: z.string().transform((value, ctx) => {
    const phone = normalizePassengerPhone(value);
    if (phone) return phone;
    ctx.addIssue({ code: "custom", message: phoneFormatError });
    return z.NEVER;
  }),
  documentType: z.string().min(1, "Selecciona el tipo de documento."),
  documentId: z.string(),
  nationality: z.string().nullable().optional()
});

function validatePassengerDocument<T extends { documentType: string; documentId: string }>(passenger: T, ctx: z.RefinementCtx, optional = false) {
  const message = passengerDocumentError(passenger.documentType, passenger.documentId, optional);
  if (message) {
    ctx.addIssue({ code: "custom", path: ["documentId"], message });
    return z.NEVER;
  }
  return { ...passenger, documentId: normalizePassengerDocument(passenger.documentType, passenger.documentId) };
}

export const passengerSchema = passengerFieldsSchema.transform((passenger, ctx) => validatePassengerDocument(passenger, ctx));

/** Identidad de un acompañante (#472): nombre, apellido y documento, sin email ni teléfono. */
const passengerIdentityFieldsSchema = z.object({
  firstName: z.string().trim().min(2, "Ingresa el nombre del pasajero."),
  lastName: z.string().trim().min(2, "Ingresa el apellido del pasajero."),
  documentType: z.string().min(1, "Selecciona el tipo de documento."),
  documentId: z.string()
});

export const passengerIdentitySchema = passengerIdentityFieldsSchema.transform((passenger: z.infer<typeof passengerIdentityFieldsSchema>, ctx: z.RefinementCtx) => validatePassengerDocument(passenger, ctx));

/**
 * El traslado al aeropuerto se reserva sin documento (#206, #208) y, desde el 18-nov, sin email
 * (#239): el pasajero se toma por teléfono o en el mostrador y el correo no siempre lo tienen a
 * mano. El checkout muestra los dos campos como «(opcional)». Si vienen cargados se validan igual
 * que siempre; vacíos pasan, y el email queda `""` como ya lo guarda el alta del panel.
 * Chapelco y las rutas los siguen exigiendo con `passengerSchema`.
 */
export const optionalContactPassengerSchema = passengerFieldsSchema
  .extend({
    email: optionalPassengerEmailSchema.default(""),
    documentId: passengerFieldsSchema.shape.documentId.default("")
  })
  .transform((passenger, ctx) => validatePassengerDocument(passenger, ctx, true));

/**
 * El panel carga reservas de pasajeros que se toman por teléfono o en el mostrador, y muchas veces
 * no hay email ni teléfono a mano: inventarlos es peor que dejarlos vacíos (#241). Hasta que no
 * existan los avisos automáticos al pasajero, los dos son opcionales desde el panel y se guardan
 * como `""`.
 *
 * Cuando empiecen los emails automáticos de reserva, esto pasa a `true` y los dos campos vuelven a
 * ser obligatorios en el alta y en la edición, **en un solo lugar**: ningún formulario repite la
 * condición. Los checkouts públicos no dependen de esta constante.
 */
export const PANEL_EXIGE_CONTACTO = false;

/** Teléfono del panel: mismo formato que siempre cuando viene, vacío cuando no hay dato (#241). */
const adminPhoneField = z.string().transform((value, ctx) => {
  if (!value.trim() && !PANEL_EXIGE_CONTACTO) return "";
  const phone = normalizePassengerPhone(value);
  if (phone) return phone;
  ctx.addIssue({ code: "custom", message: phoneFormatError });
  return z.NEVER;
});

const adminPassengerFields = passengerFieldsSchema.extend({
  email: optionalPassengerEmailSchema,
  phone: adminPhoneField
});

/**
 * El alta del panel acepta el DNI vacío (19-nov: «se guarda igual sin documento y la reserva queda
 * marcada para completarla después»). Antes lo exigía el #122 porque la planilla del chofer salía
 * con «—»; ahora se puede cargar sin DNI y la reserva queda marcada «Falta documento» hasta que
 * alguien lo complete. Si viene cargado se valida igual que siempre.
 */
export const adminPassengerSchema = adminPassengerFields.extend({
  email: adminPassengerFields.shape.email.default(""),
  documentId: adminPassengerFields.shape.documentId.default("")
}).transform((passenger, ctx) => validatePassengerDocument(passenger, ctx, true));

/** Lo mismo desde el panel: el aeropuerto no exige documento, ni al pasajero ni al operador. */
export const adminOptionalDocumentPassengerSchema = adminPassengerSchema;

// Un referente puede identificarse con un único nombre. Exigir teléfono aunque sea venta del panel.
export const groupContactSchema = passengerFieldsSchema.extend({
  firstName: z.string().trim().min(2, "Ingresá el referente del grupo.").max(120),
  lastName: z.literal(""),
  email: optionalPassengerEmailSchema.default(""),
  documentId: passengerFieldsSchema.shape.documentId.default("")
}).transform((passenger, ctx) => validatePassengerDocument(passenger, ctx, true));

export const adminPassengerPatchSchema = adminPassengerFields.partial();

const fareCounter = z.coerce.number().min(0, "La cantidad no puede ser negativa.").pipe(z.int32()).default(0);

/**
 * Quién derivó la venta (una agencia, un voucher): texto libre y opcional (#109). Va **sólo** en
 * los contratos del panel — las agencias no tienen usuario en la app y el formulario público no
 * tiene por qué declarar quién vendió.
 */
export const referredBySchema = z
  .string()
  .trim()
  .max(120, "El origen de la venta puede tener hasta 120 caracteres.")
  .optional();

const reservationFields = z.object({
    scheduleId: z.string().min(1, "Selecciona una salida."),
    seatNumber: z.string().optional(),
    requestDisabilityFare: z.boolean().optional(),
    boardingStop: z.string().trim().min(1).max(160).optional(),
    dropoffStop: z.string().trim().min(1).max(160).optional(),
    passengerCount: z.coerce.number().min(1, "Selecciona al menos un asiento.").pipe(z.int32()).default(1),
    // Tarifas por edad: ambos contadores van incluidos dentro de passengerCount.
    halfFareCount: fareCounter,
    freeFareCount: fareCounter,
    /** Acompañantes, sin el titular: uno por cada lugar extra (#472). */
    additionalPassengers: z.array(passengerIdentitySchema).default([]),
  passenger: passengerSchema
});

// Media tarifa y sin cargo van dentro del total de pasajeros, nunca por encima.
const faresFitPassengers = ({ halfFareCount = 0, freeFareCount = 0, passengerCount }: { halfFareCount?: number; freeFareCount?: number; passengerCount: number }) =>
  halfFareCount + freeFareCount <= passengerCount;
const faresNotFitError = {
  path: ["halfFareCount"],
  message: "La cantidad de menores no puede superar la de pasajeros."
};

// Alguien paga tarifa entera: sin esto, 6 pasajeros «menores de 4» creaban una reserva de $0.
const faresHaveFull = ({ halfFareCount = 0, freeFareCount = 0, passengerCount }: { halfFareCount?: number; freeFareCount?: number; passengerCount: number }) =>
  hasFullFare(fareCounts(passengerCount, halfFareCount, freeFareCount));
const noFullFareError = { path: ["freeFareCount"], message: sinAdultoMensaje };

export const createReservationSchema = reservationFields
  .refine(faresFitPassengers, faresNotFitError)
  .refine(faresHaveFull, noFullFareError)
  .refine(
    ({ passengerCount, additionalPassengers }: { passengerCount: number; additionalPassengers: unknown[] }) => additionalPassengers.length === passengerCount - 1,
    {
      path: ["additionalPassengers"],
      message: "Completá los datos de cada pasajero: falta el nombre o el documento de un acompañante."
    }
  );

export const adminReservationSchema = reservationFields
  .extend({
    passenger: adminPassengerSchema,
    ...reservationPriceOverrideFields,
    referredBy: referredBySchema
  })
  .refine(faresFitPassengers, faresNotFitError)
  .refine(faresHaveFull, noFullFareError);

/**
 * Ida y vuelta de una ruta regular desde el panel (pedido de Jugue, 18-nov: «Nueva reserva» con el
 * template del aeropuerto). Plano a propósito: los nombres son los del formulario, así cada error
 * vuelve marcado en su campo (`scheduleId` la ida, `returnScheduleId` la vuelta).
 */
export const adminRouteRoundTripSchema = reservationFields
  .omit({ seatNumber: true })
  .extend({
    returnScheduleId: z.string().min(1, "Elegí la salida de la vuelta."),
    returnBoardingStop: z.string().trim().min(1).max(160).optional(),
    returnDropoffStop: z.string().trim().min(1).max(160).optional(),
    passenger: adminPassengerSchema,
    ...reservationPriceOverrideFields,
    referredBy: referredBySchema
  })
  .refine(faresFitPassengers, faresNotFitError)
  .refine(faresHaveFull, noFullFareError)
  .refine((viaje) => viaje.returnScheduleId !== viaje.scheduleId, {
    path: ["returnScheduleId"],
    message: "La vuelta tiene que ser otra salida que la ida."
  });

export type AdminRouteRoundTripInput = z.input<typeof adminRouteRoundTripSchema>;

export type CreateReservationInput = z.infer<typeof createReservationSchema>;
export type AdminReservationInput = z.infer<typeof adminReservationSchema>;
export type PassengerInput = z.infer<typeof passengerSchema>;
export type PassengerIdentityInput = z.infer<typeof passengerIdentitySchema>;
