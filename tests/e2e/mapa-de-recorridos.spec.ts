import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";
import { emptyLeg } from "../../src/lib/special-trips/data";

if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se requiere una base de prueba aislada.");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const token = randomUUID();
const email = `mapa-${token}@example.com`;
const password = `Prueba-${token}`;
const clientWithPin = `Grupo con destino marcado ${token}`;
const clientWithSuggestions = `Grupo con sugerencias mundiales ${token}`;
const local = (at: string) => new Date(`${at}:00-03:00`);
let driverId: string;
let vehicleId: string;
let routeId: string;
let scheduleId: string;
let tripId: string;
let opportunityId: string;

test.beforeAll(async () => {
  await db.user.create({ data: { email, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  const driver = await db.user.create({ data: { email: `chofer-${email}`, name: "Chofer del mapa", role: "DRIVER", isActive: true } });
  driverId = driver.id;
  const vehicle = await db.vehicle.create({ data: { name: "Minibús del mapa", internalNumber: "243" } });
  vehicleId = vehicle.id;
  const trip = { status: "CONFIRMED", billingMode: "ACCOUNT", currency: "ARS", payments: [], passengers: 8 };
  const ida = await db.specialTrip.create({ data: {
    ...trip, serviceDate: new Date("2032-04-23"), endDate: new Date("2032-04-24"), client: "Especial nocturno", destinationSearch: "NQN",
    legs: [{ ...emptyLeg, origin: "SMA", destination: "NQN", departure: "2032-04-23T22:00", arrival: "2032-04-24T06:00" }],
    assignments: { create: { vehicleId, startsAt: local("2032-04-23T21:00"), endsAt: local("2032-04-24T14:00") } }
  } });
  tripId = ida.id;
  const opportunity = await db.specialTrip.create({ data: {
    ...trip, client: "Salida hacia San Martín", serviceDate: new Date("2032-04-24"), destinationSearch: "SMA",
    legs: [{ ...emptyLeg, origin: "Neuquén", destination: "SMA", departure: "2032-04-24T16:00", arrival: "2032-04-24T21:00" }]
  } });
  opportunityId = opportunity.id;
  const route = await db.travelRoute.create({ data: {
    slug: `prueba-mapa-${token}`, from: "Neuquén", to: "Junín de los Andes", via: "", durationMin: 240,
    priceCents: 10000, category: "Regular", description: "Prueba de mapa", stops: [],
    schedules: { create: { vehicleId, departureAt: local("2032-05-04T10:00"), arrivalAt: local("2032-05-04T14:00") } }
  }, include: { schedules: { select: { id: true } } } });
  routeId = route.id;
  scheduleId = route.schedules[0].id;
});

test.afterAll(async () => {
  if (routeId) await db.travelRoute.delete({ where: { id: routeId } });
  await db.specialTrip.deleteMany({ where: { OR: [{ id: { in: [tripId, opportunityId].filter(Boolean) } }, { client: { in: [clientWithPin, clientWithSuggestions] } }] } });
  if (vehicleId) await db.vehicle.delete({ where: { id: vehicleId } });
  await db.user.deleteMany({ where: { email: { in: [email, `chofer-${email}`] } } });
  await db.$disconnect();
});

test("Secretaría sigue una llegada nocturna, consulta el hueco en Neuquén y vuelve a la fecha del cursor", async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", route => route.abort());
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  await page.goto("/admin/salidas-del-dia?date=2032-04-23");
  await page.getByRole("link", { name: "Mapa de recorridos" }).click();
  const timeline = page.getByRole("slider", { name: "Línea de tiempo de recorridos" });
  await expect(timeline).toBeVisible();
  await expect(page.locator(".sd-map-arrow").first()).toBeVisible();
  const departures = page.getByRole("complementary", { name: "Salidas del día", exact: true });
  await expect(departures).toContainText("Especial nocturno");
  await expect(departures).not.toContainText("Salida hacia San Martín");
  await expect(page.locator("summary").filter({ hasText: /^(En viaje|Próximas salidas)/ })).toHaveCount(0);
  const fleetToggle = page.locator("summary").filter({ hasText: /^Detalle de la flota$/ });
  await fleetToggle.click();
  await page.getByLabel("Localidad", { exact: true }).selectOption({ label: "Neuquén" });
  await page.getByRole("button", { name: "Evento siguiente" }).click();
  await expect(timeline).toHaveAttribute("aria-valuetext", /06:00/);
  await page.getByRole("button", { name: /Int\. 243/ }).click();
  await expect(departures).not.toContainText("Especial nocturno");
  await expect(departures).toContainText("Salida hacia San Martín");
  const details = page.locator(".rt-vehicle-detail");
  await expect(details).toContainText("Comprometida hasta");
  await expect(details).toContainText("14:00");
  await expect(details.getByRole("link", { name: "Salida hacia San Martín" })).toHaveAttribute("href", `/admin/viajes-especiales/${opportunityId}`);
  await expect(details).toContainText("Revisar traslado");
  const nextCommitment = details.getByRole("link", { name: /Neuquén.*Junín/ });
  await expect(nextCommitment).toHaveAttribute("href", `/admin/salidas-del-dia?date=2032-05-04&salida=${scheduleId}#${encodeURIComponent(`ruta-${routeId}-${local("2032-05-04T10:00").toISOString()}`)}`);
  await page.getByRole("button", { name: "Evento anterior" }).click();
  await expect(timeline).toHaveAttribute("aria-valuetext", /22:00/);
  await page.getByRole("button", { name: "Evento siguiente" }).click();
  await page.getByRole("link", { name: "Día", exact: true }).click();
  await expect(page).toHaveURL(/date=2032-04-24/);
  await page.getByRole("link", { name: "Mapa de recorridos" }).click();
  // El cierre del día sigue ofreciendo la salida de las 16:00.
  await page.getByRole("button", { name: "Cierre del día" }).click();
  await expect(departures).toContainText("16:00");
  const trigger = departures.getByRole("button", { name: /Asignar nave y chofer/ });
  const modal = page.getByRole("dialog", { name: "Salida hacia San Martín" });
  await trigger.click();
  await modal.getByRole("searchbox", { name: /^Nave para/ }).fill("243");
  await modal.getByRole("radio", { name: /Minibús del mapa/ }).check();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(departures).toContainText("Sin nave asignada");
  await trigger.click();
  await expect(modal.getByRole("button", { name: "Guardar asignación" })).toBeDisabled();
  await modal.getByRole("radio", { name: /Minibús del mapa.*Libre/ }).check();
  await modal.getByRole("searchbox", { name: /^Chofer para/ }).fill("Chofer del mapa");
  await modal.getByRole("radio", { name: /Chofer del mapa/ }).check();
  await modal.getByRole("button", { name: "Guardar asignación" }).click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Nave sumada al viaje" })).toBeVisible();
  await expect(page).toHaveURL(/vista=mapa/);
  await expect(page.getByLabel("Hora", { exact: true })).toHaveValue("23:59");
  await expect(departures).toContainText("Chofer del mapa");
  await page.reload();
  await expect(departures).toContainText("Chofer del mapa");
  expect(await db.specialTripAssignment.findFirst({ where: { tripId: opportunityId } })).toMatchObject({
    vehicleId, driverId, startsAt: local("2032-04-24T16:00"), endsAt: local("2032-04-24T21:00")
  });
  const panel = page.getByRole("complementary", { name: "Detalle de la flota" });
  await fleetToggle.click();
  await page.getByLabel("Localidad", { exact: true }).selectOption({ label: "San Martín de los Andes" });
  await expect(panel.getByRole("button", { name: /Int\. 243/ })).toBeVisible();
  await expect(panel.getByRole("link", { name: "Salida hacia San Martín" })).toHaveCount(0);
  await page.getByRole("button", { name: "Semana siguiente" }).click();
  await expect(page.getByLabel("Ir a fecha")).toHaveValue("01/05/2032");
  await expect(page.getByLabel("Localidad", { exact: true }).locator("option:checked")).toHaveText("San Martín de los Andes");
  await expect(panel.getByRole("button", { name: /Int\. 243/ })).toBeVisible();
});

test("cada asignación del mapa llega al servicio elegido", async ({ page }) => {
  const admin = `admin-${email}`;
  const day = "2032-05-04";
  const serviceDate = new Date(day);
  const flight = await db.flight.create({ data: { number: `PM${token.slice(0, 6)}`, origin: "Aeroparque", scheduledAt: local(day + "T17:00") } });
  const passenger = await db.passenger.create({ data: { firstName: "Mapa", lastName: "Prueba", email, phone: "", documentType: "", documentId: "" } });
  const reservations = { passengerId: passenger.id, status: "CONFIRMED", totalCents: 1000 };
  const chapelco = await db.travelRoute.create({ data: { slug: `cerro-${token}`, from: "SMA", to: "Chapelco", via: "", durationMin: 40,
    priceCents: 1000, category: "Regular", description: "", stops: [], bookingMode: "CHAPELCO", specialType: "CHAPELCO" } });
  const vans: string[] = [];
  try {
    await db.user.create({ data: { email: admin, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
    for (const kind of ["privado", "compartido", "cerro", "ruta"]) {
      const vehicle = await db.vehicle.create({ data: { name: `Combi ${kind}`,
        seats: { create: Array.from({ length: 12 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
      vans.push(vehicle.id);
    }
    for (const kind of ["privado", "compartido"]) {
      await db.reservation.create({ data: { ...reservations, code: token + kind, shortCode: token + kind, bookingMode: "AIRPORT",
        airportDetails: { create: { flightId: flight.id, serviceDate, flightNumber: flight.number, direction: "ARRIVAL",
          isPrivate: kind === "privado", privateStops: [{ destination: "Junín", passengers: 1 }] } } } });
    }
    await db.reservation.create({ data: { ...reservations, code: token + "cerro", shortCode: token + "cerro", routeId: chapelco.id, bookingMode: "CHAPELCO",
      chapelcoDetails: { create: { serviceDate, ascentSlot: "08:30", pickupName: "Hotel", pickupAddress: "Centro", pickupLatitude: -40.1, pickupLongitude: -71.3 } } } });
    await page.route("https://tile.openstreetmap.org/**", route => route.abort());
    expect((await page.request.post("/api/v1/auth/login", { data: { email: admin, password } })).status()).toBe(200);
    await db.schedule.update({ where: { id: scheduleId }, data: { vehicleId: null } });
    await page.goto(`/admin/salidas-del-dia?date=${day}&vista=mes`);
    const calendarDay = page.locator(`.monthly-calendar [data-date="${day}"]`);
    await calendarDay.getByRole("link", { name: /Aeropuerto.*PM/ }).click();
    await expect(page.getByRole("dialog")).toContainText("Editar vuelo");
    const monthSale = page.getByRole("dialog").getByRole("link", { name: /Nueva reserva para/ });
    await expect(monthSale).toBeVisible();
    const monthHref = await monthSale.getAttribute("href");
    await page.keyboard.press("Escape");
    await page.getByRole("navigation", { name: "Filtrar por servicio" }).getByRole("link", { name: /Chapelco/ }).click();
    await expect(calendarDay.getByRole("link", { name: /Aeropuerto.*PM/ })).toHaveCount(0);
    await calendarDay.getByRole("link", { name: /Chapelco.*traslado/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Asignar nave y chofer/ }).click();
    await expect(page.getByRole("dialog").getByRole("searchbox", { name: /^Nave para/ })).toBeVisible();
    await page.goto(`/admin/salidas-del-dia?date=${day}&vista=mapa&hora=13%3A44`);
    const panel = page.getByRole("complementary", { name: "Salidas del día", exact: true });
    const preview = page.locator("path.rt-route-preview[stroke-width='6']");
    const routeLink = panel.getByRole("link", { name: /Neuquén.*Junín/ });
    await routeLink.hover();
    await expect(preview).toBeVisible();
    const surface = page.getByLabel("Mapa de recorridos programados");
    const mapWidth = await surface.evaluate(map => map.clientWidth);
    const renderedWidth = await preview.evaluate(path => (path as SVGPathElement).ownerSVGElement!.getBoundingClientRect().width);
    expect(renderedWidth).toBeGreaterThanOrEqual(mapWidth);
    await expect(preview).toHaveCSS("stroke", await routeLink.evaluate(link => getComputedStyle(link).color));
    const routeShape = await preview.getAttribute("d");
    expect(routeShape).toBeTruthy();
    await panel.getByRole("link", { name: "Ascenso a Chapelco" }).hover();
    await expect(preview).toHaveCount(1);
    await expect(preview).not.toHaveAttribute("d", routeShape!);
    await panel.getByRole("heading").hover();
    await expect(page.locator(".rt-route-preview")).toHaveCount(0);
    const assign = async (title: RegExp, vehicleName: string, withDriver: boolean) => {
      const row = panel.getByRole("listitem").filter({ has: page.getByRole("link", { name: title }) });
      await row.getByRole("button", { name: "Asignar nave y chofer" }).click();
      const modal = page.getByRole("dialog", { name: title });
      await modal.getByRole("searchbox", { name: /^Nave para/ }).fill(vehicleName);
      await modal.getByRole("radio", { name: new RegExp(vehicleName) }).check();
      if (withDriver) await modal.getByRole("radio", { name: /Chofer del mapa/ }).check();
      await modal.getByRole("button", { name: "Guardar asignación" }).click();
      await expect(modal).toHaveCount(0);
      await expect(row.locator("small").first()).toContainText(withDriver ? "Chofer del mapa" : "Sin chofer");
      await expect(page.getByLabel("Hora", { exact: true })).toHaveValue("13:44");
    };
    await assign(/Traslado privado/, "Combi privado", true);
    await assign(/Traslado ·/, "Combi compartido", false);
    await assign(/Ascenso a Chapelco/, "Combi cerro", true);
    await assign(/Neuquén.*Junín/, "Combi ruta", true);
    const airport = await db.airportVehicleAssignment.findMany({ where: { flightId: flight.id }, include: { privateReservation: true } });
    expect(airport).toHaveLength(2);
    expect(airport.find(a => a.vehicleId === vans[0])).toMatchObject({ privateReservation: { code: token + "privado" }, driverId });
    expect(airport.find(a => a.vehicleId === vans[1])).toMatchObject({ privateReservationId: null, driverId: null });
    expect(await db.chapelcoRun.findFirst({ where: { operationDay: { routeId: chapelco.id } }, include: { vehicleDuty: true } }))
      .toMatchObject({ ascentSlot: "08:30", vehicleDuty: { vehicleId: vans[2], driverId } });
    expect(await db.schedule.findFirst({ where: { routeId } })).toMatchObject({ vehicleId: vans[3], driverId });

    await page.goto(`/admin/salidas-del-dia?date=${day}`);
    const flightRow = page.locator(`#vuelo-${flight.id}`);
    const plus = flightRow.getByRole("link", { name: /Nueva reserva para/ });
    await expect(plus).toHaveCount(1);
    await expect(plus).toBeVisible();
    expect(await plus.getAttribute("href")).toBe(monthHref);
    const query = new URL(await plus.getAttribute("href") as string, page.url()).searchParams;
    expect(Object.fromEntries(query)).toMatchObject({ servicio: "aeropuerto", date: day, vuelo: flight.id, sentido: flight.direction });
    const removeBox = await flightRow.getByRole("button", { name: /Quitar/ }).last().boundingBox();
    const plusBox = await plus.boundingBox();
    expect(plusBox!.y).toBeGreaterThanOrEqual(removeBox!.y + removeBox!.height);
    expect(Math.abs(plusBox!.x + plusBox!.width / 2 - removeBox!.x - removeBox!.width / 2)).toBeLessThan(5);
    await expect(page.locator('.sd-row[data-area="RUTA"] [data-reservation-plus]')).toHaveAttribute("href", new RegExp("salida=" + scheduleId));
  } finally {
    await db.schedule.updateMany({ where: { routeId }, data: { vehicleId, driverId: null } });
    await db.reservation.deleteMany({ where: { passengerId: passenger.id } });
    await db.flight.delete({ where: { id: flight.id } });
    await db.travelRoute.delete({ where: { id: chapelco.id } });
    await db.vehicle.deleteMany({ where: { id: { in: vans } } });
    await db.passenger.delete({ where: { id: passenger.id } });
    await db.user.deleteMany({ where: { email: admin } });
  }
});

test("Secretaría ve todas las salidas juntas y el mapa enlaza a la salida elegida", async ({ page }) => {
  const serviceDate = "2032-05-04";
  await db.schedule.createMany({ data: Array.from({ length: 6 }, (_, index) => ({
    routeId, departureAt: local(`${serviceDate}T0${index + 1}:00`), arrivalAt: local(`${serviceDate}T0${index + 1}:45`)
  })) });
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  await page.goto(`/admin/salidas-del-dia?date=${serviceDate}&vista=mapa&hora=09:00`);
  const panel = page.getByRole("complementary", { name: "Detalle de la flota" });
  await page.locator("summary").filter({ hasText: /^Detalle de la flota$/ }).click();
  await panel.getByLabel("Localidad", { exact: true }).selectOption({ label: "Junín de los Andes" });
  const arrivals = panel.locator("details").filter({ has: page.locator("summary", { hasText: "Próximas llegadas" }) });
  await arrivals.getByRole("link", { name: /Neuquén.*Junín/ }).click();
  await expect(page).toHaveURL(new RegExp(`salida=${scheduleId}#`));
  const fragment = decodeURIComponent(new URL(page.url()).hash.slice(1));
  const targeted = page.locator(".sd-list li").and(page.locator(`[id="${fragment}"]`));
  await expect(targeted).toBeVisible();
  await expect(targeted).toBeInViewport();
  await expect(targeted).toContainText("10:00");
  await expect(targeted).toContainText("Minibús del mapa");
  await expect(page.locator(".sd-list .sd-row")).toHaveCount(7);
  await expect(page.locator(".pagination")).toHaveCount(0);
  await page.goto(`/admin/salidas-del-dia?date=${serviceDate}&ppage=2&programadas=1`);
  await page.getByRole("link", { name: "Mapa de recorridos" }).click();
  await page.getByRole("link", { name: "Día", exact: true }).click();
  await expect(page.locator(".sd-list .sd-row")).toHaveCount(7);
  await expect(page.locator(".pagination")).toHaveCount(0);
});

test("un destino marcado en un especial se proyecta al llegar y pierde el pin al editar sólo el texto", async ({ page }) => {
  const day = "2032-11-09";
  const origin = "Punto de encuentro junto al lago";
  const destination = "Parador de prueba junto al río";
  const renamed = "Nuevo parador pendiente de ubicación";
  const coordinates = [-38.9722, -68.0844];
  const mapUrl = `/admin/salidas-del-dia?date=${day}&vista=mapa&hora=16:00`;
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);

  await page.goto(`/admin/viajes-especiales/nuevo?fecha=${day}`);
  await page.getByLabel(/Cliente o grupo/).fill(clientWithPin);
  await page.getByRole("combobox", { name: "Desde", exact: true }).fill(origin);
  const originPicker = page.getByRole("region", { name: "Ubicación del origen" });
  await expect(originPicker.getByText("Tocá el mapa para marcar el punto exacto.")).toBeVisible();
  await originPicker.getByRole("region", { name: "Mapa del punto del traslado" }).click({ position: { x: 130, y: 90 } });
  await expect(originPicker.getByText(/Punto elegido/)).toBeVisible();
  await originPicker.getByText("Ingresar coordenadas", { exact: true }).click();
  const originCoordinates = [
    Number(await originPicker.getByLabel("Latitud", { exact: true }).inputValue()),
    Number(await originPicker.getByLabel("Longitud", { exact: true }).inputValue())
  ];
  await originPicker.getByRole("button", { name: "Listo" }).click();
  await expect(originPicker).not.toBeVisible();
  await page.getByRole("combobox", { name: "Hacia", exact: true }).fill(destination);
  const picker = page.getByRole("region", { name: "Ubicación del destino" });
  await picker.getByText("Ingresar coordenadas", { exact: true }).click();
  await picker.getByLabel("Latitud", { exact: true }).fill(String(coordinates[0]));
  await picker.getByLabel("Longitud", { exact: true }).fill(String(coordinates[1]));
  await picker.getByRole("button", { name: "Listo" }).click();
  await expect(picker).not.toBeVisible();

  await page.getByText("Recorridos, horarios y otras opciones", { exact: true }).click();
  await page.getByRole("textbox", { name: "Salida", exact: true }).fill(day + "T09:00");
  await page.getByLabel("Llegada", { exact: true }).fill(`${day}T15:00`);
  await page.getByRole("button", { name: "Guardar viaje", exact: true }).click();
  await expect(page.getByRole("link", { name: "Editar viaje", exact: true })).toBeVisible();
  const trip = await db.specialTrip.findFirstOrThrow({ where: { client: clientWithPin }, select: { id: true, legs: true } });
  expect(trip.legs).toMatchObject([{ origin, originPoint: originCoordinates, destination, destinationPoint: coordinates }]);

  await page.goto(mapUrl);
  const pin = page.getByRole("button", { name: `${destination} · Llegada sin nave asignada`, exact: true });
  await expect(pin).toBeVisible();
  await pin.click();
  const panel = page.getByRole("complementary", { name: "Detalle de la flota" });
  await panel.getByRole("link", { name: clientWithPin, exact: true }).click();
  await page.getByRole("link", { name: "Editar viaje", exact: true }).click();
  await expect(page.getByRole("button", { name: "Editar ubicación del origen", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Editar ubicación del destino", exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Hacia", exact: true }).fill(renamed);
  await expect(page.getByRole("region", { name: "Ubicación del destino", exact: true })).toBeVisible();
  await expect(page.locator(".leaflet-marker-icon")).toHaveCount(0);
  await page.getByRole("button", { name: "Guardar viaje", exact: true }).click();
  await expect(page.getByRole("link", { name: "Editar viaje", exact: true })).toBeVisible();
  const updated = await db.specialTrip.findUniqueOrThrow({ where: { id: trip.id }, select: { legs: true } });
  expect(updated.legs).toMatchObject([{ origin, originPoint: originCoordinates, destination: renamed }]);
  expect(updated.legs).not.toMatchObject([{ destinationPoint: coordinates }]);

  await page.goto(mapUrl);
  await expect(page.getByRole("button", { name: "Ver todo el mapa" })).toBeVisible();
  await page.locator("summary").filter({ hasText: /^Detalle de la flota$/ }).click();
  await page.getByLabel("Localidad", { exact: true }).selectOption({ label: renamed });
  await page.getByText(/Recorridos con datos pendientes/).click();
  const incomplete = page.locator(".rt-incomplete li").filter({ has: page.getByRole("link", { name: clientWithPin, exact: true }) });
  await expect(incomplete).toContainText("Ubicación por completar");
  await expect(pin).toHaveCount(0);
  await expect(page.getByRole("button", { name: `${renamed} · Llegada sin nave asignada`, exact: true })).toHaveCount(0);
});

test("Secretaría elige sugerencias regionales en Desde y Hacia y conserva los puntos en el mapa", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const day = "2032-11-11";
  const mapUrl = `/admin/salidas-del-dia?date=${day}&vista=mapa&hora=16:00`;
  const origin = { label: "Terminal de Ómnibus, Zapala, Neuquén", point: [-38.903, -70.064] };
  const destination = { label: "Muelle de prueba, Villa Pehuenia, Neuquén", point: [-38.879, -71.181] };
  const renamed = "Punto de partida a confirmar";
  const alternate = { label: "Muelle del lago, Villa Pehuenia, Neuquén", point: [-38.887, -71.166] };
  const matchesByQuery = new Map([["Terminal Zapala", [origin]], ["Muelle", [alternate, destination]]]);

  await page.route("**/api/v1/airport/address", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.fallback();
    const body = request.postDataJSON();
    if (body.kind !== "suggestions") return route.fallback();
    expect(body.scope).toBe("private");
    const places = matchesByQuery.get(body.address) ?? [];
    const matches = places.map((place) => ({ ...place, source: "photon", precision: "exact", approximate: false }));
    await route.fulfill({ json: { matches } });
  });
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  await page.goto("/admin/viajes-especiales/nuevo");
  const departure = page.getByRole("textbox", { name: "Salida", exact: true });
  await expect(departure).toHaveValue("");
  await page.getByLabel(/Cliente o grupo/).fill(clientWithSuggestions);

  const fromField = page.getByRole("combobox", { name: "Desde", exact: true });
  const toField = page.getByRole("combobox", { name: "Hacia", exact: true });
  const suggestions = page.getByRole("listbox", { name: "Sugerencias de lugares" });
  await fromField.fill("Berlín");
  await expect(page.getByText(/Sin coincidencias/)).toBeVisible();
  await fromField.fill("Terminal Zapala");
  await expect(suggestions.getByRole("option", { name: origin.label, exact: true })).toBeVisible();
  await fromField.press("ArrowDown");
  await fromField.press("Enter");
  await expect(fromField).toHaveValue(origin.label);
  await toField.evaluate((field) => field.scrollIntoView({ block: "center" }));
  await toField.fill("Muelle");
  const lastOption = suggestions.getByRole("option", { name: destination.label, exact: true });
  await expect(suggestions.getByRole("option")).toHaveCount(2);
  await expect(lastOption).toBeInViewport({ ratio: 0.95 });
  await lastOption.click();
  await expect(toField).toHaveValue(destination.label);

  const save = page.getByRole("button", { name: "Guardar viaje", exact: true });
  await save.click();
  await expect(departure).toBeFocused();
  await departure.fill(day);
  await save.click();
  await expect(departure).toBeFocused();
  await departure.fill(day + "T09:35");
  await page.getByText("Recorridos, horarios y otras opciones", { exact: true }).click();
  await page.getByLabel("Llegada", { exact: true }).fill(`${day}T15:00`);
  await page.getByRole("button", { name: "Guardar viaje", exact: true }).click();
  const editTrip = page.getByRole("link", { name: "Editar viaje", exact: true });
  await expect(editTrip).toBeVisible();
  const trip = await db.specialTrip.findFirstOrThrow({ where: { client: clientWithSuggestions }, select: { id: true, legs: true } });
  expect(trip.legs).toMatchObject([{
    origin: origin.label, originPoint: origin.point, destination: destination.label, destinationPoint: destination.point,
    departure: `${day}T09:35`
  }]);

  await page.goto(`/admin/salidas-del-dia?date=${day}`);
  await expect(page.locator(`[id="especial-${trip.id}"] .sd-time`)).toContainText("09:35");
  await page.goto(`/admin/viajes-especiales/dia?fecha=${day}`);
  await expect(page.getByRole("row").filter({ hasText: clientWithSuggestions })).toContainText("Sale 09:35");

  await page.goto(mapUrl);
  const originPin = page.getByRole("button", { name: origin.label, exact: true });
  const destinationPin = page.getByRole("button", { name: `${destination.label} · Llegada sin nave asignada`, exact: true });
  await expect(originPin).toBeVisible();
  await expect(destinationPin).toBeVisible();
  const panel = page.getByRole("complementary", { name: "Detalle de la flota" });
  await page.locator("summary").filter({ hasText: /^Detalle de la flota$/ }).click();
  await panel.getByLabel("Localidad", { exact: true }).selectOption({ label: destination.label });
  await panel.getByRole("link", { name: clientWithSuggestions, exact: true }).click();
  await editTrip.click();
  await expect(fromField).toHaveValue(origin.label);
  await expect(toField).toHaveValue(destination.label);
  await fromField.fill(renamed);
  await expect(page.getByRole("region", { name: "Ubicación del origen", exact: true })).toBeVisible();
  await expect(page.locator(".leaflet-marker-icon")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Editar ubicación del destino", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Guardar viaje", exact: true }).click();
  await expect(editTrip).toBeVisible();
  const updated = await db.specialTrip.findUniqueOrThrow({ where: { id: trip.id }, select: { legs: true } });
  expect(updated.legs).toMatchObject([{
    origin: renamed, originPoint: null, destination: destination.label, destinationPoint: destination.point
  }]);

  await page.goto(mapUrl);
  await expect(destinationPin).toBeVisible();
  await expect(originPin).toHaveCount(0);
  await expect(page.getByRole("button", { name: renamed, exact: true })).toHaveCount(0);
});

test("la rueda lateral recorre horas y carga más días con sus salidas", async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", route => route.abort());
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  await page.goto("/admin/salidas-del-dia?date=2032-04-27&vista=mapa&hora=11%3A27");
  const rail = page.getByRole("region", { name: "Navegación horizontal por días y horas" });
  const days = rail.locator(".rt-days button");
  const date = page.getByLabel("Ir a fecha");
  const time = page.getByLabel("Hora", { exact: true });
  const slider = rail.getByRole("slider");
  const departures = page.getByRole("complementary", { name: "Salidas del día", exact: true });

  await expect(days).toHaveCount(7);
  await page.getByRole("button", { name: "Rutas", exact: true }).click();
  await rail.hover();
  const weekWidth = await rail.evaluate(node => node.scrollWidth);
  await page.mouse.wheel(40, 0);
  await expect(time).not.toHaveValue("11:27");
  await page.mouse.wheel(-40, 0);
  await expect(time).toHaveValue("11:27");

  // Un solo gesto atraviesa el extremo incluso cuando la semana todavía se está cargando.
  await page.mouse.wheel(weekWidth, 0);
  await expect(date).toHaveValue("04/05/2032");
  await expect(time).toHaveValue("11:27");
  await expect(days).toHaveCount(14);
  await expect(departures.locator(`a[href*="salida=${scheduleId}#"]`)).toHaveText("Neuquén → Junín de los Andes");
  await expect(page).toHaveURL(/date=2032-05-04.*hora=11%3A27/);
  await expect(page.getByRole("button", { name: "Rutas", exact: true })).toHaveAttribute("aria-pressed", "true");

  // Recorrer la barra nativa también agrega fechas, sin desplazar lo que se estaba mirando.
  const right = await rail.evaluate(node => { node.scrollLeft = node.scrollWidth; return node.scrollLeft; });
  await expect(days).toHaveCount(21);
  await expect.poll(() => rail.evaluate(node => node.scrollLeft)).toBe(right);
  await expect(date).toHaveValue("04/05/2032");
  await rail.hover();
  await page.mouse.wheel(-weekWidth, 0);
  await expect(date).toHaveValue("27/04/2032");
  await expect(slider).toHaveAttribute("aria-valuetext", /11:27/);
});

test("Salidas del día abre en Día y permite recorrer el mes", async ({ page }) => {
  const path = "/admin/salidas-del-dia";
  const dataPath = path + "/detalle?date=2032-04-19&key=vuelo-1";
  expect((await page.request.get(dataPath, { maxRedirects: 0 })).ok()).toBe(false);
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  await page.goto(path + "?date=2032-04-24");
  const tabs = page.getByRole("navigation", { name: "Vista", exact: true });
  await expect(tabs.getByRole("link", { name: "Día" })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link")).toHaveText(["Día", "Mes"]);
  await tabs.getByRole("link", { name: "Mes", exact: true }).click();
  await expect(tabs.getByRole("link", { name: "Mes", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".monthly-calendar [data-date]")).toHaveCount(30);
  const saturday = page.locator('.monthly-calendar [data-date="2032-04-24"]');
  await saturday.getByRole("link", { name: /Viaje especial.*Especial nocturno/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Especial nocturno");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Mes siguiente" }).click();
  const departureDay = page.locator('.monthly-calendar [data-date="2032-05-04"]');
  await departureDay.getByRole("link", { name: /Ruta.*Neuquén/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Hoja del chofer");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await departureDay.getByRole("link", { name: /Ver el día completo/ }).click();
  await expect(tabs.getByRole("link", { name: "Día" })).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#salidas")).toContainText("Neuquén");
  await expect(page.getByRole("link", { name: "Mapa de recorridos" })).toHaveAttribute("href", /date=2032-05-04/);
});

test("agenda de ruta conserva la salida entre listado y mes", async ({ page }) => {
  const admin = `agenda-${email}`;
  await db.user.create({ data: { email: admin, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  try {
    expect((await page.request.post("/api/v1/auth/login", { data: { email: admin, password } })).status()).toBe(200);
    const base = `/admin/rutas/${routeId}/salidas`;
    await page.goto(`${base}?vista=lista&month=2032-05`);
    const row = page.locator('article[data-date="2032-05-04"]');
    await expect(row.getByRole("link", { name: /Ver salida/ })).toHaveAttribute("href", `${base}/${scheduleId}`);
    await page.getByRole("navigation", { name: "Vista", exact: true }).getByText("Mes").click();
    await page.locator('.monthly-calendar [data-date="2032-05-04"]').getByRole("link", { name: /10:00/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Reservas y naves")).toHaveAttribute("href", `${base}/${scheduleId}`);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.monthly-calendar [data-date="2032-05-05"] a').first().click();
    await expect(dialog.getByText("Agregar salida")).toHaveAttribute("href", `${base}/nueva?date=2032-05-05`);
    await page.keyboard.press("Escape");
    await page.getByRole("navigation", { name: "Vista", exact: true }).getByText("Listado").click();
    await expect(row).toBeVisible();
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  } finally {
    await db.user.deleteMany({ where: { email: admin } });
  }
});
