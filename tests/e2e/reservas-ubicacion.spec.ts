import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
  throw new Error("Las pruebas de ubicaciones requieren una base local aislada.");
}
const db = new PrismaClient({ datasourceUrl: url });
const id = randomUUID();
const day = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
const email = `mapa-${id}@example.com`;
const password = `Mapa-${id}`;
const routeData = { via: "Directo", durationMin: 60, priceCents: 3000000, category: "Argentina", description: "Reserva de prueba", stops: [] };
let excursionId: string;
let scheduleId: string;

test.beforeAll(async () => {
  await db.ticketSeries.upsert({ where: { series: "W" }, update: {}, create: { series: "W" } });
  await db.user.create({ data: { role: "SECRETARY", email, passwordHash: await bcrypt.hash(password, 4), name: "Prueba mapa", isActive: true } });
  const excursion = await db.excursion.create({ data: { name: "Lagos", description: "Prueba de mapa", duration: "1 hora" } });
  excursionId = excursion.id;
  const route = await db.travelRoute.create({ data: { ...routeData, slug: `linea-${id}`, from: "San Martín de los Andes", to: "Villa Traful" } });
  const vehicle = await db.vehicle.create({ data: { name: "Combi del mapa", seats: { create: [{ number: "1", row: 1, column: 1 }] } } });
  const schedule = await db.schedule.create({ data: { vehicleId: vehicle.id, routeId: route.id, departureAt: new Date(day+"T12:00:00Z"), arrivalAt: new Date(day+"T14:00:00Z") } });
  scheduleId = schedule.id;
  await db.travelRoute.create({ data: { ...routeData, slug: `cerro-${id}`, from: "San Martín de los Andes", to: "Cerro Chapelco", bookingMode: "CHAPELCO",
    serviceStartDate: new Date(Date.now()-86400000), serviceEndDate: new Date(Date.now()+30*86400000) } });
});
test.afterAll(() => db.$disconnect());

async function login(page: Page) {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
}

test("línea permite elegir sólo una parada del tramo, calcula su tarifa y la conserva", async ({ page }) => {
  await login(page);
  await page.goto(`/admin/reservas/nueva?desde=San+Martín+de+los+Andes&hacia=Villa+Traful&date=${day}`);
  const recorrido = page.getByRole("region", { name: "Recorrido y servicio" });
  await expect(recorrido.getByRole("button", { name: "Ubicar en el mapa" })).toHaveCount(0);
  const hacia = recorrido.getByRole("button", { name: "Hacia", exact: true });
  await hacia.click();
  const buscador = recorrido.getByRole("combobox", { name: "Buscar destino" });
  await buscador.fill("Lugar fuera del catálogo");
  await buscador.press("Enter");
  await expect(recorrido.getByRole("option")).toHaveCount(0);
  await expect(hacia).toContainText("Villa Traful");
  await buscador.fill("Río Hermoso");
  await recorrido.getByRole("option", { name: /Río Hermoso/ }).click();
  await expect(hacia).toContainText("Río Hermoso");
  await recorrido.locator(".trip-search-flight").first().click();
  await page.locator('[name="firstName"]').fill("Ana");
  await page.locator('[name="lastName"]').fill("Pérez");
  await page.getByLabel("Codigo de pais").selectOption("+54");
  await page.getByLabel("Telefono").fill("9 294 400 0000");
  await page.getByRole("button", { name: "Crear reserva", exact: true }).click();
  await expect.poll(async () => page.url().includes("/reservas/ARC-") ? "Guardada" : (await page.locator("#alta-resumen").allTextContents()).join(" ")).toBe("Guardada");
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  await expect(page.getByRole("link", { name: "Río Hermoso", exact: true })).toHaveAttribute("href",
    "https://www.openstreetmap.org/?mlat=-40.31613&mlon=-71.38158#map=17/-40.31613/-71.38158");
  const booking = await db.reservation.findUniqueOrThrow({ where: { code: page.url().split("/").pop()! } });
  expect(booking).toMatchObject({ scheduleId, dropoffStop: "Río Hermoso", totalCents: 900000 });
});

test("excursiones guarda la sugerencia y el marcador manual y los abre desde la planilla", async ({ page }) => {
  await login(page);
  await page.goto(`/admin/excursiones/ventas/nueva?excursion=${excursionId}&date=${day}`);
  await page.getByRole("combobox", { name: "Desde" }).fill("Neuquén");
  await page.getByRole("option", { name: "Neuquén", exact: true }).click();
  await page.getByRole("button", { name: "Ubicar el destino en el mapa" }).click();
  const dialog = page.getByRole("dialog", { name: "Ubicación del destino" });
  await dialog.getByRole("combobox", { name: "Buscar lugar o dirección" }).fill("Puerta del museo");
  await dialog.getByText("Ingresar coordenadas").click();
  await dialog.getByLabel("Latitud").fill("-38.9523");
  await dialog.getByLabel("Longitud").fill("-68.059");
  await dialog.getByRole("button", { name: "Confirmar ubicación" }).click();
  for (const [name, value] of Object.entries({ firstName: "Luz", lastName: "Pérez", phone: "+5492944123456", documentId: "30111222", total: "15000" })) {
    await page.locator(`[name="${name}"]`).fill(value);
  }
  await page.getByRole("button", { name: "Registrar venta" }).click();
  await expect(page).toHaveURL(/excursiones\/planilla/);
  await page.reload();
  const booking = await db.excursionBooking.findFirstOrThrow({ where: { excursionId } });
  const row = page.getByRole("row").filter({ has: page.getByText(booking.shortCode, { exact: true }) });
  await expect(row.getByRole("link", { name: "Neuquén", exact: true })).toHaveAttribute("href",
    "https://www.openstreetmap.org/?mlat=-38.95&mlon=-68.067#map=17/-38.95/-68.067");
  await expect(row.getByRole("link", { name: "Puerta del museo", exact: true })).toHaveAttribute("href",
    "https://www.openstreetmap.org/?mlat=-38.9523&mlon=-68.059#map=17/-38.9523/-68.059");
  expect(booking.locations).toEqual({ origin: { name: "Neuquén", point: [-38.95, -68.067] }, destination: { name: "Puerta del museo", point: [-38.9523, -68.059] } });
});

test("Chapelco descarta el punto al cambiar el texto y guarda el hotel elegido", async ({ page }) => {
  test.skip(process.env.PUBLIC_BOOKING_ENABLED !== "true", "El checkout público está deshabilitado.");
  await page.route("https://tile.openstreetmap.org/**", route => route.abort());
  await page.route("**/api/v1/airport/address", async route => {
    const query = route.request().postDataJSON();
    expect(query.scope).toBe("shared");
    await route.fulfill({ json: { matches: [{ source: "locationiq", label: "Hotel de prueba, San Martín", point: [-40.15, -71.35], approximate: false, precision: "exact" }] } });
  });
  await page.goto(`/reservar/cerro-${id}`);
  await page.getByLabel("Nombre", { exact: true }).fill("Rosa");
  await page.getByLabel("Apellido", { exact: true }).fill("Ríos");
  await page.getByLabel("Email").fill("rosa@example.com");
  await page.getByLabel("Telefono").fill("2944123456");
  await page.getByLabel("Documento", { exact: true }).fill("32111222");
  await page.getByLabel("Hotel o lugar").fill("Hotel de prueba");
  const address = page.getByRole("combobox", { name: "Dirección de búsqueda" });
  await address.fill("Hotel");
  await page.getByRole("option", { name: /Hotel de prueba/ }).click();
  await address.fill("Hotel nuevo");
  await page.getByRole("button", { name: "Confirmar reserva" }).click();
  await expect(page.getByText("Elegí una dirección de la lista o marcá el punto en el mapa.").first()).toBeVisible();
  await address.fill("Hotel de prueba");
  await page.getByRole("button", { name: "Ubicar el punto de búsqueda en el mapa" }).click();
  const dialog = page.getByRole("dialog", { name: "Ubicación del punto de búsqueda" });
  await expect(dialog.getByRole("combobox", { name: "Buscar lugar o dirección" })).toHaveValue("Hotel de prueba");
  await dialog.getByRole("option", { name: /Hotel de prueba/ }).click();
  await dialog.getByRole("button", { name: "Confirmar ubicación" }).click();
  await page.getByRole("button", { name: "Confirmar reserva" }).click();
  await expect(page).toHaveURL(/\/reservas\/ARC-/);
  await page.reload();
  const mapUrl = "https://www.openstreetmap.org/?mlat=-40.15&mlon=-71.35#map=17/-40.15/-71.35";
  await expect(page.getByRole("link", { name: "Ver punto en el mapa" })).toHaveAttribute("href", mapUrl);
  await login(page);
  await page.goto(`/admin${new URL(page.url()).pathname}`);
  await page.getByText("Ver mapa", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Abrir en OpenStreetMap" })).toHaveAttribute("href", mapUrl);
  const preview = page.getByRole("region", { name: "Ubicación de la dirección en OpenStreetMap" });
  await expect(preview.getByTitle("Ubicación de la dirección")).toBeVisible();
  await preview.hover();
  const zoomedTiles = page.waitForRequest("https://tile.openstreetmap.org/17/**");
  await page.mouse.wheel(0, -50);
  await zoomedTiles;
});
