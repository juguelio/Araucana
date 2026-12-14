import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";
import { createReservationShortCode } from "../../src/lib/booking/codes";
import { suggestMunicipalLodgings } from "../../src/lib/airport/lodging-catalogue";

/**
 * Listado de reservas: la fila entera abre el detalle (#483).
 * Los controles de la fila (acción, estado/pago y menú) siguen siendo interactivos.
 */
if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");

const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID();
const email = `fila-click-${suffix}@example.com`;
const password = `Test-${suffix}`;
const code = `ARC-2611-${randomUUID().replaceAll("-", "").toUpperCase()}`;
const shortCode = createReservationShortCode();

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Admin fila", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
  const route = await db.travelRoute.create({
    data: { slug: `fila-click-${suffix}`, from: "Aeropuerto Chapelco (CPC)", to: "San Martín", via: "Directo", durationMin: 30, priceCents: 1500000, category: "Argentina", description: "Prueba aislada", stops: [] }
  });
  const vehicle = await db.vehicle.create({ data: { name: `Fila ${suffix}`, seats: { create: Array.from({ length: 4 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
  const day = new Date(Date.now() + 86400000 * 12).toISOString().slice(0, 10);
  const schedule = await db.schedule.create({
    data: { routeId: route.id, vehicleId: vehicle.id, departureAt: new Date(`${day}T10:09:00-03:00`), arrivalAt: new Date(`${day}T10:39:00-03:00`), status: "OPEN" }
  });
  await db.reservation.create({
    data: {
      code,
      shortCode,
      route: { connect: { id: route.id } },
      schedule: { connect: { id: schedule.id } },
      passengerCount: 1,
      status: "PENDING_PAYMENT",
      totalCents: 1500000,
      currency: "ARS",
      passenger: { create: { firstName: "Fila", lastName: "Click", email: "fila@example.com", phone: "+549****0000", documentType: "DNI", documentId: "30111222" } },
      payment: { create: { provider: "MANUAL", status: "PENDING", amountCents: 1500000, currency: "ARS" } }
    }
  });
});

test.afterAll(async () => {
  await db.reservation.deleteMany({ where: { code } });
  await db.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await db.rateLimitHit.deleteMany();
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
});

for (const ancho of [1280, 390]) {
  test(`los tres puntos abren las opciones de la reserva a ${ancho}px`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 800 });
    const listado = `/admin/reservas?code=${code}`;
    await page.goto(listado);
    const row = page.locator(".reservas-fila").filter({ hasText: "Fila Click" });
    const opciones = row.getByLabel(/^Más opciones de/);
    await opciones.click();
    const menu = row.locator(".menu-fila-lista");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("link", { name: "Editar reserva" })).toHaveAttribute("href", `/admin/reservas/${code}/editar`);
    await expect(menu.getByText(/^(Ver reserva|Subir comprobante)$/)).toHaveCount(0);
    await menu.getByRole("button", { name: "Cancelar reserva" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(listado);
  });
}

test("click en la fila abre la reserva y los controles no navegan", async ({ page }) => {
  await page.goto(`/admin/reservas?code=${code}`);
  const row = page.locator(".reservas-fila").filter({ hasText: "Fila Click" });
  await expect(row).toHaveCount(1);
  const hit = row.locator(".reservas-fila-hit");
  await expect(hit).toHaveAttribute("href", `/admin/reservas/${code}`);
  await row.scrollIntoViewIfNeeded();
  const box = (await row.boundingBox())!;
  await page.screenshot({ path: "/tmp/araucana-483-e2e-list.png", fullPage: true });
  await page.mouse.click(box.x + 18, box.y + box.height / 2);
  await expect(page).toHaveURL(new RegExp(`/admin/reservas/${code}$`));
  await page.screenshot({ path: "/tmp/araucana-483-e2e-detail.png", fullPage: true });

  await page.goto(`/admin/reservas?code=${code}`);
  const rowAgain = page.locator(".reservas-fila").filter({ hasText: "Fila Click" });
  await rowAgain.getByRole("button", { name: /Ver estado y pago/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/admin/reservas\\?code=${code}`));
});

test("el listado muestra la fecha de carga y permite cambiar el orden desde las columnas", async ({ page }) => {
  const original = await db.reservation.findUniqueOrThrow({ where: { code }, include: { schedule: true } });
  const schedule = original.schedule!;
  const marker = `orden-${suffix}`;
  const schedules: string[] = [];
  const reservations: string[] = [];

  async function addSchedule(offset: number) {
    const offsetMs = offset * 86_400_000;
    const created = await db.schedule.create({
      data: {
        routeId: schedule.routeId, vehicleId: schedule.vehicleId, status: "OPEN",
        departureAt: new Date(schedule.departureAt.getTime() + offsetMs),
        arrivalAt: new Date(schedule.arrivalAt.getTime() + offsetMs)
      }
    });
    schedules.push(created.id);
    return created.id;
  }

  try {
    const earlier = await addSchedule(-1);
    const later = await addSchedule(1);
    for (const { firstName, scheduleId, createdAt } of [
      { firstName: "Bea", scheduleId: schedule.id, createdAt: "2026-11-10T02:05:00.000Z" },
      { firstName: "Ana", scheduleId: later, createdAt: "2026-11-09T14:00:00.000Z" },
      { firstName: "Zoe", scheduleId: earlier, createdAt: "2026-11-08T17:01:00.000Z" }
    ]) {
      const reservation = await db.reservation.create({
        data: {
          code: `ARC-ORDEN-${randomUUID()}`, shortCode: createReservationShortCode(),
          route: { connect: { id: schedule.routeId } }, schedule: { connect: { id: scheduleId } },
          status: "CONFIRMED", bookingMode: "SEATED", passengerCount: 1, totalCents: 1500000,
          currency: "ARS", createdAt: new Date(createdAt),
          passenger: { create: { firstName, lastName: marker, email: email, phone: "", documentType: "DNI", documentId: "" } }
        }
      });
      reservations.push(reservation.id);
    }

    const labels = (names: string[]) => names.map((name) => `${name} ${marker}`);
    const rows = page.locator(".reservas-fila-nombre").filter({ hasText: marker });
    await page.goto("/admin/reservas");
    const search = page.getByRole("searchbox", { name: "Buscar reserva" });
    await expect(search).toBeVisible();
    await expect(page.getByText("Más filtros", { exact: true })).toHaveCount(0);
    await expect(rows).toHaveText(labels(["Bea", "Ana", "Zoe"]));
    const first = page.locator(".reservas-fila").filter({ hasText: `Bea ${marker}` });
    await expect(first.locator(".reservas-fila-alta time")).toHaveText(/09\/11\/2026.*23:05/);
    await expect(first.locator(".reservas-fila-alta time")).toHaveAttribute("datetime", "2026-11-10T02:05:00.000Z");

    const travelDay = schedule.departureAt.toISOString().slice(0, 10);
    const travelDate = first.locator(".reservas-fila-fecha time");
    await expect(travelDate).toHaveAttribute("datetime", travelDay);
    await expect(travelDate).toHaveText(travelDay.split("-").reverse().join("/"));
    await search.fill(marker);
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(page).toHaveURL((url) => url.searchParams.get("q") === marker);
    await expect(page.locator(".reservas-fila-nombre")).toHaveText(labels(["Bea", "Ana", "Zoe"]));
    await page.goto(`/admin/reservas?q=${marker}&page=2&pageSize=50`);
    await expect(rows).toHaveText(labels(["Bea", "Ana", "Zoe"]));
    const order = page.getByRole("navigation", { name: "Orden de las reservas" });
    const loaded = order.getByRole("link", { name: /Fecha de carga/ });
    await expect(loaded).toHaveAttribute("aria-current", "true");
    await loaded.click();
    await expect(page).toHaveURL((url) => url.searchParams.get("q") === marker &&
      url.searchParams.get("pageSize") === "50" && url.searchParams.get("orden") === "alta" &&
      url.searchParams.get("dir") === "asc" && !url.searchParams.has("page"));
    await expect(rows).toHaveText(labels(["Zoe", "Ana", "Bea"]));

    await order.getByRole("link", { name: /Pasajero/ }).click();
    await expect(rows).toHaveText(labels(["Ana", "Bea", "Zoe"]));
    await page.setViewportSize({ width: 390, height: 844 });
    await order.getByRole("link", { name: /Fecha de viaje/ }).click();
    await expect(rows).toHaveText(labels(["Zoe", "Bea", "Ana"]));
    await expect(order.getByRole("link", { name: /Fecha de viaje/ })).toHaveAttribute("aria-current", "true");
    await expect(travelDate).toBeVisible();
    await expect(first.locator(".reservas-fila-alta-label")).toBeVisible();
    expect(await page.locator(".admin-main").evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    await db.reservation.deleteMany({ where: { id: { in: reservations } } });
    await db.schedule.deleteMany({ where: { id: { in: schedules } } });
    await db.passenger.deleteMany({ where: { lastName: marker } });
  }
});

test("editar reserva desde los tres puntos abre la ficha de edición", async ({ page }) => {
  await page.goto(`/admin/reservas?code=${code}`);
  const row = page.locator(".reservas-fila");
  await row.getByLabel(/^Más opciones de/).click();
  await row.getByRole("link", { name: "Editar reserva" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/reservas/${code}/editar$`));
});

test("cambiar el día de un vuelo e invertir un traslado pagado desde la fila", async ({ page }) => {
  const airportCode = `ARC-TEST-${randomUUID().toUpperCase()}`;
  const common = { bookingMode: "AIRPORT" as const, via: "Directo", durationMin: 30, category: "Argentina", description: "Prueba aislada", stops: [] };
  const departureRoute = await db.travelRoute.findFirst({
    where: { bookingMode: "AIRPORT", specialType: "DEPARTURE", isActive: true }, orderBy: { createdAt: "asc" }
  }) ?? await db.travelRoute.create({ data: {
    ...common, slug: `fila-out-${suffix}`, from: "San Martín", to: "Aeropuerto Chapelco (CPC)", specialType: "DEPARTURE", priceCents: 1400000
  } });
  const arrivalRoute = await db.travelRoute.create({ data: {
    ...common, slug: `fila-in-${suffix}`, from: "Aeropuerto Chapelco (CPC)", to: "San Martín", specialType: "ARRIVAL", priceCents: departureRoute.priceCents + 100000
  } });
  const days = [24, 25].map(offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10));
  const stamp = suffix.slice(0, 4).toUpperCase();
  const flight = (direction: string, day: string, time: string, number: string) => db.flight.create({ data: {
    direction, scheduledAt: new Date(`${day}T${time}:00-03:00`), number: `JA${number}${stamp}`, origin: "AEP", airline: "JA"
  } });
  const [original, later, departure, grouped] = await Promise.all([
    flight("ARRIVAL", days[0], "10:20", "1"), flight("ARRIVAL", days[1], "11:45", "2"), flight("DEPARTURE", days[1], "13:12", "3"),
    flight("ARRIVAL", days[0], "10:35", "4")
  ]);
  // La única plaza de la recorrida ya la ocupa este pasajero. Debe poder elegir el otro arribo del grupo.
  const vehicle = await db.vehicle.create({ data: { name: `Recorrida ${suffix}`,
    seats: { create: Array.from({ length: 5 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
  await db.flight.updateMany({ where: { id: { in: [original.id, grouped.id] } }, data: { pickupGroupId: suffix } });
  await db.airportVehicleAssignment.create({ data: { vehicleId: vehicle.id, flightId: original.id } });
  await db.reservation.create({ data: {
    code: airportCode, shortCode: createReservationShortCode(), bookingMode: "AIRPORT", route: { connect: { id: arrivalRoute.id } },
    status: "CONFIRMED", passengerCount: 1, totalCents: arrivalRoute.priceCents, currency: "ARS",
    passenger: { create: { firstName: "Vuelo", lastName: "Listado", email: "vuelo@example.com", phone: "+5492990000000", documentType: "DNI", documentId: "30222333" } },
    airportDetails: { create: { flightId: original.id, flightNumber: original.number, direction: "ARRIVAL", serviceDate: original.scheduledAt, pickupName: "Hotel de prueba" } },
    payment: { create: { provider: "MANUAL", status: "APPROVED", amountCents: arrivalRoute.priceCents, currency: "ARS" } }
  } });
  try {
    const row = page.locator(".reservas-fila");
    const modal = page.getByRole("dialog", { name: "Cambiar vuelo" });
    await page.goto(`/admin/reservas?code=${airportCode}`);
    await expect(row.locator(".reservas-vuelo-numero")).toHaveText(original.number);
    await row.getByRole("button", { name: /^10:20 · Cambiar vuelo/ }).click();
    await expect(modal.locator(".trip-search-flight", { hasText: original.number })).toHaveAttribute("aria-pressed", "true");
    await expect(modal.locator(".trip-search-flight", { hasText: grouped.number })).toContainText("1 lugar");
    const hotel = suggestMunicipalLodgings("Rincón de los Andes").find(item => item.lodgingId === "108")!;
    const guardar = modal.getByRole("button", { name: "Guardar cambio" });
    await modal.getByRole("button", { name: /Hacia Hotel de prueba Cambiar alojamiento/ }).click();
    const buscador = modal.getByRole("combobox", { name: "Hotel, cabaña o dirección" });
    await expect(buscador).toBeFocused();
    await buscador.fill("Rincón de los Andes");
    await modal.getByRole("option", { name: /^Rincón de los Andes Juez Del Valle 611/ }).click();
    await expect(guardar).toBeDisabled();
    await modal.getByLabel("Confirmo que el mapa marca el lugar correcto").check();
    await guardar.click();
    await expect(modal).toHaveCount(0);
    expect(await db.airportReservationDetails.findFirstOrThrow({ where: { reservation: { code: airportCode } } }))
      .toMatchObject({ flightId: original.id, direction: "ARRIVAL", pickupName: "Rincón de los Andes", pickupAddress: hotel.label,
        pickupLatitude: hotel.point![0], pickupLongitude: hotel.point![1] });
    await row.getByRole("button", { name: /^10:20 · Cambiar vuelo/ }).click();
    await expect(modal.getByRole("button", { name: /Hacia Rincón de los Andes Cambiar alojamiento/ })).toBeVisible();
    await modal.locator(".trip-search-day").nth(1).click();
    await expect(modal.locator(".trip-search-flight", { hasText: departure.number })).toHaveCount(0);
    await modal.locator(".trip-search-flight", { hasText: later.number }).click();
    await modal.getByRole("button", { name: "Guardar cambio" }).click();
    await expect(modal).toHaveCount(0);
    await expect(row.getByRole("button", { name: /^11:45 · Cambiar vuelo/ })).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname === "/admin/reservas" && url.searchParams.get("code") === airportCode && url.searchParams.has("notice"));

    await page.setViewportSize({ width: 390, height: 844 });
    const open = row.getByRole("button", { name: new RegExp(`^Cambiar vuelo ${later.number} · Llegada a CPC`) });
    await open.click();
    await modal.getByRole("button", { name: /Invertir/ }).click();
    await expect(modal.getByRole("button", { name: /Hacia Aeropuerto Chapelco/ })).toBeVisible();
    await expect(modal.locator(".trip-search-flight", { hasText: later.number })).toHaveCount(0);
    await modal.locator(".trip-search-flight", { hasText: departure.number }).click();
    await modal.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(open).toBeVisible();
    await open.click();
    await modal.getByRole("button", { name: /Invertir/ }).click();
    await modal.getByRole("button", { name: /Desde Rincón de los Andes Cambiar alojamiento/ }).click();
    const domicilio = modal.getByRole("textbox", { name: /Dirección o referencia/ });
    await domicilio.fill("Cabaña de prueba, Los Pinos 123");
    await expect(guardar).toBeDisabled();
    await expect(modal.getByText("Elegí un vuelo para el nuevo día o sentido.")).toBeVisible();
    await modal.getByRole("button", { name: /Hacia Aeropuerto Chapelco/ }).click();
    await modal.locator(".trip-search-flight", { hasText: departure.number }).click();
    await expect(modal).toBeInViewport({ ratio: 1 });
    await modal.getByRole("button", { name: "Guardar cambio" }).click();
    await expect(modal.getByRole("alert")).toContainText("El pago aprobado pasa de");
    const before = await db.airportReservationDetails.findFirstOrThrow({ where: { reservation: { code: airportCode } } });
    expect(before).toMatchObject({ flightId: later.id, pickupName: "Rincón de los Andes", pickupAddress: hotel.label });
    await modal.getByLabel("Confirmo el nuevo importe del pago").check();
    await modal.getByRole("button", { name: "Guardar cambio" }).click();
    await expect(modal).toHaveCount(0);
    await expect(row.getByRole("button", { name: new RegExp(`^Cambiar vuelo ${departure.number} · Salida de CPC`) })).toBeVisible();
    const saved = await db.reservation.findUniqueOrThrow({ where: { code: airportCode }, include: { airportDetails: true, payment: true } });
    expect(saved).toMatchObject({ routeId: departureRoute.id, totalCents: departureRoute.priceCents, payment: { amountCents: departureRoute.priceCents },
      airportDetails: { flightId: departure.id, direction: "DEPARTURE", pickupName: null,
        pickupAddress: "Cabaña de prueba, Los Pinos 123", pickupLatitude: null, pickupLongitude: null } });
  } finally {
    await db.reservation.deleteMany({ where: { code: airportCode } });
    await db.flight.deleteMany({ where: { id: { in: [original.id, later.id, departure.id, grouped.id] } } });
    await db.vehicle.delete({ where: { id: vehicle.id } });
    await db.travelRoute.deleteMany({ where: { slug: { in: [`fila-in-${suffix}`, `fila-out-${suffix}`] } } });
  }
});

test("la campana recibe avisos y lecturas por push sin recargar", async ({ page }) => {
  const carga = page.waitForResponse(r => r.url().endsWith("/api/admin/booking-notices") && r.request().method() === "GET");
  await page.goto(`/admin/reservas?code=${code}`);
  const { userId, pendingCount } = await (await carga).json();
  const campana = page.getByRole("button", { name: /^Notificaciones/ });
  const aviso = await db.bookingNotice.create({ data: { name: "Consulta Push", email, message: "Prueba de avisos" } });
  try {
    await expect(campana).toContainText(String(pendingCount + 1), { timeout: 5000 });
    await expect(page.getByLabel("Aviso del panel")).toContainText("Consulta Push");
    await db.bookingNoticeRead.create({ data: { userId, noticeId: aviso.id } });
    await expect(campana).toHaveText(`Notificaciones${pendingCount || ""}`, { timeout: 5000 });
    await expect(page.getByLabel("Aviso del panel")).toHaveCount(0);
  } finally {
    await db.bookingNotice.delete({ where: { id: aviso.id } });
  }
});

test("dos operadores ven quién edita y el segundo no pisa el cambio del primero", async ({ page, browser }) => {
  const email2 = `segunda-${suffix}@example.com`;
  const segunda = await db.user.create({ data: { name: "Operadora Dos", email: email2, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
  const otra = await browser.newPage();
  const { passengerId } = await db.reservation.findUniqueOrThrow({ where: { code } });
  try {
    expect((await otra.request.post("/api/v1/auth/login", { data: { email: email2, password } })).status()).toBe(200);
    const url = `/admin/reservas/${code}/editar`;
    await page.goto(url);
    await otra.goto(url);
    await expect(page.getByText("Operadora Dos también está editando esta reserva.")).toBeVisible();
    await expect(otra.getByText("Admin fila también está editando esta reserva.")).toBeVisible();
    const borrador = otra.locator('#editar-reserva input[name="firstName"]');
    await borrador.fill("Segundo");
    await page.locator('#editar-reserva input[name="firstName"]').fill("Primero");
    await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
    await expect(otra.getByText(/La reserva cambió mientras la editabas/)).toBeVisible();
    await expect(borrador).toHaveValue("Segundo");
    await otra.getByRole("button", { name: "Guardar cambios", exact: true }).click();
    await expect(otra.getByText(/Otra sesión modificó esta reserva/)).toBeVisible();
    await expect(borrador).toHaveValue("Segundo");
    expect((await db.passenger.findUniqueOrThrow({ where: { id: passengerId } })).firstName).toBe("Primero");
  } finally {
    await otra.close();
    await db.passenger.update({ where: { id: passengerId }, data: { firstName: "Fila" } });
    await db.user.delete({ where: { id: segunda.id } });
  }
});
