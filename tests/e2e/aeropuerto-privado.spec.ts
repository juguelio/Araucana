import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import ExcelJS from "exceljs";
import bcrypt from "bcryptjs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { privateStopsSchema } from "../../src/lib/airport/private-transfer";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Requires isolated local database");
const db = new PrismaClient({ datasourceUrl: url });

test.afterAll(() => db.$disconnect());

async function login(request: APIRequestContext, email: string, password: string) {
  const response = await request.post("/api/v1/auth/login", { data: { email, password } });
  expect(response.status()).toBe(200);
  // El cliente HTTP de Playwright no reenvía la cookie Secure por el HTTP local del build.
  const { cookies } = await request.storageState();
  return { cookie: cookies.map(({ name, value }) => `${name}=${value}`).join("; ") };
}

async function anotarDireccion(page: Page, campo: string, direccion: string) {
  const input = page.getByRole("combobox", { name: campo, exact: true });
  const row = page.locator(".private-place-row").filter({ has: input });
  await input.fill(direccion);
  await row.getByRole("button", { name: "Anotar dirección", exact: true }).click();
}

test("cinco pasajeros en tres alojamientos con una orden privada y una nave asignada después", { tag: "@alta-privado" }, async ({ page }) => {
  const suffix = randomUUID().slice(0, 8);
  const email = `privada-${suffix}@example.com`;
  const password = `Test-${suffix}`;
  const day = "2032-09-02";
  const slug = `privada-${suffix}`;
  await db.user.create({ data: { email, name: "Administración", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  await db.travelRoute.create({ data: { slug, from: "Aeropuerto", to: "San Martín", via: "Directo", durationMin: 60, priceCents: 100000, category: "Argentina",
    bookingMode: "AIRPORT", specialType: "ARRIVAL", description: "Traslado", stops: [] } });
  const flight = await db.flight.create({ data: { number: `AR${suffix}`.toUpperCase(), origin: "Aeroparque", direction: "ARRIVAL", scheduledAt: new Date(`${day}T15:00:00-03:00`), source: "MANUAL" } });
  const vehicle = await db.vehicle.create({ data: { name: `Combi privada ${suffix}`, seats: { create: Array.from({ length: 12 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
  const headers = await login(page.request, email, password);
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
  await page.getByRole("button", { name: /Ida · Llegada/ }).click();
  await page.getByRole("button", { name: new RegExp("Vuelo " + flight.number) }).click();
  await page.getByRole("checkbox", { name: /Privada · nave exclusiva/ }).check();
  await expect(page.getByRole("button", { name: /Ida · Llegada/ })).toContainText(flight.number);
  const stops = ["Hotel Lago, Villa La Angostura", "Cabañas del Río, Junín", "Hostería del Bosque, Traful"];
  await page.route("**/api/v1/airport/address", async route => {
    const query = route.request().postDataJSON();
    const matches = query?.kind === "suggestions" && query.scope === "private" && query.address === "Hotel Lago"
      ? [{ label: stops[0], point: [-40.765, -71.644], source: "photon", precision: "exact", approximate: false }]
      : [];
    await route.fulfill({ json: { matches } });
  });
  const hacia = page.locator('[data-private-leg="ida"] [data-campo="hacia"]');
  if (await hacia.getAttribute("aria-expanded") !== "true") await hacia.click();
  await page.getByRole("combobox", { name: "Destino 1" }).fill("Hotel Lago");
  await page.getByRole("option", { name: stops[0], exact: true }).click();
  const map = page.getByRole("region", { name: "Mapa del punto del traslado" }).first();
  await expect(map.locator(".leaflet-marker-icon")).toBeVisible();
  await page.getByLabel("Pasajeros en la parada 1", { exact: true }).fill("2");
  for (let i = 1; i < stops.length; i++) {
    await page.getByRole("button", { name: "Agregar bajada" }).click();
    await anotarDireccion(page, `Destino ${i + 1}`, stops[i]);
    await page.getByLabel(`Pasajeros en la parada ${i + 1}`, { exact: true }).fill(i === 2 ? "1" : "2");
  }
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  await page.getByRole("button", { name: "Agregar parada" }).click();
  const outing = page.getByRole("group", { name: "Tramo 2", exact: true });
  await expect(outing.getByLabel("Desde")).toHaveValue(stops[2]);
  await outing.getByLabel("Hacia").fill("Mirador del lago");
  await outing.getByLabel("Fecha", { exact: true }).fill("2032-09-03");
  await outing.getByLabel("Paseo").check();
  await expect(outing).toContainText("Regresa a " + stops[2]);
  await expect(page.getByRole("button", { name: /Ida · Llegada/ })).toContainText(flight.number);
  await expect(page.getByLabel(/Precio total del tramo/)).toBeEditable();
  await page.getByRole("button", { name: "Crear agencia" }).click();
  await page.getByLabel("Nombre de la agencia").fill(`Agencia ${suffix}`);
  await page.getByRole("button", { name: "Guardar agencia" }).click();
  await expect(page.getByLabel(/Precio total del tramo/)).toHaveAttribute("placeholder", "0");
  const agencySelect = page.getByLabel("Derivado por (opcional)");
  await agencySelect.selectOption("");
  await expect(page.getByLabel(/Precio total del tramo/)).toBeEditable();
  await agencySelect.selectOption({ label: `Agencia ${suffix}` });
  await page.getByRole("radiogroup", { name: "Moneda del precio" }).getByRole("radio", { name: /USD/ }).check();
  await page.getByLabel(/Precio total del tramo/).fill("1000,50");
  await agencySelect.selectOption("");
  await expect(page.getByLabel(/Precio total del tramo.*\(USD\)/)).toHaveValue("1000,50");
  await page.getByLabel("Nombre de referencia").fill("Grupo Sur");
  await page.getByLabel("Referente del grupo").fill("Silvia Del Valle");
  await expect(page.getByLabel("Apellido", { exact: true })).toHaveCount(0);
  await page.locator('[name="phone"]').fill("2944123456");
  await page.getByRole("button", { name: "Crear reserva privada" }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  const code = page.url().split("/").pop()!;
  const saved = await db.reservation.findUniqueOrThrow({ where: { code }, include: { payment: true, privateAirportVehicles: true, airportDetails: true } });
  expect(saved).toMatchObject({ referredBy: null, passengerCount: 5, totalCents: 100050, currency: "USD", privateAirportVehicles: [],
    payment: { amountCents: 100050, currency: "USD" }, airportDetails: { isPrivate: true } });
  expect(saved.airportDetails?.privateItinerary).toMatchObject([{ legKind: "outing", origin: stops[2],
    destination: "Mirador del lago", departureDate: "2032-09-03", departure: "" }]);
  await expect(page.getByText(/Paseo · .*Mirador del lago/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Grupo Sur", exact: true })).toBeVisible();
  await expect(page.getByText("Referente del grupo", { exact: true })).toBeVisible();
  const recorded = privateStopsSchema.parse(saved.airportDetails?.privateStops);
  expect(recorded).toMatchObject(stops.map((destination, i) => ({ destination, passengers: i === 2 ? 1 : 2 })));
  expect(recorded.map(stop => stop.point ?? null)).toEqual([[-40.765, -71.644], null, null]);
  await expect(page.getByRole("heading", { name: "Paradas del traslado privado" })).toBeVisible();
  await page.getByRole("button", { name: /Asignar nave y chofer · Traslado privado/ }).click();
  const modal = page.getByRole("dialog");
  await modal.getByRole("searchbox", { name: /^Nave para/ }).fill(vehicle.name);
  await modal.getByRole("radio", { name: new RegExp(vehicle.name) }).check();
  await modal.getByRole("button", { name: "Agregar nave privada" }).click();
  await expect(modal).toHaveCount(0);

  const updated = await db.airportReservationDetails.findUniqueOrThrow({ where: { reservationId: saved.id } });
  expect(privateStopsSchema.parse(updated.privateStops).map(stop => stop.point ?? null)).toEqual([[-40.765, -71.644], null, null]);

  const common = { routeSlug: slug, serviceDate: day, direction: "ARRIVAL", flightNumber: flight.number, passengerCount: 1,
    passenger: { firstName: "Otro", lastName: "Pasajero", phone: "+5492944123456", email: "", documentType: "DNI", documentId: "" } };
  const duplicate = await page.request.post("/api/v1/airport/reservations?source=admin", { headers, data: { ...common,
    privateTransfer: { vehicleId: vehicle.id, totalCents: 2000, stops: [{ destination: "Junín", passengers: 1 }] } } });
  expect((await duplicate.json()).error.code).toBe("PRIVATE_VEHICLE_UNAVAILABLE");
  const shared = await page.request.post("/api/v1/airport/reservations?source=admin", { headers, data: { ...common, pickupPoint: [-40.157, -71.353] } });
  expect(shared.ok(), await shared.text()).toBe(true);
  const onFlight = await db.reservation.findMany({ where: { airportDetails: { flightId: flight.id } }, select: { code: true } });
  const visible = await db.specialAgenda.findMany({ where: { reservationCode: { in: onFlight.map(r => r.code) } },
    select: { reservationCode: true, assignments: { select: { vehicleId: true } } } });
  expect(visible).toEqual([{ reservationCode: code, assignments: [{ vehicleId: vehicle.id }] }]);
  await page.goto(`/admin/aeropuerto/orden-de-servicio/ver?date=${day}&flight=${flight.id}`);
  const order = page.locator(".orden-bloque").filter({ has: page.getByRole("heading", { name: `Privada · Vehículo/interno: ${vehicle.name}`, exact: false }) });
  await expect(order.getByText(/Paseo · .*Mirador del lago/)).toBeVisible();
  await expect(order.locator("tbody:not(.orden-ventas-manuales) tr")).toHaveCount(3);
  await expect(order.locator("tbody tr").filter({ hasText: "Silvia Del Valle" })).toHaveCount(3);
  await expect(order.getByText("Otro Pasajero")).toHaveCount(0);
  for (const stop of stops) await expect(order.locator("tbody tr").filter({ hasText: stop })).toHaveCount(1);
  await expect(order.locator("tbody tr").filter({ hasText: /Cobrar/ })).toHaveCount(1);
  const scope = new URLSearchParams({ date: day, flight: flight.id, vehicle: `privada-${saved.airportDetails!.id}` });
  const download = await page.request.get(`/admin/aeropuerto/orden-de-servicio?${scope}`, { headers });
  expect(download.ok()).toBe(true);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Uint8Array.from(await download.body()).buffer);
  const exported = JSON.stringify(workbook.worksheets[0].getSheetValues());
  for (const stop of stops) expect(exported).toContain(stop);
  expect(exported).toContain("Mirador del lago");
  expect(exported).not.toContain("Otro Pasajero");
  expect(await db.reservation.count({ where: { airportDetails: { flightId: flight.id } } })).toBe(2);
});

test("editar la cantidad de pasajeros por parada conserva el precio del traslado privado", async ({ page }) => {
  const suffix = randomUUID().slice(0, 8);
  const email = `edicion-${suffix}@example.com`;
  const password = `Test-${suffix}`;
  const serviceDate = "2032-10-07";
  const routeSlug = `edicion-${suffix}`;
  const flightNumber = `AR${suffix}`.toUpperCase();
  await db.user.create({ data: { email, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  const headers = await login(page.request, email, password);
  await db.travelRoute.create({ data: { slug: routeSlug, from: "Aeropuerto", to: "San Martín", via: "Directo",
    durationMin: 60, priceCents: 100000, category: "Argentina", bookingMode: "AIRPORT", specialType: "ARRIVAL", description: "Traslado", stops: [] } });
  await db.flight.create({ data: { number: flightNumber, direction: "ARRIVAL", origin: "Aeroparque",
    scheduledAt: new Date(`${serviceDate}T15:00:00-03:00`), source: "MANUAL" } });
  const response = await page.request.post("/api/v1/airport/reservations?source=admin", { headers, data: {
    routeSlug, serviceDate, flightNumber, direction: "ARRIVAL", passengerCount: 3,
    passenger: { firstName: "Ana", lastName: "Díaz", phone: "+5492944123456", email: "", documentType: "DNI", documentId: "" },
    privateTransfer: { totalCents: 900000, stops: [{ destination: "River House", passengers: 1, point: [-40.15, -71.35] }, { destination: "Centro", passengers: 2 }] }
  } });
  expect(response.ok(), await response.text()).toBe(true);
  const { reservation } = await response.json();
  await page.goto(`/admin/reservas/${reservation.code}`);
  await page.getByText("Ver mapa de la parada 1", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Abrir en OpenStreetMap" })).toHaveAttribute("href", "https://www.openstreetmap.org/?mlat=-40.15&mlon=-71.35#map=17/-40.15/-71.35");
  await page.goto(`/admin/reservas/${reservation.code}/editar`);
  await page.getByRole("button", { name: "Editar pasajeros y paradas" }).click();
  const first = page.getByLabel("Pasajeros en la parada 1", { exact: true });
  await expect(first).toHaveValue("1");
  await first.fill("65");
  await page.getByRole("button", { name: "Agregar parada" }).click();
  const row = page.getByRole("group", { name: "Tramo 2", exact: true });
  await row.getByLabel("Hacia").fill("Cerro Catedral");
  await row.getByLabel("Fecha", { exact: true }).fill("2032-10-09");
  await row.getByLabel("Paseo").check();
  await page.getByRole("button", { name: "Guardar pasajeros y paradas" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Traslado privado actualizado" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Editar pasajeros y paradas" }).click();
  await expect(first).toHaveValue("65");
  await expect(row.getByLabel("Paseo")).toBeChecked();
  await expect(row.getByLabel("Hacia")).toHaveValue("Cerro Catedral");
  await expect(page.getByLabel("Pasajeros en la parada 2", { exact: true })).toHaveValue("2");
  expect(await db.reservation.findUniqueOrThrow({ where: { code: reservation.code }, include: { airportDetails: true } }))
    .toMatchObject({ passengerCount: 67, totalCents: 900000, airportDetails: { pickupAddress: "River House (65 pax) · Centro (2 pax)" } });
});

test("ida y vuelta privada conserva la tarifa de cada tramo y permite asignar la nave al crear", async ({ request }) => {
  const suffix = randomUUID().slice(0, 8);
  const email = `vuelta-${suffix}@example.com`;
  const password = `Test-${suffix}`;
  await db.user.create({ data: { email, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  const headers = await login(request, email, password);
  const vehicle = await db.vehicle.create({ data: { name: `Privada ida y vuelta ${suffix}`, seats: { create: Array.from({ length: 12 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
  const legs = [];
  for (const [i, direction] of ["ARRIVAL", "DEPARTURE"].entries()) {
    const serviceDate = `2032-09-0${i + 3}`;
    const number = `RT${suffix}${i}`.toUpperCase();
    const slug = `vuelta-${direction.toLowerCase()}-${suffix}`;
    await db.travelRoute.create({ data: { slug, from: "Origen", to: "Destino", via: "Directo", durationMin: 60, priceCents: 1000,
      category: "Argentina", bookingMode: "AIRPORT", specialType: direction, description: "Traslado", stops: [] } });
    await db.flight.create({ data: { number, direction, origin: "Aeroparque", scheduledAt: new Date(`${serviceDate}T17:00:00-03:00`), source: "MANUAL" } });
    legs.push({ flightNumber: number, serviceDate, privateTransfer: { vehicleId: vehicle.id, totalCents: 250000 + i * 10000, stops: [{ destination: "Villa Meliquina", passengers: 3 }] } });
  }
  const body = { routeSlug: `vuelta-arrival-${suffix}`, passengerCount: 3, idempotencyKey: randomUUID(), arrival: legs[0], departure: legs[1],
    passenger: { firstName: "Lila", lastName: "Pérez", phone: "+5492944123456", email: "", documentType: "DNI", documentId: "" } };
  const endpoint = "/api/v1/airport/reservations/round-trip?source=admin";
  const invalid = await request.post(endpoint, { headers, data: { ...body, arrival: { ...legs[0],
    privateTransfer: { ...legs[0].privateTransfer, itinerary: [{ origin: "Villa Meliquina", destination: "Lago",
      legKind: "outing", originMode: "auto", departure: "2032-09-04T18:10" }] } } } });
  expect(invalid.status()).toBe(400);
  expect((await invalid.json()).error.message).toContain("vuelo de vuelta");
  const response = await request.post(endpoint, { headers, data: body });
  expect(response.ok(), await response.text()).toBe(true);
  const { roundTrip } = await response.json();
  expect(roundTrip.arrival.totalCents).toBe(250000);
  expect(roundTrip.departure.totalCents).toBe(260000);
  expect(await db.airportVehicleAssignment.count({ where: { vehicleId: vehicle.id, privateReservation: { roundTripId: roundTrip.id } } })).toBe(2);
  const retry = await request.post(endpoint, { headers, data: body });
  expect((await retry.json()).roundTrip.id).toBe(roundTrip.id);
});

test("el selector privado invierte el recorrido, cambia de día y reserva los vuelos elegidos", { tag: "@alta-privado" }, async ({ page }) => {
  const browserErrors: string[] = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  const suffix = randomUUID().slice(0, 8);
  await page.setViewportSize({ width: 390, height: 844 });
  const email = `selector-${suffix}@example.com`;
  const password = `Test-${suffix}`;
  await db.user.create({ data: { email, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  for (const direction of ["ARRIVAL", "DEPARTURE"]) {
    await db.travelRoute.create({ data: { slug: `selector-${direction.toLowerCase()}-${suffix}`, from: "Origen", to: "Destino", via: "Directo",
      durationMin: 60, priceCents: 1000, category: "Argentina", bookingMode: "AIRPORT", specialType: direction, description: "Traslado", stops: [] } });
  }
  const day = "2032-11-14";
  await db.flight.create({ data: { number: `AR${suffix}`.toUpperCase(), direction: "DEPARTURE", origin: "Aeroparque",
    scheduledAt: new Date(`${day}T09:00:00-03:00`), source: "MANUAL" } });
  const departure = await db.flight.create({ data: { number: `AR${suffix}`.toUpperCase(), direction: "DEPARTURE", origin: "Aeroparque",
    scheduledAt: new Date(`${day}T17:00:00-03:00`), source: "MANUAL" } });
  // Con la única nave compartida sin plazas, este vuelo sigue siendo elegible para una camioneta privada.
  const vehicle = await db.vehicle.create({ data: { name: `Unidad ${suffix}`, seats: { create: [{ number: "1", row: 1, column: 1 }] } } });
  await db.airportVehicleAssignment.create({ data: { flightId: departure.id, vehicleId: vehicle.id } });
  const arrival = await db.flight.create({ data: { number: `JA${suffix}`.toUpperCase(), direction: "ARRIVAL", origin: "Aeroparque",
    scheduledAt: new Date("2032-11-15T17:00:00-03:00"), source: "MANUAL" } });
  await login(page.request, email, password);
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
  const lugares = page.getByRole("region", { name: "Recorrido y servicio" });
  const privada = lugares.getByRole("checkbox", { name: /Privada · nave exclusiva/ });
  async function comprobarUbicacion() {
    await expect(privada).toBeVisible();
    const [destino, opcion] = await Promise.all([
      lugares.getByRole("button", { name: "Hacia", exact: true }).first().boundingBox(), privada.boundingBox()
    ]);
    expect(destino && opcion && opcion.y >= destino.y + destino.height).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await comprobarUbicacion();
  await page.setViewportSize({ width: 390, height: 844 });
  await comprobarUbicacion();
  await privada.check();
  const ida = page.locator('[data-private-leg="ida"]');
  const vuelta = page.locator('[data-private-leg="vuelta"]');
  await expect(ida.locator('[data-private-panel="paradas-ida"]')).toBeVisible();
  const titular = page.locator('[name="firstName"]');
  await titular.fill("Luz");
  await page.getByRole("button", { name: "Invertir origen y destino" }).click();
  await expect(privada).toBeChecked();
  await expect(titular).toHaveValue("Luz");
  await page.locator('[data-campo="DEPARTURE"]').click();
  await page.getByRole("button", { name: new RegExp("17:00.*Vuelo " + departure.number) }).click();
  await ida.locator('[data-campo="desde"]').click();
  await anotarDireccion(page, "Origen 1", "Villa Traful");
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  await page.getByRole("link", { name: /Agregar vuelta/ }).click();
  await page.getByRole("link", { name: /Sacar la vuelta/ }).click();
  await expect(page.locator('[data-campo="DEPARTURE"]')).toContainText(departure.number);
  await page.getByRole("link", { name: /Agregar vuelta/ }).click();
  await expect(privada).toBeChecked();
  await expect(vuelta).toBeVisible();
  await comprobarUbicacion();
  await expect(page.locator('[data-campo="DEPARTURE"]')).toContainText(departure.number);
  const inbound = page.locator('[data-campo="ARRIVAL"]');
  await expect(inbound).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: /15\/11/ }).click();
  await page.getByRole("button", { name: new RegExp("Vuelo " + arrival.number) }).click();
  await expect(inbound).toContainText(arrival.number);
  await page.getByRole("button", { name: "Invertir origen y destino" }).click();
  await page.getByRole("button", { name: "No, dejarlo así" }).click();
  await expect(ida.locator('[data-campo="desde"]')).toContainText("Villa Traful");
  await page.getByRole("button", { name: "Crear agencia" }).click();
  await page.getByLabel("Nombre de la agencia").fill(`Agencia ${suffix}`);
  await page.getByRole("button", { name: "Guardar agencia" }).click();
  await expect(page.getByRole("dialog", { name: "Crear agencia" })).toBeHidden();
  await page.getByLabel(/Precio total del tramo de ida/).fill("9000");
  await ida.locator('[data-campo="desde"]').click();
  await expect(page.getByRole("textbox", { name: "Origen 1" })).toHaveValue("Villa Traful");
  await vuelta.locator('[data-campo="hacia"]').click();
  const destinoVuelta = page.getByRole("combobox", { name: "Destino 1" });
  await expect(destinoVuelta).toHaveValue("");
  await destinoVuelta.fill("Búsqueda sin confirmar");
  await ida.locator('[data-campo="desde"]').click();
  await expect(page.getByRole("textbox", { name: "Origen 1" })).toHaveValue("Villa Traful");
  await vuelta.locator('[data-campo="hacia"]').click();
  await expect(destinoVuelta).toHaveValue("");
  await destinoVuelta.fill("Lago Hermoso");
  const map = page.getByRole("region", { name: "Mapa del punto del traslado" });
  await expect(map.locator(".leaflet-control-zoom")).toBeVisible();
  const box = (await map.boundingBox())!;
  await map.click({ position: { x: Math.round(box.width / 2 + 35), y: Math.round(box.height / 2) } });
  await expect(map.locator(".leaflet-marker-icon")).toBeVisible();
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  await expect(ida.locator('[data-campo="desde"]')).toContainText("Villa Traful");
  await expect(vuelta.locator('[data-campo="hacia"]')).toContainText("Lago Hermoso");
  await expect(page.getByLabel(/Precio total del tramo de ida/)).toHaveValue("9000");
  await page.getByLabel(/Precio total del tramo de vuelta/).fill("8000");
  await expect(titular).toHaveValue("Luz");
  await page.getByLabel("Nombre de referencia").fill("Familia Pérez");
  await page.locator('[name="phone"]').fill("2944123456");
  await page.getByRole("button", { name: "Crear reserva privada" }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  const saved = await db.reservation.findUniqueOrThrow({ where: { code: page.url().split("/").pop()! }, include: { airportDetails: true } });
  expect(saved).toMatchObject({ totalCents: 900000, airportDetails: { isPrivate: true, referenceName: "Familia Pérez", flightId: departure.id, privateStops: [{ destination: "Villa Traful", passengers: 1 }] } });
  expect(saved.roundTripId).toBeTruthy();
  const retorno = await db.reservation.findFirstOrThrow({
    where: { roundTripId: saved.roundTripId, airportDetails: { flightId: arrival.id } }, include: { airportDetails: true }
  });
  expect(retorno).toMatchObject({ totalCents: 800000, airportDetails: { privateStops: [{ destination: "Lago Hermoso", passengers: 1 }] } });
  const [parada] = privateStopsSchema.parse(retorno.airportDetails?.privateStops);
  expect(parada.point?.[0]).toBeCloseTo(-40.153, 2);
  expect(parada.point?.[1]).toBeGreaterThan(-71.344);
  expect(parada.point?.[1]).toBeLessThan(-71.33);
  expect(browserErrors).toEqual([]);
});

test("el tablero suma dos naves privadas y dos públicas con sus choferes en el mismo vuelo", async ({ page }) => {
  const suffix = randomUUID().slice(0, 8);
  const day = "2032-11-25";
  const slug = `mixto-${suffix}`;
  const email = `${slug}@example.com`;
  const password = `Test-${suffix}`;
  await db.user.create({ data: { email, role: "SECRETARY", passwordHash: await bcrypt.hash(password, 4), isActive: true } });
  const headers = await login(page.request, email, password);
  await db.travelRoute.create({ data: { slug, from: "Aeropuerto", to: "San Martín", via: "Directo", durationMin: 60, priceCents: 1000,
    category: "Argentina", bookingMode: "AIRPORT", specialType: "ARRIVAL", description: "Traslado", stops: [] } });
  const flight = await db.flight.create({ data: { number: `AR${suffix}`.toUpperCase(), direction: "ARRIVAL", origin: "Aeroparque",
    scheduledAt: new Date(`${day}T13:00:00-03:00`), source: "MANUAL" } });
  const vans = await Promise.all(["Exclusiva", "Compartida", "Privada adicional", "Pública adicional"].map(name => db.vehicle.create({ data: { name: `${name} ${suffix}`,
    seats: { create: Array.from({ length: 12 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } })));
  const drivers = await Promise.all(["Juan", "Ana", "Eva", "Leo"].map(name => db.user.create({ data: { name: `${name} ${suffix}`,
    email: `${name}-${suffix}@example.com`, role: "DRIVER", isActive: true } })));
  const leg = { flightNumber: flight.number, serviceDate: day, direction: "ARRIVAL", routeSlug: slug, passengerCount: 1,
    passenger: { firstName: "Sol", lastName: "Pérez", phone: "+5492944123456", email: "", documentType: "DNI", documentId: "" } };
  for (const data of [{ ...leg, passengerCount: 10, privateTransfer: { stops: [{ destination: "Villa Traful", passengers: 10, point: [-40.66, -71.40] }], totalCents: 5000 } },
    { ...leg, pickupPoint: [-40.157, -71.353] }]) {
    const response = await page.request.post("/api/v1/airport/reservations?source=admin", { headers, data });
    expect(response.ok(), await response.text()).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/admin/aeropuerto?date=${day}`);
  const button = page.locator(`#vuelo-${flight.id}`).getByRole("button", { name: `Asignar naves y choferes del ${flight.number}` });
  await expect(button).toContainText("Pública · Sin nave asignada");
  await expect(button).toContainText("Privada · Sin nave asignada");
  await button.click();
  const modal = page.getByRole("dialog");
  const privateSection = modal.locator("details.aero-tipo-traslado");
  await privateSection.locator(":scope > summary").click();
  await privateSection.getByRole("radio", { name: new RegExp(vans[0].name) }).check();
  await privateSection.getByRole("radio", { name: new RegExp(drivers[0].name!) }).check();
  await privateSection.getByRole("button", { name: "Agregar nave privada" }).click();
  await expect(button).toContainText(`Privada · ${vans[0].name} · ${drivers[0].name}`);
  await expect(button).toContainText("Pública · Sin nave asignada");
  await button.click();
  const shared = modal.getByRole("region", { name: "Traslado público" });
  await expect(shared.getByRole("radio", { name: new RegExp(vans[0].name) })).toHaveCount(0);
  await shared.getByRole("radio", { name: new RegExp(vans[1].name) }).check();
  await shared.getByRole("radio", { name: new RegExp(drivers[1].name!) }).check();
  await shared.getByRole("button", { name: "Asignar", exact: true }).click();
  await expect(button).toContainText(`Pública · ${vans[1].name} · ${drivers[1].name}`);
  await expect(button).toContainText(`Privada · ${vans[0].name} · ${drivers[0].name}`);
  await button.click();
  await privateSection.locator(":scope > summary").click();
  await expect(privateSection.getByRole("radio", { name: new RegExp(vans[1].name) })).toHaveCount(0);
  await expect(privateSection).toContainText("Falta asignar lugar para 2 pasajeros");
  await privateSection.getByRole("radio", { name: new RegExp(vans[2].name) }).check();
  await privateSection.getByRole("radio", { name: new RegExp(drivers[2].name!) }).check();
  await privateSection.getByRole("button", { name: "Agregar nave privada" }).click();
  await expect(button).toContainText(`${vans[2].name} · ${drivers[2].name}`);
  await button.click();
  await shared.getByRole("radio", { name: new RegExp(vans[3].name) }).check();
  await shared.getByRole("radio", { name: new RegExp(drivers[3].name!) }).check();
  await shared.getByRole("button", { name: "Sumar nave" }).click();
  await expect(button).toContainText(`${vans[3].name} · ${drivers[3].name}`);

  // Cambiar la privada desde el mismo modal conserva la asignación pública.
  const relevo = await db.vehicle.create({ data: { name: `Relevo ${suffix}`,
    seats: { create: Array.from({ length: 10 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
  await page.reload();
  await button.click();
  await privateSection.locator(":scope > summary").click();
  const original = await db.airportVehicleAssignment.findUniqueOrThrow({ where: { flightId_vehicleId: { flightId: flight.id, vehicleId: vans[0].id } } });
  const editar = privateSection.locator("details").filter({ has: page.locator("summary", { hasText: vans[0].name }) });
  await editar.locator("summary").click();
  await editar.getByRole("radio", { name: new RegExp(relevo.name) }).check();
  await editar.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(button).toContainText(`${relevo.name} · ${drivers[0].name}`);
  const saved = await db.airportVehicleAssignment.findMany({ where: { flightId: flight.id } });
  expect(saved).toHaveLength(4);
  const privateIds = saved.filter(a => a.privateReservationId);
  expect(privateIds).toHaveLength(2);
  expect(privateIds[0].privateReservationId).toEqual(privateIds[1].privateReservationId);
  expect(privateIds).toEqual(expect.arrayContaining([
    expect.objectContaining({ vehicleId: vans[2].id, driverId: drivers[2].id }),
    expect.objectContaining({ id: original.id, vehicleId: relevo.id, driverId: drivers[0].id })
  ]));
  expect(saved.filter(a => !a.privateReservationId)).toEqual(expect.arrayContaining([
    expect.objectContaining({ vehicleId: vans[1].id, driverId: drivers[1].id }),
    expect.objectContaining({ vehicleId: vans[3].id, driverId: drivers[3].id })
  ]));
  const publica = await db.reservation.findFirstOrThrow({ where: { airportDetails: { flightId: flight.id, isPrivate: false } } });
  await page.goto(`/admin/reservas/${publica.code}`);
  const viaje = page.getByRole("region", { name: "Viaje y traslado" });
  await expect(viaje).toContainText(`${vans[1].name} · ${drivers[1].name}`);
  await expect(viaje).not.toContainText(relevo.name);
  const reserva = await db.reservation.findUniqueOrThrow({ where: { id: original.privateReservationId! } });
  await page.goto(`/admin/reservas/${reserva.code}`);
  await expect(viaje).toContainText(`${relevo.name} · ${drivers[0].name}`);
  await page.getByRole("button", { name: "Editar pasajeros y paradas" }).click();
  await anotarDireccion(page, "Destino 1", "Hotel del Lago");
  await page.getByRole("button", { name: "Guardar pasajeros y paradas", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Traslado privado actualizado" })).toBeVisible();
  const editada = await db.airportReservationDetails.findUniqueOrThrow({ where: { reservationId: reserva.id } });
  expect(editada.privateStops).toMatchObject([{ destination: "Hotel del Lago", passengers: 10 }]);
  expect(privateStopsSchema.parse(editada.privateStops)[0].point ?? null).toBeNull();
  expect(await db.airportVehicleAssignment.count({ where: { privateReservationId: reserva.id } })).toBe(2);
  await page.getByRole("dialog", { name: "Pasajeros y paradas del traslado privado" }).getByRole("button", { name: "Cerrar" }).click();
  await page.getByRole("link", { name: "Administrar naves y choferes" }).click();
  await button.click();
  await privateSection.locator(":scope > summary").click();
  const quitar = privateSection.locator("details").filter({ has: page.locator("summary", { hasText: vans[2].name }) });
  await quitar.locator("summary").click();
  await quitar.getByRole("button", { name: "Quitar nave privada" }).click();
  await expect(button).not.toContainText(vans[2].name);
  await expect(button).toContainText(relevo.name);
  expect(await db.airportVehicleAssignment.count({ where: { flightId: flight.id } })).toBe(3);
});

for (const [privado, primero, day] of [
  ["IN", "OUT", "2032-12-06"],
  ["IN", "IN", "2032-12-07"],
  ["OUT", "OUT", "2032-12-08"],
  ["OUT", "IN", "2032-12-09"]
] as const) {
  const outPrivado = privado === "OUT";
  const enlace = outPrivado ? "OUT privado e IN regular" : "OUT regular e IN privado";
  test(`una nave y su chofer enlazan ${enlace}, primero ${primero}`, async ({ page }) => {
    const suffix = randomUUID().slice(0, 8);
    const email = `panel-${suffix}@example.com`;
    const password = `Test-${suffix}`;
    await db.user.create({ data: { email, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
    const driver = await db.user.create({ data: { email: `chofer-${suffix}@example.com`, name: `Chofer ${suffix}`, role: "DRIVER", isActive: true } });
    const vehicle = await db.vehicle.create({ data: { name: `Nave ${suffix}`,
      seats: { create: Array.from({ length: 12 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
    const salida = await db.flight.create({ data: { number: `OUT${suffix}`.toUpperCase(), direction: "DEPARTURE", origin: "Aeroparque", scheduledAt: new Date(`${day}T${outPrivado ? "12:25" : "16:55"}:00-03:00`),
      ...(outPrivado && { pickupStartOverrideAt: new Date(`${day}T09:45:00-03:00`) }) } });
    const arribo = await db.flight.create({ data: { number: `IN${suffix}`.toUpperCase(), direction: "ARRIVAL", origin: "Aeroparque", scheduledAt: new Date(`${day}T${outPrivado ? "11:35" : "16:15"}:00-03:00`) } });
    const vueloPrivado = outPrivado ? salida : arribo;
    const privada = await db.reservation.create({ data: {
      code: randomUUID(), shortCode: suffix, totalCents: 5000, bookingMode: "AIRPORT", status: "CONFIRMED",
      passenger: { create: { firstName: "Ana", lastName: "Prueba", documentType: "DNI", documentId: "30111222", email, phone: "12345678" } },
      airportDetails: { create: { flightId: vueloPrivado.id, flightNumber: vueloPrivado.number, direction: vueloPrivado.direction, serviceDate: vueloPrivado.scheduledAt,
        isPrivate: true, privateStops: [{ destination: "Hotel del centro", passengers: 1 }] } }
    } });
    await login(page.request, email, password);
    await page.goto(`/admin/aeropuerto?date=${day}`);
    const vuelos = primero === "OUT" ? [salida, arribo] : [arribo, salida];
    for (const [indice, vuelo] of vuelos.entries()) {
      const esPrivado = vuelo.id === vueloPrivado.id;
      await page.locator(`#vuelo-${vuelo.id}`).getByRole("button", { name: esPrivado ? /Asignar naves y choferes/ : /Asignar combi al/ }).click();
      const modal = page.getByRole("dialog");
      const selector = esPrivado ? modal.locator("details.aero-tipo-traslado") : modal;
      if (esPrivado) await selector.locator(":scope > summary").click();
      await selector.getByRole("radio", { name: new RegExp(vehicle.name) }).check();
      await selector.getByRole("radio", { name: new RegExp(driver.name!) }).check();
      await selector.getByRole("button", { name: esPrivado ? "Agregar nave privada" : "Asignar", exact: true }).click();
      if (indice === 1) await selector.getByRole("button", { name: "Confirmar y guardar con estos avisos" }).click();
      await expect(modal).toHaveCount(0);
    }
    const asignaciones = await db.airportVehicleAssignment.findMany({ where: { vehicleId: vehicle.id }, select: { driverId: true, flightId: true, privateReservationId: true } });
    expect(asignaciones).toHaveLength(2);
    expect(asignaciones).toEqual(expect.arrayContaining([
      { flightId: salida.id, driverId: driver.id, privateReservationId: outPrivado ? privada.id : null },
      { flightId: arribo.id, driverId: driver.id, privateReservationId: outPrivado ? null : privada.id }
    ]));
  });
}

test("la vuelta privada sale de la última base y conserva el vuelo al agregar paseos", { tag: "@alta-privado" }, async ({ page }) => {
  const suffix = randomUUID().slice(0, 8);
  const email = `paseo-${suffix}@example.com`;
  const password = `Test-${suffix}`;
  await db.user.create({ data: { email, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  const flights = [];
  for (const [i, direction] of ["ARRIVAL", "DEPARTURE"].entries()) {
    await db.travelRoute.create({ data: { slug: `paseo-${direction.toLowerCase()}-${suffix}`, from: "Origen", to: "Destino", via: "Directo",
      durationMin: 60, priceCents: 1000, category: "Argentina", bookingMode: "AIRPORT", specialType: direction, description: "Traslado", stops: [] } });
    flights.push(await db.flight.create({ data: { number: `AR${suffix}${i}`.toUpperCase(), direction, origin: "Aeroparque",
      scheduledAt: new Date(`2033-06-${11 + 3 * i}T15:00:00-03:00`), source: "MANUAL" } }));
  }
  await login(page.request, email, password);
  await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
  await page.goto("/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=2033-06-11");
  await page.getByRole("button", { name: /Ida · Llegada/ }).click();
  await page.getByRole("button", { name: new RegExp("Vuelo " + flights[0].number) }).click();
  await page.getByRole("checkbox", { name: /Privada · nave exclusiva/ }).check();
  const to = page.locator('[data-private-leg="ida"] [data-campo="hacia"]');
  if (await to.getAttribute("aria-expanded") !== "true") await to.click();
  await anotarDireccion(page, "Destino 1", "Bariloche");
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  const add = page.getByRole("button", { name: "Agregar parada", exact: true });
  await add.click();
  const row = (n: number) => page.getByRole("group", { name: `Tramo ${n}`, exact: true });
  await expect(row(2).getByLabel("Desde")).toHaveValue("Bariloche");
  await row(2).getByLabel("Hacia").fill("Cerro Catedral");
  await row(2).getByLabel("Fecha", { exact: true }).fill("2033-06-12");
  await row(2).getByLabel("Paseo").check();
  await page.getByRole("link", { name: /Agregar vuelta/ }).click();
  const from = page.locator('[data-private-leg="vuelta"] [data-campo="desde"]');
  await expect(from).toContainText("Bariloche");
  await page.getByRole("button", { name: /14\/06/ }).click();
  await page.getByRole("button", { name: new RegExp("Vuelo " + flights[1].number) }).click();
  await add.click();
  await expect(row(3).getByLabel("Desde")).toHaveValue("Bariloche");
  await row(3).getByLabel("Hacia").fill("Villa Traful");
  await row(3).getByLabel("Fecha", { exact: true }).fill("2033-06-13");
  const hour = row(3).getByLabel("Hora (opcional)", { exact: true });
  await hour.fill("0810");
  await hour.blur();
  await expect(hour).toHaveValue("08:10");
  await expect(from).toContainText("Villa Traful");
  await expect(row(3).getByRole("region", { name: /Ubicación/ })).toHaveCount(0);
  await page.setViewportSize({ width: 1660, height: 1250 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator(".private-trip-bar").screenshot({ path: test.info().outputPath("aeropuerto.png") });
  await page.setViewportSize({ width: 390, height: 2100 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator(".private-trip-bar").screenshot({ path: test.info().outputPath("aeropuerto-celular.png") });
  const bar = page.locator(".private-trip-bar");
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(page.locator('[data-campo="DEPARTURE"]')).toContainText(flights[1].number);
  await page.locator('[name="firstName"]').fill("Sol");
  await page.getByLabel("Nombre de referencia").fill("Familia Pérez");
  await page.locator('[name="phone"]').fill("2944123456");
  await page.getByRole("button", { name: "Crear reserva privada" }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  const ida = await db.reservation.findUniqueOrThrow({ where: { code: page.url().split("/").pop()! }, include: { airportDetails: true } });
  expect(ida.airportDetails?.privateItinerary).toMatchObject([
    { legKind: "outing", origin: "Bariloche", destination: "Cerro Catedral", departureDate: "2033-06-12" },
    { legKind: "transfer", origin: "Bariloche", destination: "Villa Traful", departure: "2033-06-13T08:10" }
  ]);
  const vuelta = await db.airportReservationDetails.findFirstOrThrow({ where: { flightId: flights[1].id, reservation: { roundTripId: ida.roundTripId } } });
  expect(vuelta.privateStops).toMatchObject([{ destination: "Villa Traful", passengers: 1 }]);
  expect(vuelta.privateItinerary).toBeNull();
});
