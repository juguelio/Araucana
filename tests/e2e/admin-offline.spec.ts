import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { localDateKey, shiftDateKey } from "../../src/lib/operations/day-board";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Esta prueba usa exclusivamente PostgreSQL local aislado.");
}
const db = new PrismaClient({ datasourceUrl: url });

test.use({ actionTimeout: 15_000, navigationTimeout: 45_000 });
test.beforeEach(async () => {
  await db.rateLimitHit.deleteMany({ where: { key: { startsWith: "acceso-" } } });
});
test.afterAll(() => db.$disconnect());

test("dos equipos confirman traslados sin red, conservan el precio y cubren el faltante al reconectar", async ({ context, page, browser, baseURL }) => {
  test.setTimeout(180_000);
  const seed = randomUUID();
  const password = "Offline-" + seed;
  const email = `${seed}@example.com`;
  const day = shiftDateKey(localDateKey(new Date()), 1);
  const displayedDay = day.split("-").reverse().join("/");
  const number = "TEST-" + seed.slice(0, 6);
  const actor = await db.user.create({ data: { name: "Oficina de prueba", email, passwordHash: await bcrypt.hash(password, 4), role: "ADMIN", isActive: true } });
  const route = await db.travelRoute.create({ data: {
    slug: seed, from: "CPC", to: "San Martín", via: "", durationMin: 40,
    priceCents: 850_000, category: "AIRPORT", description: "", stops: [], bookingMode: "AIRPORT", specialType: "ARRIVAL"
  } });
  const flight = await db.flight.create({ data: { number, direction: "ARRIVAL", origin: "Buenos Aires", scheduledAt: new Date(`${day}T12:00:00-03:00`) } });
  const [vehicle, relief] = await Promise.all([
    db.vehicle.create({ data: { name: "Combi de 10 plazas", seats: { create: Array.from({ length: 14 }, (_, index) =>
      ({ number: String(index + 1), row: index + 1, column: 1 })) } } }),
    db.vehicle.create({ data: { name: "Refuerzo de oficina", seats: { create: Array.from({ length: 14 }, (_, index) =>
      ({ number: String(index + 1), row: index + 1, column: 1 })) } } })
  ]);
  await db.airportVehicleAssignment.create({ data: { flightId: flight.id, vehicleId: vehicle.id } });
  await db.reservation.create({ data: {
    route: { connect: { id: route.id } }, code: seed, shortCode: seed.slice(0, 8), bookingMode: "AIRPORT", status: "CONFIRMED",
    passengerCount: 8, totalCents: 0, passenger: { create: { firstName: "Grupo", lastName: "Previo", email: "", phone: "", documentType: "DNI", documentId: "" } },
    airportDetails: { create: { direction: "ARRIVAL", serviceDate: new Date(`${day}T00:00:00-03:00`), flight: { connect: { id: flight.id } }, flightNumber: number } }
  } });

  const other = await browser.newContext({ baseURL });
  try {
    await Promise.all([login(context), login(other)]);
    let second = await other.newPage();
    await Promise.all([prepare(page), prepare(second)]);
    await context.setOffline(true);
    // La segunda computadora conserva la conexión, pero el documento habitual tarda en responder.
    await other.route("**/admin/aeropuerto", async stalled => {
      await new Promise(resolve => setTimeout(resolve, 5_000));
      await stalled.continue().catch(() => {});
    });
    await Promise.all([
      page.getByRole("navigation", { name: "Administración" }).getByRole("link", { name: "Aeropuerto", exact: true }).click(),
      second.goto("/admin/aeropuerto")
    ]);
    await expect(page).toHaveURL(/operacion-local#aeropuerto$/);
    await expect(second).toHaveURL(/operacion-local#aeropuerto$/);
    await other.unroute("**/admin/aeropuerto");
    await other.setOffline(true);
    await confirm(page, "Clara");
    await confirm(second, "Sol");
    await page.close();
    const reopened = await context.newPage();
    await reopened.goto("/admin/operacion-local#sincronizacion");
    await expect(reopened.getByText(/Aeropuerto · Clara Lago/)).toBeVisible();
    await expect(reopened.getByText("1 por sincronizar · 0 en revisión")).toBeVisible();

    await second.getByLabel("Día operativo", { exact: true }).fill(displayedDay);
    await second.getByLabel("Día operativo", { exact: true }).press("Tab");
    const [download] = await Promise.all([
      second.waitForEvent("download"),
      second.getByRole("button", { name: "Descargar Excel" }).click()
    ]);
    expect(download.suggestedFilename()).toBe(`aeropuerto-${day}.xlsx`);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile((await download.path())!);
    expect(workbook.worksheets[0].getColumn(2).values).toContain("Sol Lago");

    let interrupted = false;
    await reopened.route("**/api/v1/admin/offline/operations", async interception => {
      if (interrupted) return interception.continue();
      const ack = await interception.fetch();
      if (!ack.ok()) return interception.fulfill({ response: ack });
      interrupted = true;
      await interception.abort();
    });
    await context.setOffline(false);
    await expect.poll(() => numberOfPassengers()).toBe(10);
    expect(interrupted).toBe(true);
    await expect(reopened.getByText("0 por sincronizar · 0 en revisión")).toBeVisible({ timeout: 20_000 });

    // El segundo equipo vuelve al panel habitual con la pantalla de trabajo local ya cerrada.
    await second.close();
    await other.setOffline(false);
    second = await other.newPage();
    await second.goto("/admin/reservas");
    await expect.poll(() => numberOfPassengers()).toBe(12);
    await second.goto("/admin/operacion-local#aeropuerto");
    await expect(second.getByText(`${number} · ${day} · 2 por ubicar`)).toBeVisible();

    const saved = await db.reservation.findMany({ where: { offlineConfirmedAt: { not: null }, airportDetails: { flightId: flight.id } }, include: { airportDetails: true } });
    expect(saved).toHaveLength(2);
    expect(saved.every(row => row.status === "CONFIRMED" && row.totalCents === 985_040 && row.airportDetails?.offlinePickupPending)).toBe(true);
    const [transfer] = saved;
    const checked = await second.request.post("/api/v1/admin/offline/operations", { data: {
      id: randomUUID(), version: 1, actorId: actor.id, occurredAt: new Date().toISOString(),
      command: { kind: "airport-pickup", reservationId: transfer.id,
        version: transfer.airportDetails!.updatedAt.toISOString(), address: "Retiro validado", point: [-40.15, -71.35] }
    } });
    expect(checked.status()).toBe(200);
    expect(await db.reservation.findUnique({ where: { id: transfer.id }, include: { airportDetails: true } }))
      .toMatchObject({ totalCents: 985_040, airportDetails: { offlinePickupPending: false, pickupAddress: "Retiro validado" } });

    const notice = second.getByText(`${number} · ${day} · 2 por ubicar`);
    await notice.click();
    await notice.locator("..").getByLabel("Nave", { exact: true }).selectOption(relief.id);
    await notice.locator("..").getByRole("button", { name: "Sumar nave desde el aviso" }).click();
    await expect.poll(() => db.airportVehicleAssignment.count({ where: { flightId: flight.id } })).toBe(2);
    await expect(second.getByText(`${number} · ${day} · 2 por ubicar`)).toHaveCount(0);
    const extra = await db.airportVehicleAssignment.findUniqueOrThrow({ where: { flightId_vehicleId: { flightId: flight.id, vehicleId: relief.id } } });
    const detail = await db.airportReservationDetails.findUniqueOrThrow({ where: { reservationId: transfer.id } });
    const placed = await second.request.post("/api/v1/admin/offline/operations", { data: {
      id: randomUUID(), version: 1, actorId: actor.id, occurredAt: new Date().toISOString(),
      command: { kind: "airport-order-passenger", reservationId: transfer.id,
        version: detail.updatedAt.toISOString(), assignmentId: extra.id, position: 0 }
    } });
    expect(placed.status()).toBe(200);
    expect(await db.airportReservationDetails.findUnique({ where: { reservationId: transfer.id } }))
      .toMatchObject({ assignmentId: extra.id, routePosition: 0 });
  } finally {
    await other.close();
    const reservations = await db.reservation.findMany({ where: { airportDetails: { flightId: flight.id } }, select: { id: true, passengerId: true } });
    await db.reservation.deleteMany({ where: { id: { in: reservations.map(row => row.id) } } });
    await db.passenger.deleteMany({ where: { id: { in: reservations.map(row => row.passengerId) } } });
    await db.adminOfflineOperation.deleteMany({ where: { actorId: actor.id } });
    await db.flight.delete({ where: { id: flight.id } });
    await db.travelRoute.delete({ where: { id: route.id } });
    await db.vehicle.deleteMany({ where: { id: { in: [vehicle.id, relief.id] } } });
    await db.user.delete({ where: { id: actor.id } });
  }

  async function login(target: BrowserContext) {
    const response = await target.request.post("/api/v1/auth/login", { data: { email, password } });
    expect(response.status()).toBe(200);
    if (process.env.PLAYWRIGHT_USE_BUILD === "1") {
      const { token } = await response.json();
      await target.addCookies([{ domain: new URL(response.url()).hostname, path: "/", name: "araucana_session", value: token, httpOnly: true }]);
    }
  }

  async function prepare(target: Page) {
    await target.goto("/admin");
    const automaticPreparation = await target.evaluate(async () => {
      if (!navigator.serviceWorker) return false;
      const registration = await navigator.serviceWorker.ready;
      return registration.scope.endsWith("/admin");
    });
    expect(automaticPreparation).toBe(true);
    await expect(target.locator(".admin-nav-row")).toHaveAttribute("data-local-ready", "true", { timeout: 60_000 });
    await expect(target).toHaveURL(/\/admin$/);
  }

  async function confirm(target: Page, firstName: string) {
    const form = target.getByRole("heading", { name: "Confirmar traslado de Aeropuerto" }).locator("..");
    await form.getByLabel("Pasajeros", { exact: true }).fill("2");
    await form.getByLabel("Nombre", { exact: true }).fill(firstName);
    await form.getByLabel("Apellido", { exact: true }).fill("Lago");
    await form.getByLabel("Fecha de vuelo", { exact: true }).fill(displayedDay);
    await form.getByLabel("Fecha de vuelo", { exact: true }).press("Tab");
    await form.getByLabel("Vuelo", { exact: true }).selectOption(flight.id);
    await form.getByLabel("Dirección de retiro o destino").fill("Domicilio nuevo 1785");
    await form.getByLabel("Precio final acordado").fill("9850,40");
    await form.getByRole("button", { name: "Confirmar y guardar traslado" }).click();
    await expect(target.getByText("1 por sincronizar · 0 en revisión")).toBeVisible();
  }

  async function numberOfPassengers() {
    return (await db.reservation.aggregate({ where: { airportDetails: { flightId: flight.id } }, _sum: { passengerCount: true } }))._sum.passengerCount;
  }
});

test("Servicio Público emite el boleto al sincronizar y Caja conserva la fecha y el comprobante", async ({ context, page }) => {
  test.setTimeout(90_000);
  const tag = randomUUID();
  const password = "Offline-" + tag;
  const email = `${tag}@example.com`;
  const today = localDateKey(new Date());
  const yesterday = shiftDateKey(today, -1);
  const tomorrow = shiftDateKey(today, 1);
  const account = await db.user.create({ data: { email, passwordHash: await bcrypt.hash(password, 4), role: "ADMIN", isActive: true } });
  const route = await db.travelRoute.create({ data: { slug: tag, from: "Oficina de prueba", to: "Destino de prueba",
    via: "", durationMin: 60, priceCents: 100_000, category: "REGIONAL", description: "", stops: [] } });
  const vehicle = await db.vehicle.create({ data: { name: "Unidad de salida sin asientos cargados" } });
  const driver = await db.user.create({ data: { email: `driver-${email}`, name: "Chofer de prueba", role: "DRIVER", isActive: true } });
  const schedule = await db.schedule.create({ data: { vehicleId: vehicle.id, routeId: route.id,
    departureAt: new Date(`${tomorrow}T12:00:00-03:00`), arrivalAt: new Date(`${tomorrow}T13:00:00-03:00`) } });

  try {
    const auth = await context.request.post("/api/v1/auth/login", { data: { email, password } });
    expect(auth.status()).toBe(200);
    await page.goto("/admin/operacion-local#reservas");
    await expect(page.getByText(/Equipo preparado/)).toBeVisible();
    await context.setOffline(true);
    await page.getByLabel("Día de viaje", { exact: true }).fill(tomorrow.split("-").reverse().join("/"));
    await page.getByLabel("Día de viaje", { exact: true }).press("Tab");
    await page.getByLabel("Salida", { exact: true }).selectOption(schedule.id);
    await page.getByLabel("Nombre", { exact: true }).fill("María");
    await page.getByLabel("Apellido", { exact: true }).fill("Prueba");
    await page.getByRole("button", { name: "Confirmar y guardar en este equipo" }).click();
    await expect(page.getByText("1 por sincronizar · 0 en revisión")).toBeVisible();
    expect(await db.serviceTicket.count({ where: { reservation: { scheduleId: schedule.id } } })).toBe(0);

    await page.getByRole("link", { name: "Caja", exact: true }).click();
    await page.getByLabel("Reserva", { exact: true }).selectOption({ label: await page.getByLabel("Reserva", { exact: true }).locator("option").nth(1).textContent() ?? "" });
    await page.getByRole("radiogroup", { name: "Moneda recibida", exact: true }).getByRole("radio", { name: /USD/ }).check();
    await page.getByLabel("Importe recibido (USD)", { exact: true }).fill("10");
    await page.getByRole("button", { name: "Guardar movimiento" }).click();
    await expect(page.getByText("2 por sincronizar · 0 en revisión")).toBeVisible();
    await page.getByLabel("Tipo", { exact: true }).selectOption("expense");
    await page.getByLabel("Fecha del movimiento", { exact: true }).fill(yesterday.split("-").reverse().join("/"));
    await page.getByLabel("Fecha del movimiento", { exact: true }).press("Tab");
    await page.getByLabel("Proveedor", { exact: true }).fill(tag);
    await page.getByLabel("Importe", { exact: true }).fill("14,50");
    await page.getByLabel("Comprobante", { exact: true }).setInputFiles({
      name: "peaje.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% prueba de comprobante local\n%%EOF\n")
    });
    await page.getByRole("button", { name: "Guardar movimiento" }).click();
    await expect(page.getByText("3 por sincronizar · 0 en revisión")).toBeVisible();

    await page.getByRole("link", { name: "Salidas del día", exact: true }).click();
    await page.getByLabel("Día de las salidas", { exact: true }).fill(tomorrow.split("-").reverse().join("/"));
    await page.getByLabel("Día de las salidas", { exact: true }).press("Tab");
    await page.getByText(/Sale · Oficina de prueba → Destino de prueba/).click();
    await page.getByText(/Unidad de salida sin asientos cargados · Sin chofer/).click();
    const crew = page.getByRole("form", { name: "Cambiar nave o chofer de Oficina de prueba → Destino de prueba", exact: true });
    await crew.getByLabel("Chofer", { exact: true }).selectOption(driver.id);
    await crew.getByRole("button", { name: "Guardar asignación" }).click();
    await expect(page.getByText("4 por sincronizar · 0 en revisión")).toBeVisible();

    await page.getByRole("link", { name: "Viajes especiales", exact: true }).click();
    await page.getByLabel("Cliente", { exact: true }).fill(`Especial ${tag}`);
    await page.getByLabel("Sale el", { exact: true }).fill(tomorrow.split("-").reverse().join("/"));
    await page.getByLabel("Sale el", { exact: true }).press("Tab");
    await page.getByLabel("Pasajeros", { exact: true }).fill("8");
    await page.getByLabel("Precio final", { exact: true }).fill("57500");
    await page.getByLabel("Origen", { exact: true }).fill("San Martín");
    await page.getByLabel("Destino", { exact: true }).fill("Junín");
    await page.getByLabel("Salida", { exact: true }).fill(`${tomorrow.split("-").reverse().join("/")} 09:30`);
    await page.getByLabel("Salida", { exact: true }).press("Tab");
    await page.getByRole("button", { name: "Confirmar viaje", exact: true }).click();
    await expect(page.getByText("5 por sincronizar · 0 en revisión")).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText("0 por sincronizar · 0 en revisión")).toBeVisible({ timeout: 30_000 });

    const [booking] = await db.reservation.findMany({ where: { scheduleId: schedule.id }, include: { payment: true, serviceTickets: true } });
    expect(booking.status).toBe("CONFIRMED");
    expect(booking.serviceTickets.map(ticket => ticket.displayNumber)).toEqual([expect.stringMatching(/^W\d+$/)]);
    expect(booking.payment).toMatchObject({ status: "APPROVED", currency: "USD", amountCents: 1000, appliedCents: 100000 });
    expect(booking.currency).toBe("ARS");
    const expense = await db.accountingEntry.findFirstOrThrow({ where: { vendor: tag } });
    expect(expense.occurredAt.toISOString().slice(0, 10)).toBe(yesterday);
    expect(expense.amountCents).toBe(1450);
    expect(await db.accountingAttachment.count({ where: { target: "ENTRY", targetId: expense.id } })).toBe(1);
    expect((await db.schedule.findUniqueOrThrow({ where: { id: schedule.id } })).driverId).toBe(driver.id);
    expect(await db.specialTrip.findFirst({ where: { client: `Especial ${tag}` } }))
      .toMatchObject({ status: "CONFIRMED", totalCents: 5_750_000, passengers: 8 });
  } finally {
    await db.specialTrip.deleteMany({ where: { client: `Especial ${tag}` } });
    const expenses = await db.accountingEntry.findMany({ where: { vendor: tag } });
    for (const expense of expenses) {
      const files = await db.accountingAttachment.findMany({ where: { target: "ENTRY", targetId: expense.id } });
      await Promise.all(files.filter(file => file.storageKey.startsWith("local/contabilidad/offline/"))
        .map(file => unlink(`public/${file.storageKey}`).catch(() => {})));
      await db.accountingAttachment.deleteMany({ where: { target: "ENTRY", targetId: expense.id } });
      await db.accountingEntry.delete({ where: { id: expense.id } });
    }
    const reservations = await db.reservation.findMany({ where: { scheduleId: schedule.id } });
    await db.serviceTicket.deleteMany({ where: { reservationId: { in: reservations.map(row => row.id) } } });
    await db.reservation.deleteMany({ where: { scheduleId: schedule.id } });
    await db.passenger.deleteMany({ where: { id: { in: reservations.map(row => row.passengerId) } } });
    await db.adminOfflineOperation.deleteMany({ where: { actorId: account.id } });
    await db.travelRoute.delete({ where: { id: route.id } });
    await db.vehicle.delete({ where: { id: vehicle.id } });
    await db.user.deleteMany({ where: { id: { in: [account.id, driver.id] } } });
  }
});
