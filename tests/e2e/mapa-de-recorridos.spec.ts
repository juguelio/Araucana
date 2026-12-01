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
let vehicleId: string;
let routeId: string;
let scheduleId: string;
let tripId: string;
let opportunityId: string;

test.beforeAll(async () => {
  await db.user.create({ data: { email, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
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
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});

test("Secretaría sigue una llegada nocturna, consulta el hueco en Neuquén y vuelve a la fecha del cursor", async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  await page.goto("/admin/salidas-del-dia?date=2032-04-23");
  await page.getByRole("link", { name: "Mapa de recorridos" }).click();
  const timeline = page.getByRole("slider", { name: "Línea de tiempo de recorridos" });
  await expect(timeline).toBeVisible();
  await expect(page.locator(".sd-map-arrow").first()).toBeVisible();
  await page.getByLabel("Localidad", { exact: true }).selectOption({ label: "Neuquén" });
  await page.getByRole("button", { name: "Evento siguiente" }).click();
  await expect(timeline).toHaveAttribute("aria-valuetext", /06:00/);
  await page.getByRole("button", { name: /Int\. 243/ }).click();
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
  await page.getByRole("link", { name: "Listado", exact: true }).click();
  await expect(page).toHaveURL(/date=2032-04-24/);
  await page.getByRole("link", { name: "Mapa de recorridos" }).click();
  await page.getByLabel("Localidad", { exact: true }).selectOption({ label: "San Martín de los Andes" });
  const panel = page.getByRole("complementary", { name: "Detalle de la flota" });
  await expect(panel.getByRole("link", { name: "Salida hacia San Martín" })).toBeVisible();
  await db.specialTripAssignment.create({ data: { tripId: opportunityId, vehicleId,
    startsAt: local("2032-04-24T16:00"), endsAt: local("2032-04-24T21:00") } });
  await page.reload();
  await page.getByLabel("Localidad", { exact: true }).selectOption({ label: "San Martín de los Andes" });
  await expect(panel.getByRole("button", { name: /Int\. 243/ })).toBeVisible();
  await expect(panel.getByRole("link", { name: "Salida hacia San Martín" })).toHaveCount(0);
  await page.getByRole("button", { name: "Semana siguiente" }).click();
  await expect(page.getByLabel("Ir a fecha")).toHaveValue("2032-05-01");
  await expect(page.getByLabel("Localidad", { exact: true }).locator("option:checked")).toHaveText("San Martín de los Andes");
  await expect(panel.getByRole("button", { name: /Int\. 243/ })).toBeVisible();
});

test("el enlace de Secretaría abre la página de la salida en la programación y conserva el listado al cambiar de pestaña", async ({ page }) => {
  const serviceDate = "2032-05-04";
  // Seis salidas anteriores llenan la primera página de la programación sin pasajeros.
  await db.schedule.createMany({ data: Array.from({ length: 6 }, (_, index) => ({
    routeId, departureAt: local(`${serviceDate}T0${index + 1}:00`), arrivalAt: local(`${serviceDate}T0${index + 1}:45`)
  })) });
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  await page.goto(`/admin/salidas-del-dia?date=${serviceDate}&vista=mapa&hora=09:00`);
  const panel = page.getByRole("complementary", { name: "Detalle de la flota" });
  await panel.getByLabel("Localidad", { exact: true }).selectOption({ label: "Junín de los Andes" });
  const arrivals = panel.locator("details").filter({ has: page.locator("summary", { hasText: "Próximas llegadas" }) });
  await arrivals.getByRole("link", { name: /Neuquén.*Junín/ }).click();
  await expect(page).toHaveURL(new RegExp(`salida=${scheduleId}#`));
  const fragment = decodeURIComponent(new URL(page.url()).hash.slice(1));
  const targeted = page.locator(".sd-programmed li").and(page.locator(`[id="${fragment}"]`));
  await expect(targeted).toBeVisible();
  await expect(targeted).toBeInViewport();
  await expect(targeted).toContainText("10:00");
  await expect(targeted).toContainText("Minibús del mapa");
  await expect(page.locator(".sd-programmed .pagination-actual").first()).toHaveText("2");
  await page.goto(`/admin/salidas-del-dia?date=${serviceDate}&ppage=2&programadas=1`);
  await page.getByRole("link", { name: "Mapa de recorridos" }).click();
  await page.getByRole("link", { name: "Listado", exact: true }).click();
  await expect(page.locator(".sd-programmed .pagination-actual").first()).toHaveText("2");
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
  await page.getByRole("button", { name: "Ubicar el origen en el mapa", exact: true }).click();
  const originPicker = page.getByRole("dialog", { name: "Ubicación del origen" });
  await expect(originPicker.getByText("Tocá el mapa para marcar el punto exacto.")).toBeVisible();
  await originPicker.getByRole("region", { name: "Mapa del punto del traslado" }).click({ position: { x: 130, y: 90 } });
  await expect(originPicker.getByText(/Punto elegido/)).toBeVisible();
  await originPicker.getByText("Ingresar coordenadas", { exact: true }).click();
  const originCoordinates = [
    Number(await originPicker.getByLabel("Latitud", { exact: true }).inputValue()),
    Number(await originPicker.getByLabel("Longitud", { exact: true }).inputValue())
  ];
  await originPicker.getByRole("button", { name: "Confirmar ubicación" }).click();
  await expect(originPicker).not.toBeVisible();
  await page.getByRole("combobox", { name: "Hacia", exact: true }).fill(destination);
  await page.getByRole("button", { name: "Ubicar el destino en el mapa", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Ubicación del destino" });
  await picker.getByText("Ingresar coordenadas", { exact: true }).click();
  await picker.getByLabel("Latitud", { exact: true }).fill(String(coordinates[0]));
  await picker.getByLabel("Longitud", { exact: true }).fill(String(coordinates[1]));
  await picker.getByRole("button", { name: "Confirmar ubicación" }).click();
  await expect(picker).not.toBeVisible();

  await page.getByText("Recorridos, horarios y otras opciones", { exact: true }).click();
  await page.getByLabel("Hora de salida", { exact: true }).fill("09:00");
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
  await expect(page.getByRole("button", { name: "Ubicar el destino en el mapa", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Guardar viaje", exact: true }).click();
  await expect(page.getByRole("link", { name: "Editar viaje", exact: true })).toBeVisible();
  const updated = await db.specialTrip.findUniqueOrThrow({ where: { id: trip.id }, select: { legs: true } });
  expect(updated.legs).toMatchObject([{ origin, originPoint: originCoordinates, destination: renamed }]);
  expect(updated.legs).not.toMatchObject([{ destinationPoint: coordinates }]);

  await page.goto(mapUrl);
  await expect(page.getByRole("button", { name: "Ver todo el mapa" })).toBeVisible();
  await page.getByLabel("Localidad", { exact: true }).selectOption({ label: renamed });
  await page.getByText(/Recorridos con datos pendientes/).click();
  const incomplete = page.locator(".rt-incomplete li").filter({ has: page.getByRole("link", { name: clientWithPin, exact: true }) });
  await expect(incomplete).toContainText("Ubicación por completar");
  await expect(pin).toHaveCount(0);
  await expect(page.getByRole("button", { name: `${renamed} · Llegada sin nave asignada`, exact: true })).toHaveCount(0);
});

test("Secretaría elige sugerencias internacionales en Desde y Hacia y conserva los puntos en el mapa", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const day = "2032-11-11";
  const mapUrl = `/admin/salidas-del-dia?date=${day}&vista=mapa&hora=16:00`;
  const origin = { label: "Berlin Hauptbahnhof, Berlín, Alemania", point: [52.52508, 13.36940] };
  const destination = { label: "Praha hlavní nádraží, Praga, Chequia", point: [50.08303, 14.43530] };
  const renamed = "Punto de partida a confirmar";
  const alternate = { label: "Praha Florenc, Praga, Chequia", point: [50.08936, 14.43908] };
  const matchesByQuery = new Map([["Berl", [origin]], ["Prag", [alternate, destination]]]);

  await page.route("**/api/v1/airport/address", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.fallback();
    const body = request.postDataJSON();
    if (body.kind !== "suggestions") return route.fallback();
    const places = body.scope === "worldwide" ? matchesByQuery.get(body.address) ?? [] : [];
    const matches = places.map((place) => ({ ...place, source: "photon", precision: "exact", approximate: false }));
    await route.fulfill({ json: { matches } });
  });
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  await page.goto("/admin/viajes-especiales/nuevo");
  const departureDay = page.getByLabel("Día de salida", { exact: true });
  const departureTime = page.getByLabel("Hora de salida", { exact: true });
  await expect(departureDay).toHaveValue("");
  await expect(departureTime).toHaveValue("");
  await page.getByLabel(/Cliente o grupo/).fill(clientWithSuggestions);

  const fromField = page.getByRole("combobox", { name: "Desde", exact: true });
  const toField = page.getByRole("combobox", { name: "Hacia", exact: true });
  const suggestions = page.getByRole("listbox", { name: "Sugerencias de lugares" });
  await fromField.fill("Berl");
  await expect(suggestions.getByRole("option", { name: origin.label, exact: true })).toBeVisible();
  await fromField.press("ArrowDown");
  await fromField.press("Enter");
  await expect(fromField).toHaveValue(origin.label);
  await toField.evaluate((field) => field.scrollIntoView({ block: "center" }));
  await toField.fill("Prag");
  const lastOption = suggestions.getByRole("option", { name: destination.label, exact: true });
  await expect(suggestions.getByRole("option")).toHaveCount(2);
  await expect(lastOption).toBeInViewport({ ratio: 0.95 });
  await lastOption.click();
  await expect(toField).toHaveValue(destination.label);

  const save = page.getByRole("button", { name: "Guardar viaje", exact: true });
  await save.click();
  await expect(departureDay).toBeFocused();
  await departureDay.fill(day);
  await save.click();
  await expect(departureTime).toBeFocused();
  await departureTime.fill("09:35");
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
  await panel.getByLabel("Localidad", { exact: true }).selectOption({ label: destination.label });
  await panel.getByRole("link", { name: clientWithSuggestions, exact: true }).click();
  await editTrip.click();
  await expect(fromField).toHaveValue(origin.label);
  await expect(toField).toHaveValue(destination.label);
  await fromField.fill(renamed);
  await expect(page.getByRole("button", { name: "Ubicar el origen en el mapa", exact: true })).toBeVisible();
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
