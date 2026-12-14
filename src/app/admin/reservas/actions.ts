"use server";

import { after } from "next/server";
import { collectionCurrency } from "@/lib/payments/currency";
import { avisarReservaConfirmada } from "@/lib/notifications/envios";
import { siteOrigin } from "@/lib/site-origin";
import { parseReservationPrice, reservationPriceError, reservationPriceOverride } from "@/lib/booking/admin-price";
import { idempotencyKeySchema } from "@/lib/airport/validation";
import { prisma } from "@/lib/db/prisma";
import { internationalPhoneInput, passengerPhoneWithCountry } from "@/lib/booking/passenger-contact";
import { reservationNotice, volverACobros } from "./notices";
import { del } from "@vercel/blob";
import { ApiError } from "@/lib/api/responses";
import { AuthorizationError } from "@/lib/auth/service";
import { uploadReservationReceipt } from "@/lib/payments/receipt-upload";
import type { AuditActor } from "@/lib/audit/record";
import { validateReceiptFile } from "@/lib/payments/receipt-storage";
import { manageReservation, reservationManagementSchema } from "@/lib/booking/admin-management";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentAdminOrRedirect, getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { reviewDisabilityDocument, approveManualPayment, rejectManualPayment, BookingError, createRouteRoundTripReservation, createWebReservation } from "@/lib/booking/repository";
import { adminReservationSchema, adminPassengerPatchSchema, adminRouteRoundTripSchema } from "@/lib/booking/validation";
import {
  errorState,
  successState,
  fieldErrorsFromZodError,
  type AdminFormState
} from "../form-state";

const INVALID_RECEIPT = "invalid:";

function receiptFile(formData: FormData) {
  const entry = formData.get("receipt");
  return entry instanceof File && entry.size > 0 ? entry : null;
}

/**
 * Sube el comprobante antes de registrar el pago. Devuelve `null` si quedó adjunto, el motivo si la
 * reserva no lo admite (el pago se registra igual y se avisa) o `INVALID_RECEIPT` + motivo si el
 * archivo es inválido (no se registra nada, para que el operador elija otro).
 */
async function attachReceiptBeforePayment(code: string, receipt: File, actor?: AuditActor | null): Promise<string | null> {
  try {
    await uploadReservationReceipt(code, receipt, undefined, actor);
    return null;
  } catch (error) {
    if (error instanceof ApiError && error.code === "VALIDATION_ERROR") return `${INVALID_RECEIPT}${error.message}`;
    if (error instanceof ApiError || error instanceof BookingError || error instanceof AuthorizationError) return error.message;
    return "No pudimos subir el archivo.";
  }
}

function value(formData: FormData, key: string) {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry.trim() : "";
}

/**
 * El teléfono llega como en el checkout del aeropuerto (19-nov: «que el formulario del pasajero sea
 * igual»): el código de país del desplegable con banderas y el número por separado. Se juntan acá,
 * igual que `buildPassengerPayload`; si ya escribieron el número completo, se respeta.
 */
function pasajeroDelFormulario(formData: FormData) {
  return {
    firstName: value(formData, "firstName"),
    lastName: value(formData, "lastName"),
    email: value(formData, "email"),
    phone: passengerPhoneWithCountry(value(formData, "phone"), value(formData, "phoneCountryCode")),
    documentType: value(formData, "documentType"),
    documentId: value(formData, "documentId"),
    nationality: value(formData, "nationality") || null
  };
}

export async function createAdminReservationAction(_prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const creator = await getCurrentReservationsUserOrRedirect();
  const token = value(formData, "submissionKey");
  if (token && !idempotencyKeySchema.safeParse(token).success) return errorState("Volvé a abrir el creador para iniciar esta reserva.");
  // El prefijo con barras separa el mostrador de las claves válidas del aeropuerto. El usuario
  // autenticado delimita sus propios intentos, aunque alguien reenvíe los mismos datos desde otra sesión.
  const adminSubmissionKey = token ? `regular/${creator.id}/${token}` : undefined;
  if (adminSubmissionKey) await abrirReservaDelIntento(adminSubmissionKey);
  const result = await guardarReservaDelPanel(formData, creator, adminSubmissionKey);
  // El envío concurrente puede haber perdido por clave única, asiento ocupado o último cupo.
  // El ganador ya confirmó toda la transacción, incluidos los dos tramos si había vuelta.
  if (adminSubmissionKey && result.status === "error") await abrirReservaDelIntento(adminSubmissionKey);
  return result;
}

async function abrirReservaDelIntento(idempotencyKey: string) {
  const previa = await prisma.reservation.findUnique({ where: { idempotencyKey }, select: { code: true } });
  if (previa) redirect(`/admin/reservas/${previa.code}`);
}

async function guardarReservaDelPanel(formData: FormData, creator: Awaited<ReturnType<typeof getCurrentReservationsUserOrRedirect>>, adminSubmissionKey?: string) {
  const overrideTotalCents = reservationPriceOverride(value(formData, "customPrice"), value(formData, "referredBy"));
  // Los errores vuelven como estado del formulario, no como `?notice=`: el usuario ve el campo
  // marcado, el foco va ahí y no pierde lo que ya cargó (#242).
  if (overrideTotalCents === null) return errorState(reservationPriceError, { customPrice: reservationPriceError });
  const price = { overrideTotalCents, overrideCurrency: value(formData, "overrideCurrency") || undefined };
  // Con «+ Agregar vuelta» el formulario manda la salida de la vuelta: se crean los dos tramos juntos.
  if (value(formData, "returnScheduleId")) return createAdminRouteRoundTrip(formData, price, creator, adminSubmissionKey);
  const parsed = adminReservationSchema.safeParse({
    ...price,
    scheduleId: value(formData, "scheduleId"),
    requestDisabilityFare: formData.get("requestDisabilityFare") === "on",
    boardingStop: value(formData, "boardingStop") || undefined,
    dropoffStop: value(formData, "dropoffStop") || undefined,
    referredBy: value(formData, "referredBy") || undefined,
    passengerCount: value(formData, "passengerCount"),
    // Los menores se cargaban en el formulario pero no llegaban: la reserva quedaba toda con tarifa
    // entera (18-nov). Ahora viajan como en la reserva web.
    halfFareCount: value(formData, "halfFareCount") || 0,
    freeFareCount: value(formData, "freeFareCount") || 0,
    passenger: pasajeroDelFormulario(formData)
  });

  if (!parsed.success) {
    const fieldErrors = fieldErrorsFromZodError(parsed.error);
    const cantidad = Object.keys(fieldErrors).length;
    const primero = parsed.error.issues[0]?.message ?? "Revisá los datos de la reserva.";
    return errorState(cantidad > 1 ? `Hay ${cantidad} datos para revisar.` : primero, fieldErrors);
  }

  let reservation: Awaited<ReturnType<typeof createWebReservation>>;
  try {
    reservation = await createWebReservation(parsed.data, { fromAdmin: true, creator, adminSubmissionKey });
  } catch (error) {
    return errorState(mensajeDeAlta(error));
  }

  revalidatePath("/admin/reservas");
  revalidatePath(`/admin/reservas/${reservation.code}`);
  revalidatePath(`/reservar/${reservation.route.slug}`);
  redirect(`/admin/reservas/${reservation.code}`);
}

/** Lo que ve quien carga la reserva cuando el alta no sale. */
function mensajeDeAlta(error: unknown) {
  if (!(error instanceof BookingError)) return "No pudimos crear la reserva. Intentalo nuevamente.";
  switch (error.code) {
    case "AIRPORT_SCHEDULE_NOT_BOOKABLE":
    case "DISABILITY_FARE_NOT_AVAILABLE":
    case "ROUND_TRIP_ROUTE_MISMATCH":
    case "INVALID_ROUND_TRIP_ORDER":
      return error.message;
    case "CAPACITY_FULL":
      return "No hay suficientes asientos disponibles para esa salida.";
    case "SCHEDULE_CLOSED":
      return "Una de las salidas ya no admite reservas. Volvé a elegir.";
    case "BOOKING_BUSY":
      return "La salida está recibiendo otras reservas en este momento. Intentalo nuevamente.";
    case "STOP_NOT_AVAILABLE":
      return "La parada seleccionada ya no está disponible. Volvé a elegir.";
    default:
      return "No pudimos crear la reserva. Intentalo nuevamente.";
  }
}

/**
 * Ida y vuelta de una ruta regular (pedido de Jugue, 18-nov): las dos reservas se crean juntas con el
 * mismo pasajero, y el panel abre la de ida, que muestra el otro tramo.
 */
async function createAdminRouteRoundTrip(
  formData: FormData,
  price: { overrideTotalCents?: number; overrideCurrency?: string },
  creator: Awaited<ReturnType<typeof getCurrentReservationsUserOrRedirect>>,
  adminSubmissionKey?: string
): Promise<AdminFormState> {
  const parsed = adminRouteRoundTripSchema.safeParse({
    ...price,
    scheduleId: value(formData, "scheduleId"),
    returnScheduleId: value(formData, "returnScheduleId"),
    requestDisabilityFare: formData.get("requestDisabilityFare") === "on",
    boardingStop: value(formData, "boardingStop") || undefined,
    dropoffStop: value(formData, "dropoffStop") || undefined,
    returnBoardingStop: value(formData, "returnBoardingStop") || undefined,
    returnDropoffStop: value(formData, "returnDropoffStop") || undefined,
    referredBy: value(formData, "referredBy") || undefined,
    passengerCount: value(formData, "passengerCount"),
    halfFareCount: value(formData, "halfFareCount") || 0,
    freeFareCount: value(formData, "freeFareCount") || 0,
    passenger: pasajeroDelFormulario(formData)
  });
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFromZodError(parsed.error);
    const cantidad = Object.keys(fieldErrors).length;
    const primero = parsed.error.issues[0]?.message ?? "Revisá los datos de la reserva.";
    return errorState(cantidad > 1 ? `Hay ${cantidad} datos para revisar.` : primero, fieldErrors);
  }

  let viaje: Awaited<ReturnType<typeof createRouteRoundTripReservation>>;
  try {
    viaje = await createRouteRoundTripReservation(parsed.data, { creator, adminSubmissionKey });
  } catch (error) {
    return errorState(mensajeDeAlta(error));
  }

  revalidatePath("/admin/reservas");
  for (const tramo of [viaje.ida, viaje.vuelta]) {
    revalidatePath(`/admin/reservas/${tramo.code}`);
    revalidatePath(`/reservar/${tramo.route.slug}`);
  }
  redirect(`/admin/reservas/${viaje.ida.code}`);
}

/**
 * El listado del que vino la acción, con sus filtros: validar cinco comprobantes seguidos no puede
 * obligar a rearmar la cola después de cada uno (19-nov). Sale del `listQuery` que mandan los
 * formularios del listado, nunca de la URL del navegador.
 */
function listadoDeVuelta(formData: FormData) {
  const query = formData.has("listQuery") ? value(formData, "listQuery").slice(0, 4096) : "";
  return { path: "/admin/reservas", query };
}

async function reviewPaymentAction(formData: FormData, decision: "approve" | "reject") {
  const actor = await getCurrentReservationsUserOrRedirect();
  const code = value(formData, "code").toUpperCase();
  const cobros = value(formData, "cobros");
  const origen = listadoDeVuelta(formData);
  const { path, query } = volverACobros(cobros) && /^ARC-[A-Z0-9-]+$/.test(code)
    ? { path: `/admin/reservas/${code}`, query: new URLSearchParams({ cobros }).toString() }
    : origen;
  if (!code) redirect(reservationNotice(path, "Falta el código de reserva.", query));
  const currency = collectionCurrency.safeParse(value(formData, "paymentCurrency"));
  const expectedCurrency = value(formData, "expectedCurrency") || undefined;
  if (decision === "approve" && formData.has("paymentCurrency") && !currency.success) {
    redirect(reservationNotice(path, "Elegí pesos o dólares.", query));
  }
  try {
    await (decision === "approve" ? approveManualPayment(code, actor, currency.success ? {
      currency: currency.data, expectedCurrency,
      amountCents: parseReservationPrice(value(formData, "paymentAmount")) ?? undefined
    } : undefined) : rejectManualPayment(code, actor));
  } catch (error) {
    if (error instanceof BookingError) {
      redirect(reservationNotice(path, error.message, query));
    }
    throw error;
  }
  revalidatePath("/admin/reservas");
  revalidatePath(`/admin/reservas/${code}`);
  revalidatePath(`/reservas/${code}`);
  revalidatePath("/admin/contabilidad");
  revalidatePath("/admin/clientes");
  revalidatePath("/admin/reportes");
  // Validado el pago, la reserva quedó confirmada: email y WhatsApp al pasajero (si están prendidos).
  if (decision === "approve") {
    const sitio = process.env.PUBLIC_SITE_URL?.trim() || await siteOrigin();
    after(() => avisarReservaConfirmada(code, sitio).then(() => undefined, () => undefined));
  }
  const aviso = decision === "approve" ? "Pago validado con éxito." : "Comprobante rechazado. El pasajero puede enviar uno nuevo.";
  redirect(volverACobros(value(formData, "cobros"), aviso) ?? reservationNotice(path, aviso, query));
}

async function reviewDisabilityDocumentAction(formData: FormData, decision: "APPROVED" | "REJECTED") {
  const actor = await getCurrentAdminOrRedirect();
  const code = value(formData, "code");
  const { path, query } = listadoDeVuelta(formData);
  try {
    await reviewDisabilityDocument(code, decision, value(formData, "receiptVersion"), actor);
  } catch (error) {
    if (error instanceof BookingError) redirect(reservationNotice(path, error.message, query));
    throw error;
  }

  revalidatePath("/admin/reservas");
  revalidatePath(`/admin/reservas/${code}`);
  revalidatePath(`/reservas/${code}`);
  const message = decision === "APPROVED" ? "Documentación aprobada. Reserva sin cargo confirmada." : "Documentación rechazada. El pasajero puede subir un comprobante nuevo.";
  redirect(reservationNotice(path, message, query));
}

export async function approveDisabilityDocumentAction(formData: FormData) {
  return reviewDisabilityDocumentAction(formData, "APPROVED");
}

export async function rejectDisabilityDocumentAction(formData: FormData) {
  return reviewDisabilityDocumentAction(formData, "REJECTED");
}

export async function approveManualPaymentAction(formData: FormData) {
  return reviewPaymentAction(formData, "approve");
}

export async function rejectManualPaymentAction(formData: FormData) {
  return reviewPaymentAction(formData, "reject");
}

export async function updateReservationAction(_state: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const actor = await getCurrentReservationsUserOrRedirect();
  const code = value(formData, "code").toUpperCase();
  if (!/^ARC-[A-Z0-9-]+$/.test(code)) return errorState("No encontramos la reserva.");

  const passenger = Object.fromEntries(Object.keys(adminPassengerPatchSchema.shape)
    .filter((key) => formData.has(key))
    .map((key) => {
      const text = value(formData, key);
      return [key, key === "email" ? text.toLowerCase() : key === "nationality" ? text || null : text];
    }));
  if (formData.has("phone") && formData.has("phoneCountryCode")) {
    const phone = value(formData, "phone");
    const prefix = value(formData, "phoneCountryCode");
    if (phone && !prefix && !internationalPhoneInput(phone)) return errorState("", { phoneCountryCode: "Elegí el código de país." });
    passenger.phone = passengerPhoneWithCountry(phone, prefix);
  }
  const notes = formData.has("notes") ? value(formData, "notes") : undefined;
  // Sólo viaja si el formulario lo mandó: así una edición que no toca el origen no lo borra.
  const referredBy = formData.has("referredBy") ? value(formData, "referredBy") : undefined;
  let pickup;
  if (formData.has("address")) {
    const address = value(formData, "address");
    const latitude = value(formData, "latitude");
    const longitude = value(formData, "longitude");
    if (Boolean(latitude) !== Boolean(longitude)) {
      return errorState("", { pickupPoint: "El punto del mapa quedó incompleto. Marcá de nuevo el lugar." });
    }
    if (latitude && longitude) {
      if (formData.get("confirmed") !== "on") {
        return errorState("", { pickupPoint: "Confirmá el punto de traslado en el mapa." });
      }
      pickup = { address, point: [Number(latitude), Number(longitude)] };
    } else if (address) {
      // Sin coordenadas (#268): el alojamiento que no está en el mapa se guarda como texto, el
      // mismo camino que una dirección sin geometría. La pantalla avisa que va sin punto.
      pickup = { address, point: null };
    } else {
      return errorState("", { address: "Ingresá una dirección o marcá el punto del traslado en el mapa." });
    }
  }
  const priceChanged = formData.has("customPrice");
  const paymentChanged = formData.has("method") || formData.has("reference") || formData.has("paymentCurrency");
  const totalCents = priceChanged ? parseReservationPrice(value(formData, "customPrice")) : undefined;
  if (totalCents === null) return errorState("", { customPrice: reservationPriceError });
  // Cantidad de pasajeros y equipaje (#267): sólo viajan si el formulario los mandó, así una
  // edición que no los toca no los reescribe.
  const passengerCount = formData.has("passengerCount") ? value(formData, "passengerCount") : undefined;
  const previousStops = formData.getAll("previousStopPassengers");
  const nextStops = formData.getAll("stopPassengers");
  const privateStopCounts = formData.has("privateStop") ? formData.getAll("privateStop").map((destination, index) => ({
    destination, previous: Number(previousStops[index]), passengers: Number(nextStops[index])
  })) : undefined;
  let privateStopPlaces: unknown;
  if (formData.has("privateStopPlaces")) {
    try { privateStopPlaces = JSON.parse(value(formData, "privateStopPlaces")); }
    catch { return errorState("Revisá los alojamientos de las paradas."); }
  }
  const sportsLuggageCount = formData.has("sportsLuggageCount") ? value(formData, "sportsLuggageCount") : undefined;
  const halfFareCount = formData.has("halfFareCount") ? value(formData, "halfFareCount") : undefined;
  const freeFareCount = formData.has("freeFareCount") ? value(formData, "freeFareCount") : undefined;
  // Vacío = baja en el destino final; por eso viaja aunque esté vacío.
  const boardingStop = formData.has("boardingStop") ? value(formData, "boardingStop") : undefined;
  const dropoffStop = formData.has("dropoffStop") ? value(formData, "dropoffStop") : undefined;
  const pickupName = formData.has("pickupName") ? value(formData, "pickupName") : undefined;
  // Cambio de servicio: el formulario manda sólo el campo del tipo de reserva y sólo si cambió.
  const move = formData.has("moveScheduleId") ? { mode: "SEATED", scheduleId: value(formData, "moveScheduleId") }
    : formData.has("moveFlightId") ? {
      mode: "AIRPORT", flightId: value(formData, "moveFlightId"),
      ...(formData.has("previousFlightId") ? { previousFlightId: value(formData, "previousFlightId") || null } : {}),
      ...(formData.get("moveAllowStarted") === "on" ? { allowStarted: true } : {})
    }
      : formData.has("moveServiceDate") ? { mode: "CHAPELCO", serviceDate: value(formData, "moveServiceDate"), ascentSlot: value(formData, "moveAscentSlot") }
        : undefined;
  const financial = priceChanged || paymentChanged ? {
    operation: value(formData, "financialOperation"),
    totalCents,
    expectedTotalCents: formData.has("expectedTotalCents") ? Number(value(formData, "expectedTotalCents")) : undefined,
    paymentCurrency: value(formData, "paymentCurrency") || undefined,
    paymentAmountCents: formData.has("paymentAmount") ? parseReservationPrice(value(formData, "paymentAmount")) : undefined,
    expectedPaymentUpdatedAt: value(formData, "expectedPaymentUpdatedAt") || undefined,
    method: formData.has("method") ? value(formData, "method") : undefined,
    reference: formData.has("reference") ? value(formData, "reference") : undefined
  } : undefined;
  if (!pickup && notes === undefined && referredBy === undefined && !financial
    && passengerCount === undefined && !privateStopCounts && !privateStopPlaces && sportsLuggageCount === undefined && halfFareCount === undefined
    && freeFareCount === undefined && boardingStop === undefined && dropoffStop === undefined && pickupName === undefined && !move && Object.keys(passenger).length === 0) {
    return errorState("No hay cambios para guardar.");
  }

  const editVersion = value(formData, "editVersion");
  if (!/^[a-f0-9]{64}$/.test(editVersion)) return errorState("Volvé a abrir la reserva para comprobar su versión antes de editar.");
  const command = reservationManagementSchema.safeParse({
    operation: "edit", editVersion, passenger, pickup, notes, referredBy, financial,
    previousPassengerCounts: value(formData, "previousPassengerCounts") || undefined,
    passengerCount, privateStopCounts, privateStopPlaces, previousPickupVersion: value(formData, "previousPickupVersion") || undefined,
    sportsLuggageCount, halfFareCount, freeFareCount, boardingStop, dropoffStop, pickupName, move,
    acknowledgeTotalChange: formData.get("acknowledgeTotalChange") === "on",
    confirmedTotals: value(formData, "confirmedTotals") || undefined
  });
  if (!command.success) {
    const errors = fieldErrorsFromZodError(command.error);
    for (const issue of command.error.issues) {
      const [group, field] = issue.path;
      if (group === "pickup" && field === "point") errors.pickupPoint = "Marcá un punto válido en el mapa.";
      if (group === "financial" && field === "totalCents") errors.customPrice = reservationPriceError;
      if (group === "move" && (field === "flightId" || field === "scheduleId" || field === "mode")) errors.move = issue.message;
      if (group === "privateStopCounts") errors.privateStopCounts = "Ingresá al menos un pasajero por parada.";
      if (group === "privateStopPlaces") errors.privateStopPlaces = "Revisá el alojamiento y el punto de cada parada.";
    }
    return errorState(Object.keys(errors).length ? "" : "Revisá los datos para guardar la reserva.", errors);
  }

  try {
    await manageReservation(code, command.data, actor);
  } catch (error) {
    if (!(error instanceof BookingError)) return errorState("No pudimos guardar los cambios. Intentalo de nuevo.");
    if (error.confirmation) return { ...errorState("", { totalChange: error.message }), confirmation: error.confirmation };
    let field: string | undefined;
    switch (error.code) {
      case "INVALID_PASSENGER_DOCUMENT": field = "documentId"; break;
      case "INVALID_PICKUP_ADDRESS": field = "address"; break;
      case "INVALID_PICKUP_POINT":
      case "OUTSIDE_PICKUP_ZONE": field = "pickupPoint"; break;
      case "STOP_NOT_AVAILABLE": field = "dropoffStop"; break;
      case "CAPACITY_FULL": field = move ? "move" : "passengerCount"; break;
      case "INVALID_PASSENGER_COUNT":
        if (passengerCount !== undefined) field = "passengerCount";
        else if (halfFareCount !== undefined && freeFareCount === undefined) field = "halfFareCount";
        else if (freeFareCount !== undefined && halfFareCount === undefined) field = "freeFareCount";
        else field = "minors";
        break;
      case "PAYMENT_LOCKED":
        field = priceChanged ? "customPrice" : paymentChanged ? (formData.has("method") ? "method" : "reference") : "totalChange";
        break;
      case "SERVICE_ALREADY_STARTED":
      case "FLIGHT_NOT_BOOKABLE":
      case "FLIGHT_NOT_FOUND":
      case "SCHEDULE_NOT_FOUND":
      case "ROUTE_NOT_FOUND":
        if (move) field = "move";
        break;
    }
    return field ? errorState("", { [field]: error.message }) : errorState(error.message);
  }

  for (const path of ["/admin/reservas", `/admin/reservas/${code}`, `/admin/reservas/${code}/editar`, `/admin/reservas/${code}/pago`, `/reservas/${code}`, "/admin/aeropuerto", "/admin/chapelco", "/chofer", "/admin/contabilidad", "/admin/clientes", "/admin/reportes"]) {
    revalidatePath(path);
  }
  if (value(formData, "origin") === "price-row") return successState("Precio actualizado.");
  if (["passenger-row", "flight-row"].includes(value(formData, "origin"))) return successState("Cambios guardados.");
  if (formData.has("listQuery")) {
    const { path, query } = listadoDeVuelta(formData);
    redirect(reservationNotice(path, "Cambios guardados.", query));
  }
  redirect(volverACobros(value(formData, "cobros"), "Cambios guardados.") ?? reservationNotice(`/admin/reservas/${code}`, "Cambios guardados."));
}



export async function manageReservationAction(formData: FormData) {
  const command = reservationManagementSchema.safeParse({
    operation: value(formData, "operation"),
    expectedPaymentUpdatedAt: value(formData, "expectedPaymentUpdatedAt"),
    expectedCurrency: value(formData, "expectedCurrency") || undefined,
    paymentCurrency: value(formData, "paymentCurrency") || undefined,
    paymentAmountCents: formData.has("paymentAmount") ? parseReservationPrice(value(formData, "paymentAmount")) : undefined,
    expectedTotalCents: formData.has("expectedTotalCents") ? Number(value(formData, "expectedTotalCents")) : undefined,
    reason: value(formData, "reason"),
    totalCents: parseReservationPrice(value(formData, "customPrice")),
    method: value(formData, "method"),
    reference: value(formData, "reference")
  });
  const user = command.success && command.data.operation === "delete"
    ? await getCurrentAdminOrRedirect()
    : await getCurrentReservationsUserOrRedirect();

  const code = value(formData, "code").toUpperCase();
  if (!/^ARC-[A-Z0-9-]+$/.test(code)) redirect("/admin/reservas");
  const detailPath = `/admin/reservas/${code}`;
  const listQuery = formData.has("listQuery") ? value(formData, "listQuery").slice(0, 4096) : null;
  const cobros = value(formData, "cobros");
  const errorQuery = listQuery ?? (volverACobros(cobros) ? new URLSearchParams({ cobros }).toString() : "");
  const returnPath = listQuery === null ? detailPath : "/admin/reservas";
  if (!command.success || command.data.operation === "edit") {
    const invalidPrice = !command.success && command.error.issues.some((issue) => ["totalCents", "paymentAmountCents"].includes(String(issue.path[0])));
    const invalidReason = !command.success && command.error.issues.some((issue) => issue.path[0] === "reason");
    redirect(reservationNotice(returnPath, invalidReason ? "Escribí el motivo de la cancelación (al menos 3 caracteres)." : invalidPrice ? reservationPriceError : "Revisá los datos ingresados.", errorQuery));
  }

  if (command.data.operation === "payment" && command.data.paymentCurrency && command.data.expectedCurrency &&
      command.data.paymentCurrency !== command.data.expectedCurrency && !command.data.paymentAmountCents) {
    redirect(reservationNotice(returnPath, "Ingresá el importe recibido en la moneda elegida.", errorQuery));
  }

  // Registrar el pago con su comprobante: el archivo se adjunta primero, mientras el pago todavía está
  // pendiente (después de aprobado ya no admite comprobantes), y recién después se aprueba el pago.
  const receipt = command.data.operation === "payment" ? receiptFile(formData) : null;
  let receiptProblem: string | null = null;
  if (receipt) {
    const invalid = validateReceiptFile(receipt);
    if (invalid) redirect(reservationNotice(returnPath, invalid, errorQuery));
    receiptProblem = await attachReceiptBeforePayment(code, receipt, user);
    if (receiptProblem?.startsWith(INVALID_RECEIPT)) {
      redirect(reservationNotice(returnPath, receiptProblem.slice(INVALID_RECEIPT.length), errorQuery));
    }
  }

  let result: Awaited<ReturnType<typeof manageReservation>>;
  try {
    result = await manageReservation(
      code,
      command.data.operation === "cancel"
        ? { ...command.data, cancelledBy: user.name?.trim() || user.email }
        : command.data.operation === "restore"
          ? { ...command.data, restoredBy: user.name?.trim() || user.email }
          : command.data,
      user
    );
  } catch (error) {
    const message = error instanceof BookingError ? error.message : "No pudimos actualizar la reserva. Intentalo de nuevo.";
    redirect(reservationNotice(returnPath, message, errorQuery));
  }

  let receiptCleanupFailed = false;
  if (result.receiptPath) {
    await del(result.receiptPath).catch(() => { receiptCleanupFailed = true; });
  }
  for (const path of ["/admin/reservas", detailPath, `${detailPath}/editar`, `${detailPath}/pago`, `/reservas/${code}`, "/admin/contabilidad", "/admin/clientes", "/admin/reportes", "/admin/aeropuerto", "/admin/chapelco", "/chofer"]) {
    revalidatePath(path);
  }

  if (command.data.operation === "undoPayment") {
    revalidatePath("/admin/aeropuerto/orden-de-servicio/ver");
    revalidatePath("/orden/[token]", "page");
  }
  const notices = {
    undoPayment: "Pago quitado. El importe quedó pendiente de cobro.",
    cancel: "Reserva cancelada.",
    restore: "Reserva restituida.",
    delete: receiptCleanupFailed ? "Reserva borrada. No pudimos eliminar el archivo del comprobante." : "Reserva borrada.",
    confirm: "Reserva confirmada.",
    payment: !receipt ? "Pago registrado." : receiptProblem
      ? `Pago registrado, pero el comprobante no se adjuntó: ${receiptProblem} Podés subirlo desde el listado.`
      : "Pago registrado con su comprobante.",
    correctPayment: "Datos del pago actualizados.",
    price: "Precio actualizado."
  };
  const target = command.data.operation === "delete" ? "/admin/reservas" : returnPath;
  redirect(volverACobros(cobros, notices[command.data.operation]) ?? reservationNotice(target, notices[command.data.operation], errorQuery));
}

/** «Reenviar los avisos que faltan»: vuelve a probar email y WhatsApp de una reserva confirmada. */
export async function reenviarAvisosAction(formData: FormData) {
  await getCurrentReservationsUserOrRedirect();
  const code = value(formData, "code").toUpperCase();
  const detalle = `/admin/reservas/${code}`;
  if (!/^ARC-[A-Z0-9-]+$/.test(code)) redirect(reservationNotice("/admin/reservas", "Falta el código de reserva."));
  const sitio = process.env.PUBLIC_SITE_URL?.trim() || await siteOrigin();
  const resultados = await avisarReservaConfirmada(code, sitio, { reintentar: true });
  revalidatePath(detalle);
  const texto = resultados.map((r) => `${r.canal === "EMAIL" ? "Email" : "WhatsApp"}: ${r.estado === "SENT" ? "enviado" : r.estado === "YA_ESTABA" ? "ya estaba enviado" : r.estado === "SKIPPED" ? `no se mandó (${r.detalle})` : `falló (${r.detalle})`}`).join(" · ");
  redirect(reservationNotice(detalle, texto || "No encontramos la reserva."));
}
