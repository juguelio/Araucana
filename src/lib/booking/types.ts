export const reservationStatuses = ["PENDING_PAYMENT", "DOCUMENTATION_PENDING", "CONFIRMED", "CANCELLED"] as const;
export const scheduleStatuses = ["OPEN", "DOCUMENTATION", "CLOSED"] as const;

export type ReservationStatus = (typeof reservationStatuses)[number];
export type ScheduleStatus = (typeof scheduleStatuses)[number];

export type PublicRouteDto = {
  id: string;
  slug: string;
  from: string;
  to: string;
  via: string;
  description: string;
  category: string;
  featured: boolean;
  durationMin: number;
  priceCents: number;
  price: number;
  currency: string;
  bookingMode: string;
  specialType?: string | null;
  serviceStartDate?: string | null;
  serviceEndDate?: string | null;
  stops?: unknown;
};

export type AdminRouteRowDto = PublicRouteDto & {
  isActive: boolean;
  scheduleCount: number;
};

export type ScheduleOptionDto = {
  id: string;
  route: PublicRouteDto;
  departureAt: Date;
  arrivalAt: Date;
  status: ScheduleStatus | string;
  availableSeats: number;
  totalSeats: number;
  priceCents: number;
  price: number;
  currency: string;
};

/**
 * Lo que el formulario de reserva necesita de cada salida. La ruta ya está en la página:
 * repetirla en cada una de las cientos de salidas era la mayor parte del HTML de /reservar.
 */
export type CheckoutScheduleDto = Omit<ScheduleOptionDto, "route">;

export type SeatOptionDto = {
  id: string;
  number: string;
  row: number;
  column: number;
  occupied: boolean;
};

export type SeatMapDto = {
  scheduleId: string;
  vehicleId: string | null;
  seats: SeatOptionDto[];
};

export type PassengerDto = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  documentType: string;
  documentId: string;
  nationality?: string | null;
};

export type PaymentDto = {
  updatedAt?: Date;
  provider: string;
  status: string;
  amountCents: number;
  amount: number;
  currency: string;
  appliedCents?: number | null;
  method?: string | null;
  externalRef?: string | null;
  receiptBlobUrl?: string | null;
  receiptBlobPathname?: string | null;
  receiptFileName?: string | null;
  receiptContentType?: string | null;
  receiptSize?: number | null;
  receiptUploadedAt?: Date | null;
};

export type TicketDto = {
  code: string;
  qrPayload: string;
};

/** Identidad de un pasajero de la reserva (#472). */
export type ReservationPassengerDto = {
  firstName: string;
  lastName: string;
  documentType: string;
  documentId: string;
};

/** Boleto numerado del servicio público (#370). */
export type ServiceTicketDto = {
  displayNumber: string;
  status: string;
  issuedAt: Date;
  origin: string;
  destination: string;
  departureAt?: Date | null;
  fareCents: number;
  currency: string;
  annulledAt?: Date | null;
  annulReason?: string | null;
  passengerIndex: number;
};

export type ReservationDetailDto = {
  editVersion?: string;
  id: string;
  offlineConfirmedAt?: Date;
  code: string;
  /** Ida y vuelta del aeropuerto (#36): id del viaje que comparten los dos tramos. */
  roundTripId?: string | null;
  /** Quién derivó la venta (#109): agencia, voucher o persona. Vacío cuando se vendió directo. */
  referredBy?: string | null;
  /** El otro tramo del ida y vuelta: en el panel para saltar de uno al otro, y en el voucher para
   *  mostrar los dos servicios en la misma tabla (#166). */
  roundTripPartner?: {
    code: string;
    shortCode: string;
    /** Estado, importe y pago del otro tramo: el voucher del ida y vuelta suma los dos. */
    status?: string;
    totalCents?: number;
    currency?: string;
    payment?: { status: string; amountCents: number; provider: string; currency?: string; appliedCents?: number | null } | null;
    direction: string | null;
    seated?: { from: string; to: string; departureAt: Date; serviceOrigin?: string };
    /** Datos del tramo compañero que imprime el voucher. `null` si no es un traslado al aeropuerto. */
    airport?: {
      direction: string | null;
      flightNumber: string;
      serviceDate: Date;
      pickupName: string | null;
      pickupAddress: string | null;
      pickupLatitude?: number | null;
      pickupLongitude?: number | null;
      pickupNotes: string | null;
      flight: {
        scheduledAt: Date;
        estimatedAt?: Date | null;
        status: string;
        pickupStartInitialAt?: Date | null;
        pickupStartOverrideAt?: Date | null;
      } | null;
    } | null;
  } | null;
  /** Código corto para dictar y buscar en el panel. Nunca abre la reserva: eso lo hace `code`. */
  shortCode: string;
  bookingMode: string;
  /** Boleto numerado del servicio público (#370). `null` en aeropuerto, Chapelco y charter. */
  serviceTicket?: ServiceTicketDto | null;
  /** Todos los boletos de la reserva; desde #472 hay uno por pasajero. */
  serviceTickets?: ServiceTicketDto[];
  /** Identidad de cada pasajero; el índice coincide con `passengerIndex` del boleto. */
  passengers?: ReservationPassengerDto[] | null;
  boardingStop?: string | null;
  dropoffStop?: string | null;
  passengerCount: number;
  halfFareCount?: number;
  freeFareCount?: number;
  status: ReservationStatus | string;
  /** Cancelación con motivo (#108): lo que escribió quien canceló, cuándo y quién fue. */
  cancellationReason?: string | null;
  cancelledAt?: Date | null;
  cancelledByName?: string | null;
  /** Restitución (#117): quién y cuándo volvió atrás, sin borrar la cancelación. */
  restoredAt?: Date | null;
  restoredByName?: string | null;
  seatNumber: string | null;
  totalCents: number;
  total: number;
  currency: string;
  createdAt: Date;
  route: PublicRouteDto;
  schedule: Omit<ScheduleOptionDto, "availableSeats" | "totalSeats">;
  passenger: PassengerDto;
  payment: PaymentDto | null;
  ticket: TicketDto | null;
  chapelcoDetails?: {
    serviceDate: Date;
    ascentSlot: string;
    pickupName: string;
    pickupAddress: string;
    pickupLatitude: number;
    pickupLongitude: number;
    pickupNotes?: string | null;
  } | null;
  airportDetails?: {
    isPrivate?: boolean;
    referenceName?: string | null;
    privateItinerary?: import("@/lib/airport/private-itinerary").PrivateItinerary;
    privateStops?: import("@/lib/airport/private-transfer").PrivateStop[];
    halfFareCount?: number;
    sportsLuggageCount?: number;
    sportsLuggageUnitCents?: number;
    zoneExtraCents?: number;
    paihuenUnitCents?: number;
    paihuenFareCents?: number;
    /** Vuelo de la reserva (puede faltar en reservas viejas o si el vuelo se borró). */
    flightId?: string | null;
    flightNumber: string;
    direction: string;
    serviceDate: Date;
    pickupName?: string | null;
    pickupAddress?: string | null;
    pickupLatitude?: number | null;
    pickupLongitude?: number | null;
    pickupNotes?: string | null;
    flight?: { scheduledAt: Date; estimatedAt: Date | null; status: string; pickupStartInitialAt?: Date | null; pickupStartOverrideAt?: Date | null } | null;
  } | null;
};

export type AdminScheduleRowDto = {
  id: string;
  vehicleActive?: boolean;
  occupiedSeats?: number;
  stopFares?: import("./stop-fares").StopFare[];
  bookingMode?: string;
  priceCents?: number;
  currency?: string;
  route: string;
  from: string;
  to: string;
  routeId: string;
  vehicleId: string | null;
  /** Issue #81: el calendario y el listado muestran la nave de cada salida. */
  vehicleName: string;
  vehiclePlate: string | null;
  vehicleInternalNumber: string | null;
  /** Chofer asignado a la salida (issue #174); se asigna desde Salidas del día y Servicio público. */
  driverId?: string | null;
  driverName?: string | null;
  /** Naves que se sumaron a la salida además de la principal (sus nombres). */
  extraVehicleNames?: string[];
  extraCrew?: { vehicleId: string; vehicleName: string; driverId: string | null; driverName: string | null }[];
  departureAt: Date;
  arrivalAt: Date;
  status: string;
  availableSeats: number;
  totalSeats: number;
};

export type AdminReservationRowDto = {
  editVersion?: string;
  id: string;
  code: string;
  shortCode: string;
  passenger: string;
  passengerPhone: string;
  /** DNI del pasajero; vacío = la reserva se cargó sin documento (19-nov) y queda marcada. */
  passengerDocumentId: string;
  creatorLabel: string;
  route: string;
  departureAt: Date;
  travelDay: string | null;
  seatNumber: string | null;
  bookingMode: string;
  passengerCount: number;
  chapelcoPickupName?: string | null;
  chapelcoAscentSlot?: string | null;
  flightNumber: string | null;
  airportTransfer?: {
    flightId: string | null;
    direction: "ARRIVAL" | "DEPARTURE";
    flightDay: string;
    otherPlace: string;
  } | null;
  status: string;
  paymentStatus: string | null;
  paymentProvider?: string | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  sharedTransfer?: boolean;
  paymentUpdatedAt: Date | null;
  canEditTotal: boolean;
  /** Total de la reserva, para registrar el pago desde el modal del listado. */
  totalCents: number;
  currency: string;
  hasReceipt: boolean;
  receiptFileName: string | null;
  receiptUploadedAt: Date | null;
  /** Motivo con el que se canceló. `null` en las que canceló el sistema sin dejar motivo. */
  cancellationReason?: string | null;
  createdAt: Date;
  /** Hora de salida en Argentina («10:00»), sólo si se conoce: salida programada o vuelo. */
  travelTime?: string | null;
  estimatedFlightTime?: boolean;
  /** Ida y vuelta: el otro tramo, para mostrarlos enlazados en el listado (20-nov). */
  roundTripPartner?: {
    code: string;
    shortCode: string;
    canShareTransfer: boolean;
    travelDay: string | null;
    travelTime: string | null;
    estimatedFlightTime?: boolean;
    isReturn: boolean;
  } | null;
};

/** Una página del listado de reservas del panel: `total` es el de la búsqueda, sin paginar. */
export type AdminReservationsPageDto = {
  items: AdminReservationRowDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
