import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID();
const origin = "San Martín de los Andes";
const terminal = "Villa Traful";
const email = `tramos-${suffix}@example.com`;


test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Operador", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(suffix, 4) } });
  for (const direction of ["DEPARTURE", "ARRIVAL"]) {
    await db.travelRoute.create({data: {slug: `airport-${direction.toLowerCase()}-${suffix}`, from: direction === "DEPARTURE" ? origin : "Aeropuerto Chapelco",
      to: direction === "DEPARTURE" ? "Aeropuerto Chapelco" : origin, via: "Directo", category: "Aeropuerto", bookingMode: "AIRPORT", specialType: direction,
      stops: [], description: "Traslado de prueba", durationMin: 40, priceCents: 1000000 }});
  }
  const vehicle = await db.vehicle.create({ data: { name: suffix, seats: { create: [
    { number: "1", row: 1, column: 1 }, { number: "2", row: 1, column: 2 },
    { number: "3", row: 2, column: 1 }, { number: "4", row: 2, column: 2 }
  ] } } });
  for (const [i, [from, to]] of [[origin, terminal], [terminal, origin]].entries()) {
    const departureAt = new Date(Date.now() + (7 + i) * 86400000);
    await db.schedule.create({ data: {
      departureAt, arrivalAt: new Date(+departureAt + 7200000), vehicle: { connect: { id: vehicle.id } },
      route: { create: { from, to, slug: `tramos-${i}-${suffix}`, via: "7 Lagos", category: "Argentina",
        description: "Servicio de prueba", stops: [], durationMin: 120, priceCents: 3000000 } }
    } });

  }
});

test.afterAll(async () => { await db.$disconnect(); });

// La navegación desde el buscador carga HTML nuevo. Esperar el formulario interactivo
// antes del primer clic evita marcar un checkbox mientras React sigue hidratándolo.
async function waitForCheckout(page: Page) {
  await page.waitForFunction(() => {
    const form = document.querySelector("form.checkout-layout");
    return form && Object.keys(form).some((key) => key.startsWith("__reactProps$"));
  });
}

test("el selector público de paradas permite zoom con la rueda y conserva la elección", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://tile.openstreetmap.org/**", route => route.abort());
  await page.goto("/reservar?from=R%C3%ADo+Hermoso");
  const search = page.locator(".public-trip-search");
  await search.locator(".trip-search-field").filter({ has: page.locator('[data-campo="hacia"]') }).getByText("Ubicar en el mapa").click();
  const dialog = page.getByRole("dialog", { name: "Parada de bajada" });
  await dialog.getByRole("searchbox").fill("Falkner");
  const map = dialog.getByRole("region", { name: "Mapa de las paradas" });
  await expect(map.getByTitle("Falkner", { exact: true })).toBeVisible();
  await map.hover();
  const zoomedTiles = page.waitForRequest("https://tile.openstreetmap.org/13/**");
  await page.mouse.wheel(0, -50);
  await zoomedTiles;
  await dialog.getByRole("button", { name: "Elegir parada" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(search.locator('[data-campo="hacia"]')).toContainText("Falkner");
});

test("reserva y cobra dos tramos intermedios desde el buscador", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/");
  const search = page.locator(".public-trip-search");
  await expect(search.locator('[data-campo="hacia"]')).toContainText("Aeropuerto Chapelco");
  await search.locator('[data-campo="desde"]').click();
  await search.getByRole("radio", {name: /Río Hermoso/}).click();
  await expect(page).toHaveURL(/\/rutas\?from=/);
  await expect(search.locator('[data-campo="desde"]')).toContainText("Río Hermoso");
  await search.locator(".trip-search-field").filter({ has: page.locator('[data-campo="hacia"]') }).getByText("Ubicar en el mapa").click();
  const map = page.getByRole("dialog", { name: "Parada de bajada" });
  await map.getByRole("searchbox").fill("Falkner");
  await map.getByRole("button", { name: "Elegir parada" }).click();
  await search.locator(".trip-search-flight").first().click();
  await search.locator('[data-campo="agregar-vuelta"]').click();
  await search.locator(".trip-search-flight").first().click();
  await page.getByRole("link", {name: "Continuar con la reserva"}).click();
  await waitForCheckout(page);
  await expect(page.locator('[data-campo="desde"]')).toContainText("Río Hermoso");
  await expect(page.locator('[data-campo="hacia"]')).toContainText("Falkner");
  await expect(page.locator('[data-campo="vuelta"]')).toHaveAttribute("data-listo", "true");
  await expect(page.locator(".checkout-summary .price")).toContainText(/12[.]000/);
  await page.getByLabel("Nombre", { exact: true }).fill("Camila");
  await page.getByLabel("Apellido").fill("Vidal");
  await page.getByLabel("Email").fill("tramos@example.com");
  await page.getByLabel("Codigo de pais").selectOption("+54");
  await page.getByLabel("Telefono").fill("9 294 400 0000");
  await page.getByLabel("Documento", { exact: true }).fill("30111222");
  await page.getByRole("button", { name: "Confirmar reserva" }).click();
  await expect(page).toHaveURL(/\/reservas\/ARC-/);
  const code = page.url().split("/").at(-1);
  const ida = await db.reservation.findUniqueOrThrow({ where: { code } });
  expect(ida.roundTripId).toBeTruthy();
  const legs = await db.reservation.findMany({ where: { roundTripId: ida.roundTripId }, include: { payment: true }, orderBy: { schedule: { departureAt: "asc" } } });
  expect(legs).toMatchObject([
    { boardingStop: "Río Hermoso", dropoffStop: "Falkner", totalCents: 600000, payment: { amountCents: 600000 } },
    { boardingStop: "Falkner", dropoffStop: "Río Hermoso", totalCents: 600000, payment: { amountCents: 600000 } }
  ]);
  await expect(page.getByRole("link", { name: "Río Hermoso", exact: true })).toHaveAttribute("href", /maps\/search/);
  await page.getByRole("link", { name: "Ver mi boleto para imprimir" }).click();
  await expect(page.locator(".boleto-recorrido strong")).toHaveText(["Río Hermoso", "Falkner"]);
  await page.getByRole("link", { name: "Volver a la reserva" }).click();
  await page.getByRole("link", { name: /Ver el otro tramo/ }).click();
  await expect(page.locator(".boleto-recorrido strong")).toHaveText(["Falkner", "Río Hermoso"]);
});

test("el buscador de rutas conserva el vuelo elegido al continuar o agregar vuelta", async ({ page }) => {
  await page.route("**/api/v1/airport/flights?*", async request => {
    const day = new URL(request.request().url()).searchParams.get("date");
    await request.fulfill({json: { flights: [{
      id: "flight-test", number: "AR9999", direction: "DEPARTURE", available: 8,
      bookable: true, airline: "AR", scheduledAt: day + "T18:00:00-03:00", estimatedAt: null
    }] }});
  });
  await page.goto("/rutas");
  const search = page.locator(".public-trip-search");
  await search.locator('[data-campo="DEPARTURE"]').click();
  await search.getByRole("button", {name: /AR9999/}).click();
  await expect(search.getByRole("link", {name: "Continuar con la reserva"})).toHaveAttribute("href", /sentido=DEPARTURE&vuelo=flight-test/);
  await expect(search.getByRole("link", {name: /Agregar vuelta/})).toHaveAttribute("href", /ida-y-vuelta.*vuelo=flight-test/);
});

async function elegirLugar(page: Page, campo: "desde" | "hacia", busqueda: string, nombre: RegExp) {
  const boton = page.locator(`[data-campo="${campo}"]`);
  if (await boton.getAttribute("aria-expanded") !== "true") await boton.click();
  await page.getByRole("combobox").fill(busqueda);
  await page.getByRole("option", { name: nombre }).first().click();
}

async function entrarAlMostrador(page: Page) {
  const direccionesLocales = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
  const clavesDeLogin = direccionesLocales.flatMap(ip => [`acceso-corta:${ip}`, `acceso-hora:${ip}`]);
  await db.rateLimitHit.deleteMany({ where: { key: { in: clavesDeLogin } } });
  const respuesta = await page.request.post("/api/v1/auth/login", { data: { email, password: suffix } });
  expect(respuesta.status()).toBe(200);
  if (process.env.PLAYWRIGHT_USE_BUILD === "1") {
    const { token } = await respuesta.json();
    await page.context().addCookies([{ name: "araucana_session", value: token, domain: new URL(respuesta.url()).hostname, path: "/", httpOnly: true }]);
  }
}

// Reproduce dos POST reales de la misma acción, incluso si el navegador deshabilita el botón al primer clic.
async function enviarReservaDosVeces(page: Page, boton: string) {
  let redirecciones: (string | undefined)[] = [];
  await page.route("**/admin/reservas/nueva**", async (route) => {
    if (route.request().method() !== "POST" || !route.request().headers()["next-action"]) return route.continue();
    const respuestas = await Promise.all([route.fetch({ maxRedirects: 0 }), route.fetch({ maxRedirects: 0 })]);
    redirecciones = respuestas.map(r => r.headers()["x-action-redirect"] ?? r.headers().location);
    await route.fulfill({ response: respuestas[0] });
  });
  await page.getByRole("button", { name: boton, exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  expect(redirecciones).toHaveLength(2);
  expect(redirecciones[0]).toContain(new URL(page.url()).pathname);
  expect(redirecciones[1]).toBe(redirecciones[0]);
}

for (const lado of ["origen", "destino"] as const) {
  test(`cambiar a transporte público con aeropuerto en ${lado} permite completar el recorrido regular`, async ({ page }) => {
    await entrarAlMostrador(page);
    const esOrigen = lado === "origen";
    const aeropuerto = "Aeropuerto Chapelco";
    const baseTerrestre = esOrigen ? "Río Hermoso" : origin;
    const query = new URLSearchParams({
      origenLugar: esOrigen ? aeropuerto : baseTerrestre,
      destinoLugar: esOrigen ? baseTerrestre : aeropuerto
    });
    if (!esOrigen) query.set("servicio", "aeropuerto");
    await page.goto(`/admin/reservas/nueva?${query}`);
    const servicios = page.getByRole("group", { name: "Servicios", exact: true });
    const vuelos = servicios.getByRole("button", { name: "Aeropuerto", exact: true });
    const regular = servicios.getByRole("button", { name: "Transporte público", exact: true });
    await expect(vuelos).toHaveAttribute("aria-pressed", "true");
    await regular.click();
    await expect(regular).toHaveAttribute("aria-pressed", "true");

    const campo = esOrigen ? "desde" : "hacia";
    const recorrido = page.getByRole("region", { name: "Recorrido y servicio" });
    const campoActivo = recorrido.locator(`[data-campo="${campo}"]`);
    await expect(campoActivo).toContainText(`Elegir ${lado}`);
    const baseConservada = recorrido.locator(`[data-campo="${esOrigen ? "hacia" : "desde"}"]`);
    await expect(baseConservada).toContainText(baseTerrestre);
    await expect(recorrido.getByRole("combobox", { name: `Buscar ${lado}` })).toBeFocused();
    for (const width of [2400, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const [campoBox, listaBox] = await Promise.all([campoActivo.boundingBox(), recorrido.getByRole("listbox").boundingBox()]);
      if (!campoBox || !listaBox) throw new Error("El campo y su lista deben estar visibles.");
      expect(Math.abs(listaBox.x - campoBox.x)).toBeLessThan(16);
      expect(Math.abs((listaBox.x + listaBox.width) - (campoBox.x + campoBox.width))).toBeLessThan(16);
    }
    await expect(page.getByText(/No hay un recorrido regular que cubra este tramo/)).toHaveCount(0);
    const params = new URL(page.url()).searchParams;
    expect(params.get("servicio")).toBe("regular");
    expect(params.has(esOrigen ? "origenLugar" : "destinoLugar")).toBe(false);

    await elegirLugar(page, campo, terminal, /Villa Traful/);
    await expect(page.locator(".trip-search-flight").first()).toBeVisible();
    await expect(regular).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await vuelos.click();
    await expect(vuelos).toHaveAttribute("aria-pressed", "true");
    await expect(recorrido.locator(`[data-campo="${campo}"]`)).toContainText(aeropuerto);
    await expect(baseConservada).toContainText(baseTerrestre);
    await expect(page.locator(`[data-campo="${esOrigen ? "ARRIVAL" : "DEPARTURE"}"]`)).toHaveAttribute("aria-expanded", "true");

    await regular.click();
    await expect(recorrido.getByRole("combobox", { name: `Buscar ${lado}` })).toBeFocused();
    await elegirLugar(page, campo, aeropuerto, /Aeropuerto Chapelco/);
    await expect(vuelos).toHaveAttribute("aria-pressed", "true");
  });

  test(`elegir aeropuerto desde un tramo regular con San Martín en ${lado} conserva esa base`, async ({ page }) => {
    await entrarAlMostrador(page);
    const saleDeSanMartin = lado === "origen";
    const query = new URLSearchParams({
      servicio: "regular",
      origenLugar: saleDeSanMartin ? origin : terminal,
      destinoLugar: saleDeSanMartin ? terminal : origin
    });
    await page.goto(`/admin/reservas/nueva?${query}`);
    await page.getByRole("button", { name: "Aeropuerto", exact: true }).click();
    const recorrido = page.getByRole("region", { name: "Recorrido y servicio" });
    await expect(recorrido.locator('[data-campo="desde"]')).toContainText(saleDeSanMartin ? origin : "Aeropuerto Chapelco");
    await expect(recorrido.locator('[data-campo="hacia"]')).toContainText(saleDeSanMartin ? "Aeropuerto Chapelco" : origin);
    await expect(page.locator(`[data-campo="${saleDeSanMartin ? "DEPARTURE" : "ARRIVAL"}"]`)).toHaveAttribute("aria-expanded", "true");
  });
}

test("un enlace anterior de transporte público con el aeropuerto deja libre ese campo", async ({ page }) => {
  await entrarAlMostrador(page);
  const query = new URLSearchParams({ servicio: "regular", desde: origin, hacia: "Aeropuerto Chapelco" });
  await page.goto(`/admin/reservas/nueva?${query}`);
  await expect(page.locator('[data-campo="desde"]')).toContainText(origin);
  await expect(page.locator('[data-campo="hacia"]')).toContainText("Elegir destino");
  await expect(page.getByText(/No hay un recorrido regular que cubra este tramo/)).toHaveCount(0);
  await elegirLugar(page, "hacia", terminal, /Villa Traful/);
  await expect(page.locator(".trip-search-flight").first()).toBeVisible();
});

test("el mostrador selecciona la subida y la bajada en Desde y Hacia", { tag: "@alta-regular" }, async ({ page }) => {
  await entrarAlMostrador(page);
  await page.goto("/admin/reservas/nueva");
  await page.getByRole("button", { name: "Transporte público", exact: true }).click();
  await elegirLugar(page, "desde", "Río Hermoso", /Río Hermoso/);
  await elegirLugar(page, "hacia", "Falkner", /Falkner/);
  const recorrido = page.getByRole("region", { name: "Recorrido y servicio" });
  await expect(recorrido.getByRole("button", { name: "Ubicar en el mapa" })).toHaveCount(0);
  await recorrido.locator(".trip-search-flight").first().click();
  await recorrido.locator('[data-campo="agregar-vuelta"]').click();
  await expect(recorrido.locator('[data-campo="vuelta"]')).toBeVisible();
  await recorrido.locator(".trip-search-flight").first().click();
  await expect(page.locator('input[name="boardingStop"]')).toHaveValue("Río Hermoso");
  await expect(page.getByRole("checkbox", { name: /Confirmo la subida en la Terminal/ })).toHaveCount(0);
  await expect(page.locator('input[name="returnBoardingStop"]')).toHaveValue("Falkner");
  await expect(page.locator("aside .price")).toContainText(/12[.]000/);
  await page.getByLabel("Nombre", { exact: true }).fill("Ana");
  await page.getByLabel("Apellido").fill("Del Lago");
  await page.getByLabel("Codigo de pais").selectOption("+54");
  await page.getByLabel("Telefono").fill("9 294 400 0000");
  await enviarReservaDosVeces(page, "Crear ida y vuelta");
  const code = page.url().split("/").at(-1);
  const ida = await db.reservation.findUniqueOrThrow({ where: { code } });
  expect(ida).toMatchObject({ boardingStop: "Río Hermoso", dropoffStop: "Falkner", totalCents: 600000 });
  expect(ida.roundTripId).toBeTruthy();
  const tramos = await db.reservation.findMany({ where: { createdByUserId: ida.createdByUserId, passenger: { lastName: "Del Lago" } }, include: { serviceTickets: true } });
  expect(tramos).toHaveLength(2);
  expect(tramos.map(tramo => [tramo.passengerCount, tramo.serviceTickets.length])).toEqual([[1, 1], [1, 1]]);
  expect(await db.reservation.findFirstOrThrow({ where: { roundTripId: ida.roundTripId, id: { not: ida.id } } }))
    .toMatchObject({ boardingStop: "Falkner", dropoffStop: "Río Hermoso", totalCents: 600000 });
});

test("desde la base de San Martín muestra salidas antes de confirmar la terminal y la imprime en el boleto", { tag: "@alta-regular" }, async ({ page }) => {
  await entrarAlMostrador(page);
  await page.goto("/admin/reservas/nueva");
  await page.getByRole("button", { name: "Transporte público", exact: true }).click();
  await elegirLugar(page, "desde", origin, /San Martín de los Andes/);
  await elegirLugar(page, "hacia", "Villa Traful", /Villa Traful/);

  const terminalSma = "Terminal de Ómnibus de San Martín de los Andes";
  const confirmacion = page.getByRole("checkbox", { name: `Confirmo la subida en la ${terminalSma}` });
  await expect(page.locator(".trip-search-flight").first()).toBeVisible();
  await expect(page.getByRole("list", { name: "Pasos de la reserva" })).toHaveCount(0);
  await expect(page.getByText("El viaje", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Sólo ida", exact: true })).toHaveCount(0);
  await expect(confirmacion).toHaveCount(0);
  await page.locator(".trip-search-flight").first().click();
  await expect(confirmacion).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Confirmá la parada de subida" })).toBeVisible();
  await confirmacion.check();
  await page.getByLabel("Nombre", { exact: true }).fill("Pasajera");
  await page.getByLabel("Apellido").fill("Del Hotel");
  await page.getByLabel("Codigo de pais").selectOption("+54");
  await page.getByLabel("Telefono").fill("9 294 400 0000");
  await enviarReservaDosVeces(page, "Crear reserva");
  const code = page.url().split("/").at(-1);
  const guardada = await db.reservation.findUniqueOrThrow({ where: { code }, include: { schedule: { include: { route: true } } } });
  const reservas = await db.reservation.findMany({ where: { createdByUserId: guardada.createdByUserId, passenger: { lastName: "Del Hotel" } }, include: { serviceTickets: true } });
  expect(reservas.map(reserva => [reserva.passengerCount, reserva.serviceTickets.length])).toEqual([[1, 1]]);
  expect(guardada.boardingStop).toBeNull();
  expect(guardada.schedule?.route.from).toMatch(/San Mart[ií]n de los Andes/);
  await expect(page.getByRole("link", { name: terminalSma, exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Abrir boleto" }).click();
  await expect(page.locator(".boleto-recorrido strong").first()).toHaveText(terminalSma);
});

test("el día pedido desde un enlace sin salidas queda visible y permite elegir otro con servicio", async ({ page }) => {
  await entrarAlMostrador(page);
  for (const [campo, valor, etiqueta, alternativa] of [
    ["date", "2025-01-01", "mié 1 ene", "el próximo con salidas"],
    ["fecha", "2099-12-31", "jue 31 dic", "el último día con salidas"]
  ]) {
    const query = new URLSearchParams({ servicio: "regular", desde: origin, hacia: terminal, [campo]: valor });
    await page.goto(`/admin/reservas/nueva?${query}`);
    await expect(page.locator('[data-campo="ida"]')).toContainText(etiqueta);
    await expect(page.getByText(/No hay salidas con lugar ese día/)).toBeVisible();
    await page.getByRole("button", { name: new RegExp(alternativa) }).click();
    await expect(page.locator(".trip-search-flight").first()).toBeVisible();
  }
});
