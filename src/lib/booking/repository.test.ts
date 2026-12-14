import { describe, expect, it, vi } from "vitest";
import { BookingError, createBookingRepository, pasajerosDeReserva } from "./repository";
import { adminScheduleWhere } from "./admin-filters";
import type { CreateReservationInput } from "./validation";

type RouteRecord = {
  id: string;
  slug: string;
  from: string;
  to: string;
  via: string;
  durationMin: number;
  priceCents: number;
  currency: string;
  category: string;
  description: string;
  featured: boolean;
  isActive: boolean;
  bookingMode: string;
  specialType?: string | null;
  stops: unknown;
};

type VehicleRecord = {
  id: string;
  name: string;
  seats: SeatRecord[];
};

type SeatRecord = {
  id: string;
  vehicleId: string;
  number: string;
  row: number;
  column: number;
};

type ScheduleRecord = {
  id: string;
  routeId: string;
  vehicleId: string;
  departureAt: Date;
  arrivalAt: Date;
  status: string;
  route: RouteRecord;
  vehicle: VehicleRecord;
};

type PassengerRecord = CreateReservationInput["passenger"] & {
  id: string;
};

type ReservationRecord = {
  id: string;
  code: string;
  shortCode: string;
  scheduleId: string;
  passengerId: string;
  seatId: string;
  seatNumber: string;
  status: string;
  totalCents: number;
  currency: string;
  createdAt: Date;
  schedule: ScheduleRecord;
  passenger: PassengerRecord;
  payment?: PaymentRecord;
  ticket?: TicketRecord;
};

type PaymentRecord = {
  id: string;
  reservationId: string;
  provider: string;
  status: string;
  amountCents: number;
  currency: string;
  externalRef: string | null;
  receiptBlobUrl?: string | null;
  receiptBlobPathname?: string | null;
  receiptFileName?: string | null;
  receiptContentType?: string | null;
  receiptSize?: number | null;
  receiptUploadedAt?: Date | null;
};

type TicketRecord = {
  id: string;
  reservationId: string;
  code: string;
  qrPayload: string;
};

type ServiceTicketRecord = {
  id: string;
  series: string;
  number: number;
  displayNumber: string;
  seriesId: string;
  reservationId: string;
  passengerIndex?: number;
  status: string;
  issuedAt: Date;
  issuedById?: string | null;
  issuedByName?: string | null;
  origin: string;
  destination: string;
  serviceDate: Date;
  departureAt?: Date | null;
  fareCents: number;
  currency: string;
  paymentMethod?: string | null;
};

class FakeBookingClient {
  route: RouteRecord;
  inactiveRoute: RouteRecord;
  airportRoute: RouteRecord;
  seats: SeatRecord[];
  vehicle: VehicleRecord;
  scheduleRecord: ScheduleRecord;
  /** Otras salidas (la vuelta de un ida y vuelta): cada una cuenta sólo sus reservas. */
  extraSchedules: ScheduleRecord[] = [];
  passengers: PassengerRecord[] = [];
  reservations: ReservationRecord[] = [];
  payments: PaymentRecord[] = [];
  tickets: TicketRecord[] = [];
  serviceTickets: ServiceTicketRecord[] = [];
  ticketCounter = 1;
  transactionCallCount = 0;
  onBeforeReservationCreate?: () => void;
  private activeTransactionAborted = false;

  constructor() {
    this.route = {
      id: "route-1",
      slug: "sma-bariloche-7-lagos",
      from: "SMA",
      to: "Bariloche",
      via: "Camino de los 7 Lagos",
      durationMin: 270,
      priceCents: 1890000,
      currency: "ARS",
      category: "Argentina",
      description: "Ruta escenica",
      featured: true,
      isActive: true,
      bookingMode: "SEATED",
      stops: []
    };
    this.inactiveRoute = {
      ...this.route,
      id: "route-inactive",
      slug: "sma-junin-inactiva",
      from: "SMA",
      to: "Junin",
      featured: false,
      isActive: false
    };
    this.airportRoute = {
      ...this.route,
      id: "route-airport",
      slug: "sma-aeropuerto-chapelco",
      from: "San Martín de los Andes",
      to: "Aeropuerto Chapelco (CPC)",
      bookingMode: "AIRPORT",
      specialType: "ARRIVAL",
      featured: false
    };
    this.seats = [
      { id: "seat-04", vehicleId: "vehicle-1", number: "04", row: 1, column: 4 },
      { id: "seat-05", vehicleId: "vehicle-1", number: "05", row: 2, column: 1 }
    ];
    this.vehicle = {
      id: "vehicle-1",
      name: "Araucana 24",
      seats: this.seats
    };
    this.scheduleRecord = {
      id: "schedule-1",
      routeId: this.route.id,
      vehicleId: this.vehicle.id,
      departureAt: new Date(Date.now() + 86400000),
      arrivalAt: new Date(Date.now() + 100000000),
      status: "OPEN",
      route: this.route,
      vehicle: this.vehicle
    };
  }

  travelRoute = {
    findMany: async (args?: { where?: { isActive?: boolean; bookingMode?: string | { notIn?: string[]; not?: string } } }) =>
      [this.route, this.inactiveRoute, this.airportRoute].filter((route) => {
        const where = args?.where;

        if (typeof where?.isActive === "boolean" && route.isActive !== where.isActive) {
          return false;
        }

        const mode = where?.bookingMode;
        if (typeof mode === "string") {
          return route.bookingMode === mode;
        }

        if (mode?.notIn?.includes(route.bookingMode) || mode?.not === route.bookingMode) {
          return false;
        }

        return true;
      }),
    findUnique: async ({ where }: { where: { slug?: string; id?: string } }) =>
      [this.route, this.inactiveRoute].find((route) => where.slug === route.slug || where.id === route.id) ?? null,
    findFirst: async ({ where }: { where: { slug?: string; id?: string; isActive?: boolean } }) =>
      [this.route, this.inactiveRoute].find((route) => {
        const matchesIdentity = where.slug === route.slug || where.id === route.id;
        const matchesActive = typeof where.isActive === "boolean" ? route.isActive === where.isActive : true;

        return matchesIdentity && matchesActive;
      }) ?? null
  };

  schedule = {
    findMany: async (args?: { include?: ScheduleInclude }) => [this.withScheduleRelations(args?.include)],
    findUnique: async ({ where, include }: { where: { id: string }; include?: ScheduleInclude }) => {
      const record = [this.scheduleRecord, ...this.extraSchedules].find((item) => item.id === where.id);
      return record ? this.withScheduleRelations(include, record) : null;
    }
  };

  seat = {
    findFirst: async ({ where }: { where: { vehicleId: string; number: string } }) =>
      this.seats.find((seat) => seat.vehicleId === where.vehicleId && seat.number === where.number) ?? null
  };

  reservation = {
    findFirst: async ({ where }: { where: ReservationWhere }) => {
      this.assertTransactionOpen();
      return (
        this.reservations.find((reservation) => {
          if (reservation.scheduleId !== where.scheduleId) {
            return false;
          }

          if (!this.matchesStatusFilter(reservation, where.status)) {
            return false;
          }

          return where.OR?.some((condition) => {
            return (
              (condition.seatNumber && condition.seatNumber === reservation.seatNumber) ||
              (condition.seatId && condition.seatId === reservation.seatId)
            );
          });
        }) ?? null
      );
    },
    findMany: async (args?: { skip?: number; take?: number }) => {
      this.assertTransactionOpen();
      const ordenadas = [...this.reservations].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const desde = args?.skip ?? 0;
      const hasta = args?.take === undefined ? undefined : desde + args.take;
      return ordenadas.slice(desde, hasta).map((reservation) => this.withRelations(reservation));
    },
    count: async () => {
      this.assertTransactionOpen();
      return this.reservations.length;
    },
    findUnique: async ({ where }: { where: { code: string } }) => {
      this.assertTransactionOpen();
      const reservation = this.reservations.find((item) => item.code === where.code);
      return reservation ? this.withRelations(reservation) : null;
    },
    update: async ({ where, data }: { where: { id: string }; data: Partial<ReservationRecord> }) => {
      this.assertTransactionOpen();
      const reservation = this.reservations.find((item) => item.id === where.id);
      if (!reservation) {
        throw new Error("Missing reservation");
      }

      Object.assign(reservation, data);
      return this.withRelations(reservation);
    },
    create: async ({ data }: { data: Omit<ReservationRecord, "id" | "createdAt" | "schedule" | "passenger"> }) => {
      this.assertTransactionOpen();
      this.onBeforeReservationCreate?.();
      this.onBeforeReservationCreate = undefined;

      const passenger = this.passengers.find((item) => item.id === data.passengerId);
      if (!passenger) {
        throw new Error("Missing passenger");
      }

      if (this.reservations.some((reservation) => reservation.code === data.code)) {
        this.activeTransactionAborted = true;
        throwUniqueConstraint(["code"]);
      }

      if (this.reservations.some((reservation) => reservation.shortCode === data.shortCode)) {
        this.activeTransactionAborted = true;
        throwUniqueConstraint(["shortCode"]);
      }

      if (
        this.reservations.some(
          (reservation) => reservation.scheduleId === data.scheduleId && reservation.seatNumber === data.seatNumber
        )
      ) {
        this.activeTransactionAborted = true;
        throwUniqueConstraint(["scheduleId", "seatNumber"]);
      }

      if (
        this.reservations.some((reservation) => reservation.scheduleId === data.scheduleId && reservation.seatId === data.seatId)
      ) {
        this.activeTransactionAborted = true;
        throwUniqueConstraint(["scheduleId", "seatId"]);
      }

      const reservation = {
        ...data,
        id: `reservation-${this.reservations.length + 1}`,
        createdAt: new Date("2026-05-11T12:00:00.000Z"),
        schedule: this.extraSchedules.find((item) => item.id === data.scheduleId) ?? this.scheduleRecord,
        passenger
      };
      this.reservations.push(reservation);
      return this.withRelations(reservation);
    }
  };

  passenger = {
    create: async ({ data }: { data: CreateReservationInput["passenger"] }) => {
      this.assertTransactionOpen();
      const passenger = {
        ...data,
        id: `passenger-${this.passengers.length + 1}`
      };
      this.passengers.push(passenger);
      return passenger;
    },
    findUnique: async ({ where }: { where: { id: string } }) => (
      this.passengers.find((passenger) => passenger.id === where.id) ?? null
    ),
    update: async ({ where, data }: { where: { id: string }; data: Partial<PassengerRecord> }) => {
      this.assertTransactionOpen();
      const passenger = this.passengers.find((item) => item.id === where.id);
      if (!passenger) {
        throw new Error("Missing passenger");
      }

      Object.assign(passenger, data);
      return passenger;
    }
  };

  payment = {
    create: async ({ data }: { data: Omit<PaymentRecord, "id"> }) => {
      this.assertTransactionOpen();
      const payment = {
        ...data,
        id: `payment-${this.payments.length + 1}`
      };
      this.payments.push(payment);
      return payment;
    },
    update: async ({ where, data }: { where: { reservationId: string }; data: Partial<PaymentRecord> }) => {
      this.assertTransactionOpen();
      const payment = this.payments.find((item) => item.reservationId === where.reservationId);
      if (!payment) {
        throw new Error("Missing payment");
      }

      Object.assign(payment, data);
      return payment;
    }
  };

  ticket = {
    create: async ({ data }: { data: Omit<TicketRecord, "id"> }) => {
      this.assertTransactionOpen();
      const ticket = {
        ...data,
        id: `ticket-${this.tickets.length + 1}`
      };
      this.tickets.push(ticket);
      return ticket;
    }
  };

  serviceTicket = {
    findUnique: async ({ where }: { where: { displayNumber?: string; id?: string } }) => {
      if (where.displayNumber) return this.serviceTickets.find((ticket) => ticket.displayNumber === where.displayNumber) ?? null;
      if (where.id) return this.serviceTickets.find((ticket) => ticket.id === where.id) ?? null;
      return null;
    },
    findFirst: async ({ where }: { where: { reservationId: string; passengerIndex: number } }) => (
      this.serviceTickets.find((ticket) => ticket.reservationId === where.reservationId && (ticket.passengerIndex ?? 0) === where.passengerIndex) ?? null
    ),
    findMany: async ({ where }: { where: { reservationId: string } }) => (
      this.serviceTickets.filter((ticket) => ticket.reservationId === where.reservationId)
    ),
    create: async ({ data }: { data: Record<string, unknown> }) => {
      this.assertTransactionOpen();
      const ticket = {
        ...data,
        id: `service-ticket-${this.serviceTickets.length + 1}`
      } as unknown as ServiceTicketRecord;
      this.serviceTickets.push(ticket);
      return ticket;
    },
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      this.assertTransactionOpen();
      const index = this.serviceTickets.findIndex((ticket) => ticket.id === where.id);
      if (index === -1) throw new Error("Missing service ticket");
      this.serviceTickets[index] = { ...this.serviceTickets[index], ...(data as Partial<ServiceTicketRecord>) };
      return this.serviceTickets[index];
    }
  };

  // Los tests no levantan Postgres: la búsqueda sin tildes devuelve vacío y el filtro sigue
  // funcionando por ILIKE para los nombres sin acento. El contador de boletos (#370) sí necesita
  // un número: se reconoce por la tabla que toca, con la misma semántica de `UPDATE … RETURNING`.
  async $queryRaw<T = unknown>(query: TemplateStringsArray, ..._values: unknown[]): Promise<T> {
    if (query.join("?").includes("TicketSeries")) {
      const number = this.ticketCounter;
      this.ticketCounter += 1;
      return [{ id: "tkserie_w", series: "W", number }] as unknown as T;
    }
    return [] as unknown as T;
  }

  async $transaction<T>(callback: (client: FakeBookingClient) => Promise<T>, _options?: { isolationLevel: "Serializable" }) {
    this.transactionCallCount += 1;
    this.activeTransactionAborted = false;

    const passengers = [...this.passengers];
    const reservations = [...this.reservations];
    const payments = [...this.payments];
    const tickets = [...this.tickets];
    const serviceTickets = [...this.serviceTickets];
    const ticketCounter = this.ticketCounter;

    try {
      return await callback(this);
    } catch (error) {
      this.passengers = passengers;
      this.reservations = reservations;
      this.payments = payments;
      this.tickets = tickets;
      this.serviceTickets = serviceTickets;
      this.ticketCounter = ticketCounter;
      throw error;
    } finally {
      this.activeTransactionAborted = false;
    }
  }

  seedReservation(overrides: Partial<ReservationRecord> = {}) {
    const passenger =
      this.passengers[0] ??
      ({
        firstName: "Seed",
        lastName: "Passenger",
        email: `seed-${this.passengers.length + 1}@example.com`,
        phone: "+5492944000001",
        documentType: "DNI",
        documentId: `seed-${this.passengers.length + 1}`,
        nationality: "AR",
        id: `passenger-${this.passengers.length + 1}`
      } satisfies PassengerRecord);
    if (!this.passengers.includes(passenger)) {
      this.passengers.push(passenger);
    }

    const reservation = {
      id: `reservation-${this.reservations.length + 1}`,
      code: `ARC-2611-SEED-${this.reservations.length + 1}`,
      shortCode: `SEED${String(this.reservations.length + 1).padStart(4, "0")}`,
      scheduleId: this.scheduleRecord.id,
      passengerId: passenger.id,
      seatId: "seat-04",
      seatNumber: "04",
      status: "PENDING_PAYMENT",
      totalCents: this.route.priceCents,
      currency: this.route.currency,
      createdAt: new Date("2026-05-11T12:00:00.000Z"),
      schedule: this.scheduleRecord,
      passenger,
      ...overrides
    };

    this.reservations.push(reservation);
    return reservation;
  }

  private withRelations(reservation: ReservationRecord) {
    const serviceTickets = this.serviceTickets.filter((ticket) => ticket.reservationId === reservation.id);
    return {
      ...reservation,
      payment: this.payments.find((payment) => payment.reservationId === reservation.id) ?? null,
      ticket: this.tickets.find((ticket) => ticket.reservationId === reservation.id) ?? null,
      serviceTicket: serviceTickets[0] ?? null,
      serviceTickets
    };
  }

  private withScheduleRelations(include?: ScheduleInclude, record: ScheduleRecord = this.scheduleRecord) {
    const reservations = this.filterReservations(include?.reservations?.where);
    return {
      ...record,
      reservations: record === this.scheduleRecord ? reservations : reservations.filter((item) => item.scheduleId === record.id)
    };
  }

  private filterReservations(where?: ReservationWhere) {
    return this.reservations.filter((reservation) => this.matchesStatusFilter(reservation, where?.status));
  }

  private matchesStatusFilter(reservation: ReservationRecord, status?: StatusFilter) {
    if (!status) {
      return true;
    }

    if (typeof status === "string") {
      return reservation.status === status;
    }

    if (status.not !== undefined) {
      return reservation.status !== status.not;
    }

    return true;
  }

  private assertTransactionOpen() {
    if (this.activeTransactionAborted) {
      throw new Error("current transaction is aborted, commands ignored until end of transaction block");
    }
  }
}

type StatusFilter = string | { not?: string };

type ReservationWhere = {
  scheduleId?: string;
  status?: StatusFilter;
  OR?: Array<{ seatNumber?: string; seatId?: string }>;
};

type ScheduleInclude = {
  reservations?: {
    where?: ReservationWhere;
  };
};

function throwUniqueConstraint(target: string[]): never {
  const error = new Error(`Unique constraint failed on ${target.join(", ")}`) as Error & {
    code: string;
    meta: { target: string[] };
  };
  error.code = "P2002";
  error.meta = { target };
  throw error;
}

const input: CreateReservationInput = {
  scheduleId: "schedule-1",
  passengerCount: 1,
  halfFareCount: 0,
  freeFareCount: 0,
  additionalPassengers: [],
  seatNumber: "04",
  passenger: {
    firstName: "Camila",
    lastName: "Vidal",
    email: "camila@example.com",
    phone: "+5492944000000",
    documentType: "DNI",
    documentId: "30111222",
    nationality: "AR"
  }
};

function createTestRepository(
  client: FakeBookingClient,
  code = "ARC-2611-TEST",
  deps: Partial<Parameters<typeof createBookingRepository>[1]> = {}
) {
  return createBookingRepository(client as unknown as Parameters<typeof createBookingRepository>[0], {
    createReservationCode: () => code,
    ...deps
  });
}

describe("booking repository", () => {
  it("usa la identidad actual del titular y conserva los acompañantes de la reserva", () => {
    const anterior = { firstName: "Clara", lastName: "Lago", documentType: "DNI", documentId: "" };
    const corregida = { ...anterior, firstName: "Clara Ana", documentId: "12345678" };
    const acompanante = { firstName: "Sol", lastName: "Lago", documentType: "DNI", documentId: "23456789" };
    expect(pasajerosDeReserva({ passenger: corregida, passengers: [anterior, acompanante] })).toEqual([corregida, acompanante]);
    expect(pasajerosDeReserva({ passenger: corregida, passengers: null })).toEqual([corregida]);
  });

  it.each([
    { creator: null, label: "Huésped" },
    { creator: { id: "admin-1", name: "Ana", email: "admin@example.com", role: "ADMIN" } as const, label: "Ana · Administrador" },
    { creator: { id: "user-1", name: null, email: "usuario@example.com", role: "USER" } as const, label: "usuario@example.com · Usuario" }
  ])("muestra el creador sólo en las consultas del panel ($label)", async ({ creator, label }) => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = await repository.createWebReservation(input, { creator });

    expect(client.reservations[0]).toMatchObject({
      createdByUserId: creator?.id ?? null,
      createdByRole: creator?.role ?? "GUEST"
    });
    expect(reservation).not.toHaveProperty("createdByName");
    expect(await repository.getReservationByCode(reservation.code)).not.toHaveProperty("creatorLabel");
    expect(await repository.getAdminReservationByCode(reservation.code)).toMatchObject({ creatorLabel: label });
    expect((await repository.listAdminReservations()).items[0]).toMatchObject({ creatorLabel: label });
  });

  it("avisa a la oficina sólo de las reservas que entran de un tercero, no de las que carga el panel", async () => {
    const web = new FakeBookingClient();
    await createTestRepository(web).createWebReservation(input);
    expect(web.reservations[0]).toHaveProperty("bookingNotice", { create: {} });

    const panel = new FakeBookingClient();
    await createTestRepository(panel).createWebReservation(input, {
      fromAdmin: true,
      creator: { id: "secretaria-1", name: "Vale", email: "vale@example.com", role: "SECRETARY" }
    });
    expect(panel.reservations[0]).not.toHaveProperty("bookingNotice");
  });

  it("identifica las reservas anteriores como sin registro de autor", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const { code } = client.seedReservation();

    expect(await repository.getAdminReservationByCode(code)).toMatchObject({ creatorLabel: "Sin registro" });
  });

  it("rejects expired schedules and inactive routes before creating any passenger", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    client.scheduleRecord.departureAt = new Date(0);
    await expect(repository.createWebReservation(input)).rejects.toMatchObject({ code: "SCHEDULE_CLOSED" });
    client.scheduleRecord.departureAt = new Date(Date.now() + 86400000);
    client.route.isActive = false;
    await expect(repository.createWebReservation(input)).rejects.toMatchObject({ code: "SCHEDULE_CLOSED" });
    expect(client.passengers).toHaveLength(0);
  });

  it("no deja reservar el aeropuerto por salida horaria (issue #79)", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    client.route.bookingMode = "AIRPORT";

    // Aunque llegue un `scheduleId` armado a mano, la reserva no se crea y el pasajero tampoco.
    await expect(repository.createWebReservation(input)).rejects.toMatchObject({
      code: "AIRPORT_SCHEDULE_NOT_BOOKABLE"
    });
    await expect(
      repository.createWebReservation(input, { fromAdmin: true, creator: { id: "admin-1", name: "Ana", email: "admin@example.com", role: "ADMIN" } })
    ).rejects.toMatchObject({ code: "AIRPORT_SCHEDULE_NOT_BOOKABLE" });
    expect(client.passengers).toHaveLength(0);
    expect(client.reservations).toHaveLength(0);
  });

  it("retries serialization conflicts in a new serializable transaction", async () => {
    const client = new FakeBookingClient();
    const transaction = client.$transaction.bind(client);
    const spy = vi.spyOn(client, "$transaction");
    spy.mockRejectedValueOnce(Object.assign(new Error("conflict"), { code: "P2034" }));
    spy.mockImplementation(transaction);
    const repository = createTestRepository(client);
    await expect(repository.createWebReservation(input)).resolves.toMatchObject({ status: "PENDING_PAYMENT" });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0][1]).toEqual({ isolationLevel: "Serializable" });
  });

  it("returns the receipt it replaced and retries serialization conflicts on upload", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = client.seedReservation({ status: "PENDING_PAYMENT" });
    client.payments.push({ id: "pay", reservationId: reservation.id, provider: "MANUAL", status: "PENDING", amountCents: 100, currency: "ARS", externalRef: null, receiptBlobPathname: "previous" } as never);
    const transaction = client.$transaction.bind(client);
    const spy = vi.spyOn(client, "$transaction");
    spy.mockRejectedValueOnce(Object.assign(new Error("conflict"), { code: "P2034" }));
    spy.mockImplementation(transaction);
    const result = await repository.attachManualPaymentReceipt(reservation.code, { blobUrl: "new", blobPathname: "new", fileName: "x.pdf", contentType: "application/pdf", size: 10, uploadedAt: new Date() });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(result.replacedBlobPathname).toBe("previous");
    expect(client.payments[0].receiptBlobPathname).toBe("new");
  });

  it("attaches the receipt that arrived after the payment was registered, without reopening it", async () => {
    const client = new FakeBookingClient();
    const rows: Array<Record<string, unknown>> = [];
    Object.assign(client, { auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { rows.push(data); } } });
    const repository = createTestRepository(client);
    const reservation = client.seedReservation({ status: "PENDING_PAYMENT" });
    client.payments.push({ id: "pay", reservationId: reservation.id, provider: "MANUAL", status: "APPROVED", amountCents: 100, currency: "ARS", externalRef: null });
    const result = await repository.attachManualPaymentReceipt(
      reservation.code,
      { blobUrl: "new", blobPathname: "new", fileName: "transferencia.pdf", contentType: "application/pdf", size: 10, uploadedAt: new Date() },
      { id: "user-1", name: "Ivo", email: "ivo@example.com", role: "SECRETARY" }
    );
    expect(result.replacedBlobPathname).toBeNull();
    expect(client.payments[0]).toMatchObject({ status: "APPROVED", receiptBlobPathname: "new", receiptFileName: "transferencia.pdf" });
    // La auditoría dice quién lo subió desde el panel y no inventa un cambio de estado del pago.
    expect(rows[0]).toMatchObject({ actorRole: "SECRETARY", actorId: "user-1" });
    expect(String(rows[0].summary)).toContain("adjuntado");
    expect(rows[0].changes).toEqual({ "payment.receiptFileName": { before: null, after: "transferencia.pdf" } });
  });

  it("does not replace a receipt that was already validated", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = client.seedReservation({ status: "CONFIRMED" });
    client.payments.push({ id: "pay", reservationId: reservation.id, provider: "MANUAL", status: "APPROVED", amountCents: 100, currency: "ARS", externalRef: null, receiptBlobPathname: "old" });
    await expect(repository.attachManualPaymentReceipt(reservation.code, { blobUrl: "new", blobPathname: "new", fileName: "x.pdf", contentType: "application/pdf", size: 10, uploadedAt: new Date() })).rejects.toMatchObject({ code: "PAYMENT_LOCKED" });
    expect(client.payments[0].status).toBe("APPROVED");
    expect(client.payments[0].receiptBlobPathname).toBe("old");
  });

  it("keeps cancelled reservations without new receipts", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = client.seedReservation({ status: "CANCELLED" });
    client.payments.push({ id: "pay", reservationId: reservation.id, provider: "MANUAL", status: "PENDING", amountCents: 100, currency: "ARS", externalRef: null });
    await expect(repository.attachManualPaymentReceipt(reservation.code, { blobUrl: "new", blobPathname: "new", fileName: "x.pdf", contentType: "application/pdf", size: 10, uploadedAt: new Date() })).rejects.toMatchObject({ code: "PAYMENT_LOCKED" });
    expect(client.payments[0].receiptBlobPathname).toBeUndefined();
  });

  it("lists only active public routes", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);

    await expect(repository.listPublicRoutes()).resolves.toMatchObject([
      {
        slug: "sma-bariloche-7-lagos"
      }
    ]);
  });

  it("lists only active airport routes for the public search", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);

    const routes = await repository.listPublicAirportRoutes();

    expect(routes.map((route) => route.slug)).toEqual(["sma-aeropuerto-chapelco"]);
    expect(routes[0]).toMatchObject({ bookingMode: "AIRPORT", specialType: "ARRIVAL", from: "San Martín de los Andes" });
  });

  it("does not return inactive routes by public slug", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);

    await expect(repository.getPublicRouteBySlug("sma-junin-inactiva")).resolves.toBeNull();
  });

  it("creates a pending reservation with passenger, payment, and ticket", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);

    const reservation = await repository.createWebReservation(input);

    expect(reservation).toMatchObject({
      code: "ARC-2611-TEST",
      status: "PENDING_PAYMENT",
      seatNumber: "04",
      totalCents: 1890000,
      passenger: {
        firstName: "Camila",
        email: "camila@example.com"
      },
      payment: {
        provider: "MANUAL",
        status: "PENDING",
        amountCents: 1890000
      },
      ticket: {
        code: expect.stringMatching(/^TKT-\d{4}-[A-HJ-NP-Z2-9]{8}$/)
      }
    });
    expect(client.passengers).toHaveLength(1);
    expect(client.payments).toHaveLength(1);
    // Boleto numerado del servicio público (#370): la reserva de salida regular se lleva W001.
    expect(reservation.serviceTicket).toMatchObject({
      displayNumber: "W001",
      status: "EMITIDO",
      origin: "SMA",
      destination: "Bariloche",
      fareCents: 1890000
    });
    expect(client.serviceTickets).toHaveLength(1);
    // The reservation code is the private link: it must not leak through the ticket or its QR.
    expect(reservation.ticket?.code).not.toContain("ARC-2611-TEST");
    expect(client.tickets[0]?.qrPayload).not.toContain("ARC-2611-TEST");
    expect(JSON.parse(client.tickets[0]?.qrPayload ?? "{}")).not.toHaveProperty("reservationCode");
  });

  it("emite un boleto por pasajero y guarda el DNI de cada acompañante (#472)", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = await repository.createWebReservation({
      ...input,
      passengerCount: 2,
      additionalPassengers: [{
        firstName: "Acompanante",
        lastName: "Prueba",
        documentType: "DNI",
        documentId: "30111223"
      }]
    });

    expect(reservation.serviceTickets).toHaveLength(2);
    expect(reservation.passengers).toMatchObject([
      { firstName: "Camila", documentId: "30111222" },
      { firstName: "Acompanante", lastName: "Prueba", documentId: "30111223" }
    ]);
    expect(client.serviceTickets.map((ticket) => [ticket.displayNumber, ticket.passengerIndex])).toEqual([
      ["W001", 0],
      ["W002", 1]
    ]);
  });

  it("rechaza una reserva de varios pasajeros si falta la identidad de un acompañante", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);

    await expect(repository.createWebReservation({ ...input, passengerCount: 2 })).rejects.toThrow(/cada pasajero/i);
    expect(client.reservations).toHaveLength(0);
  });

  it("charges the configured stop fare per passenger and keeps the dropoff after route changes", async () => {
    const client = new FakeBookingClient();
    client.route.stops = [{ name: "Villa La Angostura", priceCents: 700050 }];
    const repository = createTestRepository(client);

    const reservation = await repository.createWebReservation({
      ...input,
      seatNumber: undefined,
      passengerCount: 2,
      additionalPassengers: [{
        firstName: "Acompanante",
        lastName: "Prueba",
        documentType: "DNI",
        documentId: "30111223"
      }],
      dropoffStop: "Villa La Angostura"
    });
    client.route.stops = [];

    await expect(repository.getReservationByCode(reservation.code)).resolves.toMatchObject({
      dropoffStop: "Villa La Angostura",
      totalCents: 1400100,
      payment: { amountCents: 1400100 }
    });
  });

  it("rejects an unpriced or foreign stop without creating a reservation", async () => {
    const client = new FakeBookingClient();
    client.route.stops = [{ name: "Parada sin tarifa" }];
    const repository = createTestRepository(client);

    for (const dropoffStop of ["Parada sin tarifa", "Otra ruta"]) {
      await expect(repository.createWebReservation({ ...input, dropoffStop })).rejects.toMatchObject({ code: "STOP_NOT_AVAILABLE" });
    }
    expect(client.passengers).toHaveLength(0);
  });

  it("rejects a second reservation for the same schedule and seat", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);

    await repository.createWebReservation(input);

    await expect(
      repository.createWebReservation({
        ...input,
        passenger: {
          ...input.passenger,
          email: "otra@example.com",
          documentId: "30222333"
        }
      })
    ).rejects.toMatchObject({
      code: "SEAT_OCCUPIED",
      message: "Seat 04 is already occupied"
    } satisfies Partial<BookingError>);
  });

  it("returns occupied seats for a schedule", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);

    await repository.createWebReservation(input);

    await expect(repository.getSeatMap("schedule-1")).resolves.toMatchObject({
      scheduleId: "schedule-1",
      seats: [
        { number: "04", occupied: true },
        { number: "05", occupied: false }
      ]
    });
  });

  it("marks cancelled reservations as occupied while schema uniqueness prevents reuse", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    client.seedReservation({ status: "CANCELLED" });

    await expect(repository.getSeatMap("schedule-1")).resolves.toMatchObject({
      seats: [
        { number: "04", occupied: true },
        { number: "05", occupied: false }
      ]
    });
  });

  it("maps seat uniqueness races at reservation create to SEAT_OCCUPIED", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    client.onBeforeReservationCreate = () => {
      client.seedReservation({ code: "ARC-2611-RACE" });
    };

    await expect(repository.createWebReservation(input)).rejects.toMatchObject({
      code: "SEAT_OCCUPIED",
      message: "Seat 04 is already occupied"
    } satisfies Partial<BookingError>);
  });

  it("assigns the first available seat internally without exposing it in the ticket", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const withoutSeat: CreateReservationInput = { ...input };
    delete withoutSeat.seatNumber;

    const reservation = await repository.createWebReservation(withoutSeat);

    expect(reservation).toMatchObject({
      seatNumber: "04",
      status: "PENDING_PAYMENT"
    });
    // El lugar es control interno: el pasajero sube libre, así que el ticket no lo expone.
    expect(JSON.parse(client.tickets[0]?.qrPayload ?? "{}")).toMatchObject({ passengerCount: 1 });
    expect(JSON.parse(client.tickets[0]?.qrPayload ?? "{}")).not.toHaveProperty("seatNumber");
    // Y no queda atado al plano de este vehículo: pueden mandar otra nave el día de la salida.
    expect(client.reservations[0]?.seatId ?? null).toBeNull();
  });

  it("assigns the next free seat when the first one is taken", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    client.seedReservation({ seatId: "seat-04", seatNumber: "04" });
    const withoutSeat: CreateReservationInput = { ...input };
    delete withoutSeat.seatNumber;

    await expect(repository.createWebReservation(withoutSeat)).resolves.toMatchObject({
      seatNumber: "05"
    });
  });

  it("retries an automatic seat race in a new transaction instead of failing", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    client.onBeforeReservationCreate = () => {
      client.seedReservation({ code: "ARC-2611-RACE", seatId: "seat-04", seatNumber: "04" });
    };
    const withoutSeat: CreateReservationInput = { ...input };
    delete withoutSeat.seatNumber;

    await expect(repository.createWebReservation(withoutSeat)).resolves.toMatchObject({
      status: "PENDING_PAYMENT"
    });
    expect(client.transactionCallCount).toBe(2);
  });

  it("cada reserva nueva lleva un código corto propio, distinto del largo, y el panel lo expone", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);

    const reserva = await repository.createWebReservation(input);
    const guardada = client.reservations[0];

    expect(guardada.code).toBe("ARC-2611-TEST");
    expect(guardada.shortCode).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
    expect(guardada.shortCode).not.toBe(guardada.code);
    expect(reserva.shortCode).toBe(guardada.shortCode);

    const pagina = await repository.listAdminReservations();
    expect(pagina.items[0]).toMatchObject({ code: "ARC-2611-TEST", shortCode: guardada.shortCode });
  });

  it("retries reservation short code collisions with a fresh code instead of failing the booking", async () => {
    const client = new FakeBookingClient();
    const shortCodes = ["DUPEDUP2", "DUPEDUP2", "UNICO234"];
    client.seedReservation({ code: "ARC-2611-OTRA", shortCode: "DUPEDUP2", seatId: "seat-05", seatNumber: "05" });
    const repository = createBookingRepository(client as unknown as Parameters<typeof createBookingRepository>[0], {
      createReservationCode: () => "ARC-2611-OK",
      createReservationShortCode: () => shortCodes.shift() ?? "UNICO234"
    });

    await expect(repository.createWebReservation(input)).resolves.toMatchObject({ shortCode: "UNICO234" });
    expect(client.transactionCallCount).toBe(3);
    expect(client.reservations.map((reservation) => reservation.shortCode)).toEqual(["DUPEDUP2", "UNICO234"]);
  });

  it("retries reservation code collisions in separate transactions before creating payment details", async () => {
    const client = new FakeBookingClient();
    const codes = ["ARC-2611-DUPE", "ARC-2611-OK"];
    client.seedReservation({ code: "ARC-2611-DUPE", seatId: "seat-05", seatNumber: "05" });
    const paymentProvider = {
      name: "MANUAL" as const,
      createPendingPayment: vi.fn((request) => ({
        provider: "MANUAL" as const,
        status: "PENDING" as const,
        amountCents: request.amountCents,
        currency: request.currency,
        externalRef: null
      }))
    };
    const repository = createBookingRepository(client as unknown as Parameters<typeof createBookingRepository>[0], {
      createReservationCode: () => codes.shift() ?? "ARC-2611-OK",
      paymentProvider
    });

    await expect(repository.createWebReservation(input)).resolves.toMatchObject({
      code: "ARC-2611-OK",
      payment: {
        provider: "MANUAL",
        status: "PENDING"
      }
    });
    expect(paymentProvider.createPendingPayment).toHaveBeenCalledTimes(1);
    expect(paymentProvider.createPendingPayment).toHaveBeenCalledWith(
      expect.objectContaining({ reservationCode: "ARC-2611-OK" })
    );
    expect(client.transactionCallCount).toBe(2);
    expect(client.passengers.filter((passenger) => passenger.email === input.passenger.email)).toHaveLength(1);
  });

  it("fails after three reservation code collisions without creating payment details", async () => {
    const client = new FakeBookingClient();
    client.seedReservation({ code: "ARC-2611-DUPE", seatId: "seat-05", seatNumber: "05" });
    const paymentProvider = {
      name: "MANUAL" as const,
      createPendingPayment: vi.fn(() => ({
        provider: "MANUAL" as const,
        status: "PENDING" as const,
        amountCents: 1890000,
        currency: "ARS",
        externalRef: null
      }))
    };
    const repository = createBookingRepository(client as unknown as Parameters<typeof createBookingRepository>[0], {
      createReservationCode: () => "ARC-2611-DUPE",
      paymentProvider
    });

    await expect(repository.createWebReservation(input)).rejects.toMatchObject({
      code: "CODE_COLLISION",
      message: "Could not generate a unique reservation code"
    } satisfies Partial<BookingError>);
    expect(client.transactionCallCount).toBe(3);
    expect(paymentProvider.createPendingPayment).not.toHaveBeenCalled();
    expect(client.passengers).toHaveLength(1);
  });

  it("does not call the payment provider when reservation create loses a seat race", async () => {
    const client = new FakeBookingClient();
    const paymentProvider = {
      name: "MANUAL" as const,
      createPendingPayment: vi.fn(() => ({
        provider: "MANUAL" as const,
        status: "PENDING" as const,
        amountCents: 1890000,
        currency: "ARS",
        externalRef: null
      }))
    };
    const repository = createTestRepository(client, "ARC-2611-TEST", { paymentProvider });
    client.onBeforeReservationCreate = () => {
      client.seedReservation({ code: "ARC-2611-RACE" });
    };

    await expect(repository.createWebReservation(input)).rejects.toMatchObject({
      code: "SEAT_OCCUPIED"
    } satisfies Partial<BookingError>);
    expect(paymentProvider.createPendingPayment).not.toHaveBeenCalled();
  });

  it("includes manual payment receipt metadata in admin reservation rows", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = client.seedReservation({ code: "ARC-2611-PROOF" });
    client.payments.push({
      id: "payment-proof",
      reservationId: reservation.id,
      provider: "MANUAL",
      status: "PENDING",
      amountCents: reservation.totalCents,
      currency: reservation.currency,
      externalRef: null,
      receiptBlobUrl: "https://store.private.blob.vercel-storage.com/manual-payment-receipts/ARC-2611-PROOF.jpg",
      receiptBlobPathname: "manual-payment-receipts/ARC-2611-PROOF.jpg",
      receiptFileName: "comprobante.jpg",
      receiptContentType: "image/jpeg",
      receiptSize: 1280,
      receiptUploadedAt: new Date("2026-05-11T18:00:00.000Z")
    });

    const pagina = await repository.listAdminReservations();
    expect(pagina.items).toEqual([
      expect.objectContaining({
        code: "ARC-2611-PROOF",
        passengerPhone: "+5492944000001",
        receiptFileName: "comprobante.jpg",
        receiptUploadedAt: new Date("2026-05-11T18:00:00.000Z"),
        hasReceipt: true
      })
    ]);
    // El listado trae el DNI para poder marcar «Falta documento» (19-nov): si el `select` del include
    // se lo olvida, la fila se cae al renderizar el listado entero.
    expect(pagina.items[0].passengerDocumentId).toBeTruthy();
  });

  it("pagina el listado y devuelve el total sin paginar", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    for (const code of ["ARC-P1", "ARC-P2", "ARC-P3"]) client.seedReservation({ code });

    const primera = await repository.listAdminReservations({ page: 1 });
    expect(primera.total).toBe(3);
    expect(primera.page).toBe(1);
    expect(primera.pageSize).toBe(25);
    expect(primera.totalPages).toBe(1);
    expect(primera.items).toHaveLength(3);
  });

  it("recorta la pagina cuando queda fuera de rango en vez de mostrar vacio", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    client.seedReservation({ code: "ARC-ONLY" });

    const fuera = await repository.listAdminReservations({ page: 9 });
    expect(fuera.page).toBe(1);
    expect(fuera.items.map((item) => item.code)).toEqual(["ARC-ONLY"]);
  });

  it("sin reservas devuelve una pagina vacia con total cero", async () => {
    const repository = createTestRepository(new FakeBookingClient());
    expect(await repository.listAdminReservations({ page: 2 })).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 25,
      totalPages: 1
    });
  });

  it("cuenta las reservas sin traerlas al cliente", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    expect(await repository.countAdminReservations()).toBe(0);
    client.seedReservation({ code: "ARC-CNT-1" });
    client.seedReservation({ code: "ARC-CNT-2" });
    expect(await repository.countAdminReservations()).toBe(2);
  });

  it("updates passenger details for a reservation code", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    client.seedReservation({ code: "ARC-2611-EDIT" });

    await expect(
      repository.updatePassengerForReservation("ARC-2611-EDIT", {
        firstName: "Cami",
        lastName: "Vidal",
        email: "cami.vidal@example.com",
        phone: "+5492944556677",
        documentType: "PAS",
        documentId: "A1234567",
        nationality: "CL"
      })
    ).resolves.toMatchObject({
      code: "ARC-2611-EDIT",
      passenger: {
        firstName: "Cami",
        email: "cami.vidal@example.com",
        documentType: "PAS",
        documentId: "A1234567",
        nationality: "CL"
      }
    });
    await expect(repository.getReservationByCode("ARC-2611-EDIT")).resolves.toMatchObject({
      passenger: {
        firstName: "Cami",
        email: "cami.vidal@example.com"
      }
    });
  });

  it("rejects passenger updates for missing reservation codes", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);

    await expect(
      repository.updatePassengerForReservation("ARC-2611-MISSING", {
        firstName: "Cami",
        lastName: "Vidal",
        email: "cami.vidal@example.com",
        phone: "+5492944556677",
        documentType: "DNI",
        documentId: "30111222",
        nationality: ""
      })
    ).rejects.toMatchObject({
      code: "RESERVATION_NOT_FOUND"
    } satisfies Partial<BookingError>);
  });

  it("approves a manual payment and confirms the reservation", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = client.seedReservation({ code: "ARC-2611-VALIDATE", status: "PENDING_PAYMENT" });
    client.payments.push({
      id: "payment-validate",
      reservationId: reservation.id,
      provider: "MANUAL",
      status: "PENDING",
      amountCents: reservation.totalCents,
      currency: reservation.currency,
      externalRef: null,
      receiptBlobPathname: "manual-payment-receipts/ARC-2611-VALIDATE.pdf",
      receiptFileName: "comprobante.pdf",
      receiptContentType: "application/pdf",
      receiptSize: 2048,
      receiptUploadedAt: new Date("2026-05-11T18:00:00.000Z")
    });

    await expect(repository.approveManualPayment("ARC-2611-VALIDATE")).resolves.toMatchObject({
      code: "ARC-2611-VALIDATE",
      status: "CONFIRMED",
      payment: {
        status: "APPROVED"
      }
    });
  });
  it("does not resurrect a cancelled reservation when approving its receipt", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = client.seedReservation({ status: "CANCELLED" });
    client.payments.push({ id: "pay", reservationId: reservation.id, provider: "MANUAL", status: "PENDING", amountCents: 100, currency: "ARS", externalRef: null, receiptBlobPathname: "receipt" });
    await expect(repository.approveManualPayment(reservation.code)).rejects.toMatchObject({ code: "PAYMENT_LOCKED" });
    expect(client.reservations[0].status).toBe("CANCELLED");
    expect(client.payments[0].status).toBe("PENDING");
  });

  it("rejects a receipt, accepts a replacement, then approves only the new pending payment", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = client.seedReservation();
    client.payments.push({ id: "pay", reservationId: reservation.id, provider: "MANUAL", status: "PENDING", amountCents: 100, currency: "ARS", externalRef: null, receiptBlobPathname: "old" });
    await expect(repository.rejectManualPayment(reservation.code)).resolves.toMatchObject({ status: "PENDING_PAYMENT", payment: { status: "REJECTED" } });
    await expect(repository.approveManualPayment(reservation.code)).rejects.toMatchObject({ code: "PAYMENT_LOCKED" });
    const result = await repository.attachManualPaymentReceipt(reservation.code, { blobUrl: "new", blobPathname: "new", fileName: "new.pdf", contentType: "application/pdf", size: 10, uploadedAt: new Date() });
    expect(result.replacedBlobPathname).toBe("old");
    expect(result.reservation.payment?.status).toBe("PENDING");
    await expect(repository.approveManualPayment(reservation.code)).resolves.toMatchObject({ status: "CONFIRMED", payment: { status: "APPROVED" } });
    await expect(repository.rejectManualPayment(reservation.code)).rejects.toMatchObject({ code: "PAYMENT_LOCKED" });
  });

  it("audits who reviewed a receipt, who uploaded it, and nothing when the review is refused", async () => {
    const client = new FakeBookingClient();
    const rows: Array<Record<string, unknown>> = [];
    Object.assign(client, { auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { rows.push(data); } } });
    const repository = createTestRepository(client);
    const reservation = client.seedReservation();
    client.payments.push({ id: "pay", reservationId: reservation.id, provider: "MANUAL", status: "PENDING", amountCents: 100, currency: "ARS", externalRef: null, receiptBlobPathname: "old" });
    const secretary = { id: "user-2", name: "Vale", email: "vale@example.com", role: "SECRETARY" };
    const admin = { id: "user-1", name: "Ivo", email: "ivo@example.com", role: "ADMIN" };

    await repository.rejectManualPayment(reservation.code, secretary);
    await expect(repository.approveManualPayment(reservation.code, admin)).rejects.toMatchObject({ code: "PAYMENT_LOCKED" });
    await repository.attachManualPaymentReceipt(reservation.code, { blobUrl: "new", blobPathname: "new", fileName: "new.pdf", contentType: "application/pdf", size: 10, uploadedAt: new Date() });
    await repository.approveManualPayment(reservation.code, admin);

    expect(rows.map((row) => [row.action, row.actorRole, row.actorId])).toEqual([
      ["PAYMENT_REJECTED", "SECRETARY", "user-2"],
      ["UPDATE", "GUEST", null],
      ["PAYMENT_APPROVED", "ADMIN", "user-1"]
    ]);
    expect(rows[0]).toMatchObject({ entity: "RESERVATION", entityId: reservation.id, entityLabel: reservation.code, changes: { "payment.status": { before: "PENDING", after: "REJECTED" } } });
    expect(rows[2].changes).toEqual({
      status: { before: "PENDING_PAYMENT", after: "CONFIRMED" },
      "payment.status": { before: "PENDING", after: "APPROVED" }
    });
  });

  it("requires a receipt for either review decision and rejects non-manual providers", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = client.seedReservation();
    client.payments.push({ id: "pay", reservationId: reservation.id, provider: "MANUAL", status: "PENDING", amountCents: 100, currency: "ARS", externalRef: null });
    for (const review of [repository.approveManualPayment, repository.rejectManualPayment]) {
      await expect(review(reservation.code)).rejects.toMatchObject({ code: "RECEIPT_NOT_FOUND" });
    }
    client.payments[0].provider = "OTHER";
    await expect(repository.approveManualPayment(reservation.code)).rejects.toMatchObject({ code: "PAYMENT_LOCKED" });
  });

  it("keeps a free public transport booking pending until the current disability document is approved", async () => {
    const client = new FakeBookingClient();
    const provider = { name: "MANUAL" as const, createPendingPayment: vi.fn() };
    const repository = createTestRepository(client, "ARC-2611-DOCS", { paymentProvider: provider });
    const reservation = await repository.createWebReservation({ ...input, requestDisabilityFare: true });
    expect(reservation).toMatchObject({ status: "DOCUMENTATION_PENDING", totalCents: 0, ticket: null });
    expect(provider.createPendingPayment).not.toHaveBeenCalled();
    await expect(repository.approveManualPayment(reservation.code)).rejects.toMatchObject({ code: "PAYMENT_LOCKED" });
    const firstVersion = new Date("2026-11-10T10:00:00.000Z");
    const receipt = { blobUrl: "private", blobPathname: "private-doc", fileName: "documento.pdf", contentType: "application/pdf", size: 100, uploadedAt: firstVersion };
    await expect(repository.reviewDisabilityDocument(reservation.code, "APPROVED", firstVersion.toISOString())).rejects.toMatchObject({ code: "RECEIPT_NOT_FOUND" });
    await repository.attachManualPaymentReceipt(reservation.code, receipt);
    await expect(repository.reviewDisabilityDocument(reservation.code, "REJECTED", firstVersion.toISOString())).resolves.toMatchObject({
      status: "DOCUMENTATION_PENDING", ticket: null, payment: { status: "REJECTED" }
    });
    const currentVersion = new Date("2026-11-10T11:00:00.000Z");
    await repository.attachManualPaymentReceipt(reservation.code, { ...receipt, uploadedAt: currentVersion });
    await expect(repository.reviewDisabilityDocument(reservation.code, "APPROVED", firstVersion.toISOString())).rejects.toMatchObject({ code: "RECEIPT_CHANGED" });
    await expect(repository.reviewDisabilityDocument(reservation.code, "APPROVED", currentVersion.toISOString())).resolves.toMatchObject({
      status: "CONFIRMED", totalCents: 0, ticket: { code: expect.stringMatching(/^TKT-/) }
    });
    expect(client.tickets).toHaveLength(1);
  });

  it("rejects the disability exemption for group bookings, and the airport is not bookable at all", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    await expect(repository.createWebReservation({
      ...input,
      passengerCount: 2,
      requestDisabilityFare: true,
      additionalPassengers: [{
        firstName: "Acompanante",
        lastName: "Prueba",
        documentType: "DNI",
        documentId: "30111223"
      }]
    })).rejects.toMatchObject({ code: "DISABILITY_FARE_NOT_AVAILABLE" });
    client.route.bookingMode = "AIRPORT";
    // El aeropuerto ya no se reserva por salida horaria (issue #79): rebota antes de mirar la tarifa.
    await expect(repository.createWebReservation({ ...input, requestDisabilityFare: true })).rejects.toMatchObject({ code: "AIRPORT_SCHEDULE_NOT_BOOKABLE" });
    expect(client.passengers).toHaveLength(0);
  });

  it("rechecks payment state after a concurrent review wins", async () => {
    const client = new FakeBookingClient();
    const repository = createTestRepository(client);
    const reservation = client.seedReservation();
    client.payments.push({ id: "pay", reservationId: reservation.id, provider: "MANUAL", status: "PENDING", amountCents: 100, currency: "ARS", externalRef: null, receiptBlobPathname: "receipt" });
    const transaction = client.$transaction.bind(client);
    const spy = vi.spyOn(client, "$transaction");
    spy.mockImplementationOnce(async () => {
      client.payments[0].status = "APPROVED";
      client.reservations[0].status = "CONFIRMED";
      throw Object.assign(new Error("conflict"), { code: "P2034" });
    }).mockImplementation(transaction);
    await expect(repository.rejectManualPayment(reservation.code)).rejects.toMatchObject({ code: "PAYMENT_LOCKED" });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0][1]).toEqual({ isolationLevel: "Serializable" });
    expect(client.payments[0].status).toBe("APPROVED");
  });

  it("manda los filtros a la query de salidas y expone origen y destino", async () => {
    const record = {
      id: "schedule-cpc",
      routeId: "route-cpc",
      vehicleId: "vehicle-cpc",
      departureAt: new Date("2026-11-06T12:00:00Z"),
      arrivalAt: new Date("2026-11-06T13:00:00Z"),
      status: "OPEN",
      route: {
        id: "route-cpc",
        slug: "aeropuerto-chapelco-sma",
        from: "Aeropuerto Chapelco (CPC)",
        to: "San Martin de los Andes",
        via: "Ruta 40",
        durationMin: 40,
        priceCents: 2500000,
        currency: "ARS",
        category: "Traslado",
        description: "",
        featured: false,
        isActive: true,
        bookingMode: "AIRPORT",
        stops: []
      },
      vehicle: { id: "vehicle-cpc", seats: [{ id: "seat-1", vehicleId: "vehicle-cpc", number: "01", row: 1, column: 1 }] },
      reservations: []
    };
    const calls: Array<{ where?: unknown }> = [];
    const repository = createBookingRepository({
      schedule: {
        findMany: async (args?: { where?: unknown }) => {
          calls.push(args ?? {});
          return [record];
        }
      }
    } as never);

    const rows = await repository.listAdminSchedules({ from: "Aeropuerto Chapelco (CPC)", bookableOnly: true });

    expect(calls).toHaveLength(1);
    // El `gte` sale del reloj real (ahora, no la medianoche): se compara el resto de la query y que
    // el corte sea efectivamente "ahora", no un valor fijo — comparar dos llamadas distintas a
    // adminScheduleWhere() falla por milisegundos.
    const where = calls[0].where as { AND: Array<Record<string, unknown>> };
    const sinFecha = where.AND.filter((cond) => !("departureAt" in cond));
    expect(sinFecha).toEqual([
      { route: { is: { from: { equals: "Aeropuerto Chapelco (CPC)", mode: "insensitive" } } } },
      { status: { in: ["OPEN", "DOCUMENTATION"] } },
      { route: { is: { isActive: true } } },
      { vehicle: { is: { isActive: true } } }
    ]);
    const corte = (where.AND.find((cond) => "departureAt" in cond) as { departureAt: { gte: Date } }).departureAt.gte;
    expect(corte).toBeInstanceOf(Date);
    expect(Math.abs(corte.getTime() - Date.now())).toBeLessThan(60_000);
    expect(rows[0]).toMatchObject({
      from: "Aeropuerto Chapelco (CPC)",
      to: "San Martin de los Andes",
      route: "Aeropuerto Chapelco (CPC) -> San Martin de los Andes",
      availableSeats: 1
    });
  });

});

describe("ida y vuelta de una ruta regular (Nueva reserva del panel, 18-nov)", () => {
  const admin = { id: "admin-1", name: "Ana", email: "admin@example.com", role: "ADMIN" } as const;

  /**
   * Un viaje real (19-nov: «necesito que se vea como realmente va a ser»): la ida San Martín → Villa
   * Traful y la vuelta Villa Traful → San Martín, dos días después.
   */
  function conVuelta(client: FakeBookingClient, cambios: Partial<ScheduleRecord> = {}, ruta: Partial<RouteRecord> = {}) {
    client.scheduleRecord.route = { ...client.scheduleRecord.route, slug: "sma-villa-traful-verano-2026", from: "San Martin de los Andes", to: "Villa Traful", priceCents: 3000000 };
    const route = { ...client.route, id: "route-vuelta", slug: "villa-traful-sma-verano-2026", from: "Villa Traful", to: "San Martin de los Andes", priceCents: 3000000, ...ruta };
    const vuelta: ScheduleRecord = {
      ...client.scheduleRecord,
      id: "schedule-vuelta",
      routeId: route.id,
      route,
      departureAt: new Date(client.scheduleRecord.departureAt.getTime() + 2 * 86400000),
      arrivalAt: new Date(client.scheduleRecord.departureAt.getTime() + 2 * 86400000 + 3600000),
      ...cambios
    };
    client.extraSchedules.push(vuelta);
    return vuelta;
  }

  function repositorio(client: FakeBookingClient) {
    let n = 0;
    return createTestRepository(client, "", { createReservationCode: () => `ARC-2611-T${(n += 1)}` });
  }

  const viaje = {
    scheduleId: "schedule-1",
    returnScheduleId: "schedule-vuelta",
    passengerCount: 1,
    halfFareCount: 0,
    freeFareCount: 0,
    passenger: { ...input.passenger }
  };

  it("crea los dos tramos en una transacción, con un solo pasajero y la misma clave de viaje", async () => {
    const client = new FakeBookingClient();
    conVuelta(client);
    const contexto = { creator: admin, adminSubmissionKey: "regular/admin-1/primer-viaje" };
    const resultado = await repositorio(client).createRouteRoundTripReservation(viaje, contexto);

    expect(client.transactionCallCount).toBe(1);
    expect(client.passengers).toHaveLength(1);
    expect(client.reservations).toHaveLength(2);
    expect(client.reservations.map((item) => item.scheduleId)).toEqual(["schedule-1", "schedule-vuelta"]);
    const [ida, vuelta] = client.reservations as Array<ReservationRecord & { roundTripId?: string }>;
    expect(ida).toHaveProperty("idempotencyKey", contexto.adminSubmissionKey);
    expect(vuelta).not.toHaveProperty("idempotencyKey");
    expect(ida.passengerId).toBe(vuelta.passengerId);
    expect(ida.roundTripId).toBeTruthy();
    expect(vuelta.roundTripId).toBe(ida.roundTripId);
    expect(resultado.roundTripId).toBe(ida.roundTripId);
    // Cada tramo tiene su pago pendiente y su pasaje, como el ida y vuelta del aeropuerto.
    expect(client.payments).toHaveLength(2);
    expect(client.tickets).toHaveLength(2);
    // Tarifa real San Martín ⇄ Villa Traful: $ 30.000 por persona y por tramo (tarifario 18/07/2026).
    expect(client.reservations.map((item) => item.totalCents)).toEqual([3000000, 3000000]);
  });

  it("cobra los menores en los dos tramos", async () => {
    const client = new FakeBookingClient();
    conVuelta(client);
    await repositorio(client).createRouteRoundTripReservation({ ...viaje, passengerCount: 2, halfFareCount: 1 });
    // Un adulto + un menor de 4 a 8 (media tarifa) por tramo.
    expect(client.reservations.map((item) => item.totalCents)).toEqual([3000000 + 1500000, 3000000 + 1500000]);
    expect(client.reservations.map((item) => (item as ReservationRecord & { halfFareCount?: number }).halfFareCount)).toEqual([1, 1]);
  });

  it("reparte el precio ajustado del viaje en la moneda acordada", async () => {
    const client = new FakeBookingClient();
    conVuelta(client);
    await repositorio(client).createRouteRoundTripReservation({ ...viaje, overrideTotalCents: 5000001, overrideCurrency: "USD" });
    expect(client.reservations.map((item) => item.totalCents)).toEqual([2500000, 2500001]);
    expect(client.reservations.map((item) => item.currency)).toEqual(["USD", "USD"]);
    expect(client.payments.map(({ amountCents, currency }) => ({ amountCents, currency }))).toEqual([
      { amountCents: 2500000, currency: "USD" }, { amountCents: 2500001, currency: "USD" }
    ]);
  });

  it("rechaza una vuelta que no es la ruta inversa y no crea nada", async () => {
    const client = new FakeBookingClient();
    conVuelta(client, {}, { from: "Villa La Angostura", to: "Villa Traful" });
    await expect(repositorio(client).createRouteRoundTripReservation(viaje)).rejects.toMatchObject({ code: "ROUND_TRIP_ROUTE_MISMATCH" });
    expect(client.reservations).toHaveLength(0);
    expect(client.passengers).toHaveLength(0);
  });

  it("reconoce la vuelta aunque el lugar esté escrito con o sin tilde", async () => {
    const client = new FakeBookingClient();
    conVuelta(client, {}, { from: "villa traful", to: "San Martín de los Andes" });
    client.scheduleRecord.route = { ...client.scheduleRecord.route, to: "Villa Traful " };
    await repositorio(client).createRouteRoundTripReservation(viaje);
    expect(client.reservations).toHaveLength(2);
  });

  it("rechaza una vuelta que sale antes que la ida", async () => {
    const client = new FakeBookingClient();
    conVuelta(client, { departureAt: new Date(client.scheduleRecord.departureAt.getTime() - 3600000) });
    await expect(repositorio(client).createRouteRoundTripReservation(viaje)).rejects.toMatchObject({ code: "INVALID_ROUND_TRIP_ORDER" });
    expect(client.reservations).toHaveLength(0);
  });

  it("si la vuelta no se puede reservar, la ida tampoco queda", async () => {
    const client = new FakeBookingClient();
    const vuelta = conVuelta(client, { status: "CLOSED" });
    const contexto = { creator: admin, adminSubmissionKey: "regular/admin-1/reintento-con-vuelta" };
    const repo = repositorio(client);
    await expect(repo.createRouteRoundTripReservation(viaje, contexto)).rejects.toMatchObject({ code: "SCHEDULE_CLOSED" });
    expect(client.reservations).toHaveLength(0);
    expect(client.passengers).toHaveLength(0);
    expect(client.payments).toHaveLength(0);
    expect(client.serviceTickets).toHaveLength(0);
    vuelta.status = "OPEN";
    await repo.createRouteRoundTripReservation(viaje, contexto);
    expect(client.reservations[0]).toHaveProperty("idempotencyKey", contexto.adminSubmissionKey);
    expect(client.serviceTickets).toHaveLength(2);
  });

  it("la vuelta tiene que ser otra salida que la ida", async () => {
    const client = new FakeBookingClient();
    await expect(repositorio(client).createRouteRoundTripReservation({ ...viaje, returnScheduleId: "schedule-1" })).rejects.toThrow(
      "La vuelta tiene que ser otra salida que la ida."
    );
  });
});
