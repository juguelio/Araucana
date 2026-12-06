import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test, type Page } from "@playwright/test";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Requires isolated local database");
}
const db = new PrismaClient({ datasourceUrl: url });
const run = randomUUID().slice(0, 8);
const email = `creador-airport-${run}@example.com`;
const day = new Date(Date.now() + 16 * 86400000).toISOString().slice(0, 10);
const hotel = "Hotel Paraíso Casa de Montaña";
const numbers = { ARRIVAL: `AR${run}A`.toUpperCase(), DEPARTURE: `AR${run}D`.toUpperCase() };
const directions = ["ARRIVAL", "DEPARTURE"] as const;

test.beforeAll(async () => {
  await db.user.create({ data: { email, passwordHash: await bcrypt.hash(run, 4), role: "ADMIN", isActive: true } });
  for (const direction of directions) {
    const arrives = direction === "ARRIVAL";
    await db.travelRoute.create({ data: {
      slug: `creator-airport-${direction.toLowerCase()}-${run}`, bookingMode: "AIRPORT", specialType: direction,
      from: arrives ? "Aeropuerto Chapelco" : "San Martín de los Andes", to: arrives ? "San Martín de los Andes" : "Aeropuerto Chapelco",
      durationMin: 60, via: "Directo", description: "Prueba local", category: "Aeropuerto", priceCents: 1500000, stops: []
    } });
    await db.flight.create({ data: { number: numbers[direction], direction, origin: "Aeroparque", source: "MANUAL",
      scheduledAt: new Date(`${day}T${arrives ? "10" : "18"}:00:00-03:00`) } });
  }
});
test.beforeEach(async ({ context }) => {
  const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
  const keys = loopback.flatMap(ip => [`acceso-corta:${ip}`, `acceso-hora:${ip}`]);
  await db.rateLimitHit.deleteMany({ where: { key: { in: keys } } });
  const response = await context.request.post("/api/v1/auth/login", { data: { email, password: run } });
  expect(response.status()).toBe(200);
  if (process.env.PLAYWRIGHT_USE_BUILD === "1") {
    const { token } = await response.json();
    await context.addCookies([{ name: "araucana_session", value: token, domain: new URL(response.url()).hostname, path: "/", httpOnly: true }]);
  }
});
test.afterAll(async () => { await db.$disconnect(); });

async function elegirLugar(page: Page, campo: "desde" | "hacia", consulta: string, nombre: string) {
  const header = page.getByRole("region", { name: "Recorrido y servicio" });
  const trigger = header.locator(`[data-campo="${campo}"]`);
  await trigger.click();
  await header.getByRole("combobox").fill(consulta);
  await header.getByRole("option", { name: new RegExp(nombre) }).first().click();
  await expect(trigger).toContainText(nombre);
}

for (const direction of directions) {
  const arrives = direction === "ARRIVAL";
  const pickupName = arrives ? hotel : "Lugar del Sol";
  const pickupAddress = arrives ? "PJE. DEL PARAISO 180" : "Antu Hue 401";
  const point = arrives ? [-40.1509743, -71.3353727] : [-40.1632691, -71.3535194];
  test(`reserva ${arrives ? "desde" : "hacia"} Aeropuerto con el hotel elegido en el creador`, async ({ page }) => {
    // El catálogo y los vuelos de la prueba son locales aunque no haya geocoder externo disponible.
    await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
    await page.goto(`/admin/reservas/nueva?date=${day}`);
    if (arrives) {
      await elegirLugar(page, "desde", "Aeropuerto Chapelco", "Aeropuerto Chapelco");
      await elegirLugar(page, "hacia", "Hotel Paraiso", hotel);
    } else {
      // Se puede conocer el vuelo antes de que el pasajero confirme en qué hotel se aloja.
      await elegirLugar(page, "hacia", "Aeropuerto Chapelco", "Aeropuerto Chapelco");
    }

    await expect(page.getByRole("list", { name: "Pasos de la reserva" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: arrives ? "Llegada a Chapelco" : "Salida desde San Martín" })).toHaveCount(0);
    await page.locator(`[data-campo="${direction}"]`).click();
    await expect(page.locator(".trip-search-flight").filter({ hasText: numbers[arrives ? "DEPARTURE" : "ARRIVAL"] })).toHaveCount(0);
    await page.locator(".trip-search-flight").filter({ hasText: numbers[direction] }).click();

    if (!arrives) {
      await elegirLugar(page, "desde", "Cab Lugar del sol", pickupName);
      await expect(page.locator('[data-campo="DEPARTURE"]')).toContainText(numbers.DEPARTURE);
    }
    if (arrives) {
      await page.getByRole("link", { name: /Agregar vuelta/ }).click();
      await expect(page.locator("button.trip-search-leg")).toHaveCount(2);
      await expect(page.getByRole("list", { name: "Pasos de la reserva" })).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Tus dos vuelos" })).toHaveCount(0);
      await page.getByRole("link", { name: /Sacar la vuelta/ }).click();
      await expect(page.locator('[data-campo="ARRIVAL"]')).toContainText(numbers.ARRIVAL);
      const privada = page.getByRole("checkbox", { name: /Privada · nave exclusiva/ });
      await privada.check();
      await expect(page.locator('[data-private-panel="paradas-ida"]')).toContainText(hotel);
      await expect(page.getByRole("checkbox", { name: /Confirmo la entrada de Hotel Paraíso/ })).not.toBeChecked();
      await privada.uncheck();
    }
    await expect(page.locator('input[name="pickupName"]')).toHaveValue(pickupName);
    await expect.poll(() => page.locator('input[name="pickupAddress"]').inputValue()).toContain(pickupAddress);
    const entrada = page.getByRole("checkbox", { name: /Confirmo que el mapa/ });
    await expect(entrada).not.toBeChecked();
    await entrada.check();
    await page.getByLabel("Nombre", { exact: true }).fill("Prueba");
    await page.getByLabel("Apellido", { exact: true }).fill("Creador");
    await page.getByLabel("Codigo de pais").selectOption("+54");
    await page.getByLabel("Telefono", { exact: true }).fill("9 294 400 0000");
    await page.locator("aside").getByRole("button", { name: "Reservar", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
    const code = new URL(page.url()).pathname.split("/").at(-1)!;
    const saved = await db.reservation.findUniqueOrThrow({ where: { code }, include: { airportDetails: true } });
    expect(saved.airportDetails).toMatchObject({
      direction, flightNumber: numbers[direction], pickupName, pickupAddress: expect.stringContaining(pickupAddress),
      pickupLatitude: point[0], pickupLongitude: point[1]
    });
  });
}

test("corregir o quitar el hotel mantiene los vuelos, la vuelta y el titular del privado", async ({ page }) => {
  await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
  await page.locator('[data-campo="ARRIVAL"]').click();
  await page.locator(".trip-search-flight").filter({ hasText: numbers.ARRIVAL }).click();
  await page.getByRole("link", { name: /Agregar vuelta/ }).click();
  await page.locator(".trip-search-flight").filter({ hasText: numbers.DEPARTURE }).click();

  const privada = page.getByRole("checkbox", { name: /Privada · nave exclusiva/ });
  await privada.check();
  const firstName = page.locator('input[name="firstName"]');
  await firstName.fill("Luciana");
  await elegirLugar(page, "hacia", "Hotel Paraiso", hotel);
  const primeraParada = page.locator('[data-private-panel="paradas-ida"]');
  await expect(primeraParada).toContainText(hotel);
  await expect(privada).toBeChecked();
  await expect(firstName).toHaveValue("Luciana");

  const header = page.getByRole("region", { name: "Recorrido y servicio" });
  await header.locator('[data-campo="hacia"]').click();
  await header.getByRole("button", { name: "Quitar destino" }).click();
  await expect(primeraParada).toContainText("Buscar destino");
  await expect(privada).toBeChecked();
  await expect(firstName).toHaveValue("Luciana");
  await expect(page.locator('[data-campo="ARRIVAL"]')).toContainText(numbers.ARRIVAL);
  await expect(page.locator('[data-campo="DEPARTURE"]')).toContainText(numbers.DEPARTURE);
});
