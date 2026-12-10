import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test, type Page } from "@playwright/test";

if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID().slice(0, 8);
const slug = `tres-opciones-${suffix}`;
const day = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);
const email = `opciones-${suffix}@example.com`;
const password = `Test-${suffix}-opc`;

let arrivalId: string;
test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Admin opciones", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
  for (const [direction, routeSlug] of [["ARRIVAL", slug], ["DEPARTURE", `${slug}-return`]]) {
    await db.travelRoute.create({ data: { slug: routeSlug, from: direction === "ARRIVAL" ? "CPC" : "SMA", to: direction === "ARRIVAL" ? "SMA" : "CPC", via: "Directo", durationMin: 60, priceCents: 1000000, category: "Aeropuerto", description: "Prueba aislada", stops: [], bookingMode: "AIRPORT", specialType: direction } });
  }
  arrivalId = (await db.flight.create({ data: { number: "AR"+suffix.toUpperCase(), direction: "ARRIVAL", origin: "Aeroparque",
    scheduledAt: new Date(day+"T16:00:00-03:00"), source: "MANUAL" } })).id;
});
test.afterAll(async () => { await db.$disconnect(); });

async function checkAirportChoices(page: Page, path: string, roundTrip: RegExp) {
  await page.route("https://tile.openstreetmap.org/**", route => route.abort());
  await page.goto(path);
  const search = page.locator(".trip-search").first();
  const fromAdmin = path.startsWith("/admin/");
  const places = fromAdmin ? page.getByRole("region", { name: "Recorrido y servicio" }) : search;
  await expect(places.locator('[data-campo="desde"]')).toContainText("Aeropuerto Chapelco");
  if (fromAdmin) {
    await expect(places.getByRole("button", { name: "Ubicar en el mapa" })).toHaveCount(0);
    await expect(places.locator('[data-campo="ARRIVAL"]')).toBeVisible();
    await expect(places.getByRole("checkbox", { name: /Privada · nave exclusiva/ })).toBeVisible();
  }
  const pickup = page.locator(".pickup-flow").first();
  await expect(pickup.getByRole("button", { name: /Usar mi ubicación actual/ })).toHaveCount(fromAdmin ? 0 : 1);
  await pickup.getByRole("button", { name: "Ubicar en el mapa" }).click();
  const map = pickup.getByRole("region", { name: "Mapa del punto del traslado" });
  await expect(map.locator(".leaflet-control-zoom")).toBeVisible();
  await map.hover();
  const zoomedTiles = page.waitForRequest("https://tile.openstreetmap.org/15/**");
  await page.mouse.wheel(0, -50);
  await zoomedTiles;
  await expect(map.locator(".leaflet-zoom-anim")).toHaveCount(0);
  await map.click({ position: { x: 150, y: 100 } });
  await expect(map.locator(".leaflet-marker-icon")).toBeVisible();
  await places.getByRole("link", { name: /Agregar vuelta/ }).click();
  await expect(page).toHaveURL(roundTrip);
  await expect(places.locator("button.trip-search-leg")).toHaveCount(2);
  await page.getByRole("link", { name: /Sacar la vuelta/ }).click();
  await expect(page.locator("button.trip-search-leg")).toHaveCount(1);
  await page.getByRole("button", { name: fromAdmin ? "Invertir origen y destino" : /Invertir: cambiar desde y hacia/ }).click();
  const confirm = page.getByRole("button", { name: "Sí, invertir" });
  if (await confirm.isVisible()) await confirm.click();
  await expect(page.locator('[data-campo="desde"]')).toContainText("San Martín de los Andes");
}

test("la web ubica el destino de llegada y permite volver o invertir el sentido", async ({ page }) => {
  await checkAirportChoices(page, `/reservar/${slug}?date=${day}&sentido=ARRIVAL&vuelo=${arrivalId}`, /ida-y-vuelta/);
});

test("el panel ubica el destino de llegada y permite volver o invertir el sentido", async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
  await checkAirportChoices(page, `/admin/aeropuerto/reservar?date=${day}&sentido=ARRIVAL&vuelo=${arrivalId}`, /tramos=ida-y-vuelta/);
});

test("al elegir una salida muestra la recorrida antes de elegir el lugar y respeta la coordinación", async ({ page }) => {
  const vuelo = await db.flight.create({ data: { number: "JA" + suffix, direction: "DEPARTURE", origin: "AEP",
    scheduledAt: new Date(day + "T09:57:00-03:00"), source: "MANUAL" } });
  try {
    expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
    await page.goto(`/admin/aeropuerto/reservar?date=${day}&sentido=DEPARTURE&vuelo=${vuelo.id}`);
    const summary = page.locator(".checkout-summary");
    await expect(summary).toContainText(/Horario del vuelo:.*09:57/);
    await expect(summary.locator("strong").filter({ hasText: /^Inicio estimado de recorrida: 07:27$/ })).toBeVisible();
    await expect(page.getByText(/^Inicio estimado de recorrida:/)).toHaveCount(1);
    await expect(summary.getByRole("button", { name: "Falta elegir el lugar" })).toBeVisible();
    await db.flight.update({ where: { id: vuelo.id }, data: { pickupStartOverrideAt: new Date(day + "T07:10:00-03:00") } });
    await page.reload();
    await expect(summary.locator("strong").filter({ hasText: /^Inicio de recorrida: 07:10$/ })).toBeVisible();
    await expect(page.getByText(/^Inicio de recorrida:/)).toHaveCount(1);
    await page.goto(`/admin/aeropuerto/reservar?date=${day}&sentido=ARRIVAL&vuelo=${arrivalId}`);
    await expect(summary).not.toContainText(/recorrida/i);
  } finally {
    await db.flight.delete({ where: { id: vuelo.id } });
  }
});
