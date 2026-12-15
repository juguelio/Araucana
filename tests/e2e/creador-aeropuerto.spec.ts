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
const pricingAgency = `Agencia Moneda ${run}`;
const day = new Date(Date.now() + 16 * 86400000).toISOString().slice(0, 10);
const office = { enabled: true, label: "la sucursal", address: "Mariano Moreno 829", point: [-40.16, -71.35] };
const hotel = "Hotel Paraíso Casa de Montaña";
const numbers = { ARRIVAL: `AR${run}A`.toUpperCase(), DEPARTURE: `AR${run}D`.toUpperCase() };
const directions = ["ARRIVAL", "DEPARTURE"] as const;

test.beforeAll(async () => {
  const value = JSON.stringify(office);
  await db.appSetting.upsert({ where: { key: "airport.officePickup" }, create: { key: "airport.officePickup", value }, update: { value } });
  await db.user.create({ data: { email, passwordHash: await bcrypt.hash(run, 4), role: "ADMIN", isActive: true } });
  await db.referralAgency.create({ data: { name: pricingAgency, nameKey: pricingAgency.toLowerCase() } });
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

for (const direction of directions) {
  test(`alta rápida desde el vuelo de ${direction} en Día y Mes`, async ({ page }) => {
    const flight = await db.flight.findFirstOrThrow({ where: { number: numbers[direction] } });
    for (const monthly of [false, true]) {
      await page.setViewportSize({ width: monthly ? 390 : 1280, height: 844 });
      if (monthly) {
        await page.goto(`/admin/aeropuerto/rutas?mes=${day.slice(0, 7)}`);
        await page.locator(`#partida-${flight.id}`).click();
      } else {
        await page.goto(`/admin/aeropuerto?date=${day}`);
      }
      const container = monthly ? page.getByRole("dialog") : page.locator(`#vuelo-${flight.id}`);
      const plus = container.getByRole("link", { name: "Nueva reserva para " + flight.number });
      await expect(plus).toHaveText("+");
      if (monthly) {
        for (const width of [1280, 390]) {
          await page.setViewportSize({ width, height: 844 });
          const status = (await container.locator(".airport-flight-status strong").boundingBox())!;
          const button = (await plus.boundingBox())!;
          expect(button.x).toBeGreaterThanOrEqual(status.x + status.width);
          expect(button.y + button.height / 2).toBeCloseTo(status.y + status.height / 2, 0);
        }
      } else {
        for (const width of [1280, 390]) {
          await page.setViewportSize({ width, height: 844 });
          const header = (await container.locator(".flight-main").boundingBox())!;
          const seats = (await container.locator(".flight-pax .muted").boundingBox())!;
          const button = (await plus.boundingBox())!;
          expect(button.x).toBeGreaterThanOrEqual(seats.x + seats.width);
          expect(button.y).toBeLessThan(seats.y + seats.height);
          expect(button.x + button.width).toBeCloseTo(header.x + header.width, 0);
        }
      }
      await plus.click();
      await expect(page).toHaveURL(/admin\/reservas\/nueva/);
      const params = new URL(page.url()).searchParams;
      expect(Object.fromEntries(params)).toMatchObject({ servicio: "aeropuerto", date: day, sentido: direction, vuelo: flight.id });
      await expect(page.locator(`[data-campo="${direction}"]`)).toContainText(flight.number);
      await expect(page.locator('[data-campo="desde"]')).toContainText(direction === "ARRIVAL" ? "Aeropuerto Chapelco" : "San Martín de los Andes");
      await expect(page.locator('[data-campo="hacia"]')).toContainText(direction === "ARRIVAL" ? "San Martín de los Andes" : "Aeropuerto Chapelco");
      await expect(page.getByRole("combobox", { name: "Hotel, cabaña o dirección" })).toBeVisible();
    }
  });
}

async function elegirLugar(page: Page, campo: "desde" | "hacia", consulta: string, nombre: string) {
  const header = page.getByRole("region", { name: "Recorrido y servicio" });
  const trigger = header.locator(`[data-campo="${campo}"]`);
  await trigger.click();
  await header.getByRole("combobox").fill(consulta);
  await header.getByRole("option", { name: new RegExp(nombre) }).first().click();
  await expect(trigger).toContainText(nombre);
}

async function vueloConTresLugares(direction: "ARRIVAL" | "DEPARTURE") {
  const number = "FAM" + randomUUID().slice(0, 6).toUpperCase();
  const vehicle = await db.vehicle.create({ data: { name: number, seats: { create: Array.from({ length: 7 },
    (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
  await db.flight.create({ data: { number, direction, origin: "Aeroparque", source: "MANUAL",
    scheduledAt: new Date(day + (direction === "ARRIVAL" ? "T10:00:00-03:00" : "T18:00:00-03:00")),
    assignments: { create: { vehicleId: vehicle.id } } } });
  return number;
}

test("recorre las esquinas de Perito Moreno y filtra por el comienzo de la segunda calle", async ({ page }) => {
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
  await page.locator('[data-campo="ARRIVAL"]').click();
  await page.locator(".trip-search-flight").filter({ hasText: numbers.ARRIVAL }).click();
  const search = page.getByRole("combobox", { name: "Hotel, cabaña o dirección" });
  await search.fill("Perito Moreno y");
  const options = page.getByRole("listbox", { name: "Sugerencias de lugares" }).getByRole("option");
  await expect(options.filter({ hasText: "Acceso a Cascada Chica" })).toHaveCount(1);
  await expect(options.filter({ hasText: "Coronel Díaz" })).toHaveCount(1);
  const fontanive = options.filter({ hasText: "Juan Carlos Fontanive" });
  await expect(fontanive).toHaveText([/Cruce más al oeste/, /Cruce más al este/]);
  await search.press("ArrowUp");
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await expect(options.last()).toBeInViewport();
  await search.fill("P. Moreno y Los R");
  await expect(options).toHaveCount(2);
  await options.filter({ hasText: "Los Rosales" }).click();
  await expect(page.locator('input[name="pickupAddress"]')).toHaveValue("Perito Moreno y Los Rosales, San Martín de los Andes");
  await expect(page.getByTitle(/Arrastrá el marcador para ajustar el punto|Punto marcado para el traslado/)).toBeVisible();
});

for (const corner of ["Los Robles y Perito Moreno", "Los Cipreses y Amancay", "Quela y Quiñe"]) {
  test(`elige la esquina de ${corner} como punto de destino`, async ({ page }) => {
    await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
    await page.locator('[data-campo="ARRIVAL"]').click();
    await page.locator(".trip-search-flight").filter({ hasText: numbers.ARRIVAL }).click();
    const search = page.getByRole("combobox", { name: "Hotel, cabaña o dirección" });
    await search.fill(corner.toLowerCase());
    const label = `${corner}, San Martín de los Andes`;
    const firstOption = page.getByRole("listbox", { name: "Sugerencias de lugares" }).getByRole("option").first();
    await expect(firstOption).toContainText(label);
    await firstOption.click();
    await expect(page.locator('input[name="pickupAddress"]')).toHaveValue(label);
    await expect(page.getByTitle(/Arrastrá el marcador para ajustar el punto|Punto marcado para el traslado/)).toBeVisible();
    await page.getByRole("checkbox", { name: /Confirmo que el mapa/ }).check();
    await expect(page.getByLabel("Apellido", { exact: true })).toBeVisible();
  });
}

for (const direction of directions) {
  const arrives = direction === "ARRIVAL";
  const pickupName = arrives ? hotel : "Lugar del Sol";
  const pickupAddress = arrives ? "PJE. DEL PARAISO 180" : "Antu Hue 401";
  const point = arrives ? [-40.1509743, -71.3353727] : [-40.1632691, -71.3535194];
  test(`reserva ${arrives ? "desde" : "hacia"} Aeropuerto con bases en el recorrido y el hotel después del vuelo`, { tag: "@alta-aeropuerto" }, async ({ page }) => {
    const flightNumber = arrives ? numbers.ARRIVAL : await vueloConTresLugares("DEPARTURE");
    // El catálogo y los vuelos de la prueba son locales aunque no haya geocoder externo disponible.
    await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
    await page.goto(`/admin/reservas/nueva?date=${day}`);
    const header = page.getByRole("region", { name: "Recorrido y servicio" });
    await expect(header.locator('[data-campo="desde"]')).toContainText("San Martín de los Andes");
    await expect(header.locator('[data-campo="hacia"]')).toContainText("Aeropuerto Chapelco");
    await expect(header.locator('[data-campo="DEPARTURE"]')).toBeVisible();
    if (arrives) await header.getByRole("button", { name: "Invertir origen y destino" }).click();
    const local = arrives ? "hacia" : "desde";
    const hotelSearch = page.getByRole("combobox", { name: "Hotel, cabaña o dirección" });
    await expect(header.locator(`[data-campo="${local}"]`)).toContainText("San Martín de los Andes");
    await header.locator(`[data-campo="${local}"]`).click();
    const baseSearch = header.getByRole("combobox");
    await baseSearch.fill(arrives ? "Hotel Paraíso" : "Los Notros 195");
    await expect(header.getByRole("status")).toContainText("No hay bases que coincidan");
    await expect(header.getByRole("option")).toHaveCount(0);
    await baseSearch.press("Enter");
    await baseSearch.press("Escape");
    await expect(header.locator(`[data-campo="${local}"]`)).toContainText("San Martín de los Andes");
    await expect(hotelSearch).toHaveCount(0);

    await expect(page.getByRole("list", { name: "Pasos de la reserva" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: arrives ? "Llegada a Chapelco" : "Salida desde San Martín" })).toHaveCount(0);
    await page.locator(`[data-campo="${direction}"]`).click();
    await expect(page.locator(".trip-search-flight").filter({ hasText: numbers[arrives ? "DEPARTURE" : "ARRIVAL"] })).toHaveCount(0);
    await page.locator(".trip-search-flight").filter({ hasText: flightNumber }).click();

    if (arrives) {
      await page.getByRole("link", { name: /Agregar vuelta/ }).click();
      await expect(page.locator("button.trip-search-leg")).toHaveCount(2);
      await expect(page.getByRole("list", { name: "Pasos de la reserva" })).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Tus dos vuelos" })).toHaveCount(0);
      await page.getByRole("link", { name: /Sacar la vuelta/ }).click();
      await expect(page.locator('[data-campo="ARRIVAL"]')).toContainText(numbers.ARRIVAL);
    }
    const sucursal = page.getByRole("checkbox", { name: arrives ? "Ir a la sucursal" : "Salir desde la sucursal" });
    await expect(page.getByRole("button", { name: /Usar mi ubicación actual/ })).toHaveCount(0);
    await expect(hotelSearch).toBeVisible();
    const inputBox = await hotelSearch.boundingBox();
    expect((await sucursal.boundingBox())!.y).toBeGreaterThanOrEqual(inputBox!.y + inputBox!.height);
    await sucursal.check();
    await expect(page.getByLabel("Dirección de la sucursal")).toHaveValue(office.address);
    await expect(page.getByRole("checkbox", { name: /Confirmo que el mapa/ })).toBeChecked();
    await sucursal.uncheck();
    await expect(hotelSearch).toHaveValue("");
    await expect(page.getByRole("checkbox", { name: /Confirmo que el mapa/ })).toHaveCount(0);
    await hotelSearch.fill(arrives ? "Hotel Paraiso" : "Cab Lugar del sol");
    await page.getByRole("option", { name: new RegExp(pickupName, "i") }).first().click();
    await expect(header.locator(`[data-campo="${local}"]`)).toContainText("San Martín de los Andes");
    await expect(page.locator('input[name="pickupName"]')).toHaveValue(pickupName);
    await expect.poll(() => page.locator('input[name="pickupAddress"]').inputValue()).toContain(pickupAddress);
    const entrada = page.getByRole("checkbox", { name: /Confirmo que el mapa/ });
    await expect(entrada).not.toBeChecked();
    await entrada.check();
    if (!arrives) {
      for (const label of [/media tarifa/, /sin cargo/]) {
        await page.getByRole("group", { name: label }).getByRole("button", { name: "Sumar uno" }).click();
      }
      await expect(page.getByRole("group", { name: "Pasajeros con tarifa completa" })
        .getByRole("button", { name: "Sumar uno" })).toBeDisabled();
      await expect(page.getByLabel("Apellido", { exact: true })).toBeVisible();
      await expect(page.getByText(/^Inicio estimado de recorrida:/)).toHaveCount(1);
      await expect(page.locator("aside strong").filter({ hasText: /^Inicio estimado de recorrida: \d{2}:\d{2}$/ })).toBeVisible();
    }
    await page.getByLabel("Nombre", { exact: true }).fill("Prueba");
    await page.getByLabel("Apellido", { exact: true }).fill("Creador");
    await page.getByLabel("Codigo de pais").selectOption("+54");
    await page.getByLabel("Telefono", { exact: true }).fill("9 294 400 0000");
    const moneda = page.getByRole("radiogroup", { name: "Moneda del precio" });
    await expect(moneda).toHaveCount(0);
    if (arrives) {
      await page.getByLabel("Derivado por (opcional)").selectOption({ label: pricingAgency });
      await expect(moneda.getByRole("radio", { name: /ARS/ })).toBeChecked();
      await moneda.getByRole("radio", { name: /USD/ }).check();
      await page.getByLabel("Precio total de la reserva (USD)").fill("10,25");
      await expect(page.locator("aside .price")).toHaveText(/^US\$\s*10,25$/);
    }
    await page.locator("aside").getByRole("button", { name: "Reservar", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
    const code = new URL(page.url()).pathname.split("/").at(-1)!;
    const saved = await db.reservation.findUniqueOrThrow({ where: { code }, include: { airportDetails: true, payment: true } });
    if (arrives) {
      expect(saved).toMatchObject({ referredBy: pricingAgency, totalCents: 1025, currency: "USD",
        payment: { amountCents: 1025, currency: "USD" } });
    } else {
      expect(saved).toMatchObject({ passengerCount: 3, halfFareCount: 1, freeFareCount: 1, totalCents: 2250000, currency: "ARS" });
    }
    expect(saved.airportDetails).toMatchObject({
      isPrivate: false, direction, flightNumber, pickupName, pickupAddress: expect.stringContaining(pickupAddress),
      pickupLatitude: point[0], pickupLongitude: point[1]
    });
  });
}

test("ida y vuelta guarda la dirección elegida después de los vuelos en ambos tramos", { tag: "@alta-aeropuerto" }, async ({ page }) => {
  const arrivalNumber = await vueloConTresLugares("ARRIVAL");
  const address = "Los Notros 195, San Martín de los Andes";
  const point = [-40.1525642, -71.3388901];
  await page.route("**/api/v1/airport/address", route => route.fulfill({ json: {
    matches: [{ source: "photon", label: address, point, precision: "street", approximate: true }]
  } }));
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
  await page.locator('[data-campo="ARRIVAL"]').click();
  await page.locator(".trip-search-flight").filter({ hasText: arrivalNumber }).click();
  await page.getByRole("link", { name: /Agregar vuelta/ }).click();
  await page.locator(".trip-search-flight").filter({ hasText: numbers.DEPARTURE }).click();

  const detail = page.getByRole("combobox", { name: "Hotel, cabaña o dirección" });
  await detail.fill("Los Notros 195");
  await page.getByRole("option", { name: /Los Notros 195/ }).click();
  await page.getByRole("button", { name: "Confirmar el punto de este tramo" }).click();
  await page.getByRole("button", { name: /Sí, el mismo lugar/ }).click();
  for (const label of [/media tarifa/, /sin cargo/, /Equipaje deportivo/]) {
    await page.getByRole("group", { name: label }).getByRole("button", { name: "Sumar uno" }).click();
  }
  await expect(page.getByRole("group", { name: "Adultos", exact: true }).getByRole("button", { name: "Sumar uno" })).toBeDisabled();
  await page.getByLabel("Nombre", { exact: true }).fill("Sol");
  await page.getByLabel("Apellido", { exact: true }).fill("Creador");
  await page.getByLabel("Codigo de pais").selectOption("+54");
  await page.getByLabel("Telefono", { exact: true }).fill("9 294 400 0000");
  await page.getByLabel("Derivado por (opcional)").selectOption({ label: pricingAgency });
  await page.getByRole("radiogroup", { name: "Moneda del precio" }).getByRole("radio", { name: /USD/ }).check();
  await page.getByLabel("Precio total del ida y vuelta (USD)").fill("21,01");
  await expect(page.locator("aside .price")).toHaveText(/^US\$\s*21,01$/);
  await page.locator("aside").getByRole("button", { name: "Reservar ida y vuelta" }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  const code = new URL(page.url()).pathname.split("/").at(-1)!;
  const { roundTripId } = await db.reservation.findUniqueOrThrow({ where: { code } });
  expect(roundTripId).toBeTruthy();
  const legs = await db.reservation.findMany({ where: { roundTripId: roundTripId! }, include: { airportDetails: true, payment: true } });
  expect(legs).toHaveLength(2);
  for (const direction of directions) {
    const amountCents = direction === "ARRIVAL" ? 1050 : 1051;
    expect(legs.find(leg => leg.airportDetails?.direction === direction)).toMatchObject({
      passengerCount: 3, halfFareCount: 1, freeFareCount: 1, airportDetails: { sportsLuggageCount: 1 },
      referredBy: pricingAgency, totalCents: amountCents, currency: "USD", payment: { amountCents, currency: "USD" }
    });
    expect(legs.find(leg => leg.airportDetails?.direction === direction)?.airportDetails).toMatchObject({
      flightNumber: direction === "ARRIVAL" ? arrivalNumber : numbers.DEPARTURE, pickupAddress: address, pickupLatitude: point[0], pickupLongitude: point[1]
    });
  }
});

test("la sucursal se guarda como destino y también como origen al volver desde el mismo lugar", { tag: "@alta-aeropuerto" }, async ({ page }) => {
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
  await page.locator('[data-campo="ARRIVAL"]').click();
  await page.locator(".trip-search-flight").filter({ hasText: numbers.ARRIVAL }).click();
  await page.getByRole("link", { name: /Agregar vuelta/ }).click();
  await page.locator(".trip-search-flight").filter({ hasText: numbers.DEPARTURE }).click();
  await expect(page.getByRole("button", { name: /Usar mi ubicación actual/ })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Ir a la sucursal" }).check();
  await page.getByRole("button", { name: /Sí, el mismo lugar/ }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Sol");
  await page.getByLabel("Apellido", { exact: true }).fill("Sucursal");
  await page.getByLabel("Codigo de pais").selectOption("+54");
  await page.getByLabel("Telefono", { exact: true }).fill("9 294 400 0000");
  await page.locator(".checkout-summary").getByRole("button", { name: "Reservar ida y vuelta", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  const code = new URL(page.url()).pathname.split("/").at(-1)!;
  const { roundTripId } = await db.reservation.findUniqueOrThrow({ where: { code } });
  expect(roundTripId).toBeTruthy();
  const legs = await db.reservation.findMany({ where: { roundTripId }, include: { airportDetails: true } });
  expect(legs).toHaveLength(2);
  for (const leg of legs) {
    expect(leg.airportDetails).toMatchObject({ pickupName: office.label, pickupAddress: office.address,
      pickupLatitude: office.point[0], pickupLongitude: office.point[1] });
  }
});

test("cargar un vuelo en el modal conserva la elección al cancelar y actualiza el resumen al guardar", { tag: "@alta-aeropuerto" }, async ({ page }) => {
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=DEPARTURE&date=${day}`);
  await page.locator('[data-campo="DEPARTURE"]').click();
  await page.locator(".trip-search-flight").filter({ hasText: numbers.DEPARTURE }).click();
  const choice = page.getByRole("checkbox", { name: /Privada · nave exclusiva/ });
  const trigger = page.getByRole("button", { name: "Mi vuelo no está en la lista (vuelo privado)" });
  const labelBox = await page.locator("label").filter({ has: choice }).boundingBox();
  const buttonBox = await trigger.boundingBox();
  expect(buttonBox!.x).toBeGreaterThanOrEqual(labelBox!.x + labelBox!.width);
  expect(buttonBox!.y).toBeLessThan(labelBox!.y + labelBox!.height);
  await trigger.click();
  const modal = page.getByRole("dialog", { name: "Vuelo privado", exact: true });
  const number = modal.getByLabel("Número de vuelo o matrícula");
  await expect(number).toBeFocused();
  await number.fill("LV-ABC");
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.locator(".checkout-summary")).toContainText(numbers.DEPARTURE);

  await trigger.click();
  await expect(number).toHaveValue("");
  await number.fill("LV-ABC");
  await modal.getByRole("textbox", { name: "Hora de salida" }).fill("1430");
  await modal.getByRole("textbox", { name: "Coordinar recorrida" }).fill("1217");
  await modal.getByLabel("A dónde va (opcional)").fill("Mendoza");
  await modal.getByRole("button", { name: "Guardar vuelo" }).click();
  await expect(modal).toBeHidden();
  await expect(choice).not.toBeChecked();
  await expect(page.locator(".checkout-summary")).toContainText("LV-ABC");
  await expect(page.locator(".checkout-summary")).toContainText("14:30");
  await expect(page.locator(".checkout-summary")).toContainText("Mendoza");
  await expect(page.locator(".checkout-summary")).toContainText("Inicio de recorrida: 12:17");
  await page.getByRole("checkbox", { name: "Salir desde la sucursal" }).check();
  await page.getByLabel("Nombre", { exact: true }).fill("Sol");
  await page.getByLabel("Apellido", { exact: true }).fill("Recorrida");
  await page.getByLabel("Codigo de pais").selectOption("+54");
  await page.getByLabel("Telefono", { exact: true }).fill("9 294 400 0000");
  await page.locator("aside").getByRole("button", { name: "Reservar", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  const code = new URL(page.url()).pathname.split("/").at(-1)!;
  const saved = await db.reservation.findUniqueOrThrow({ where: { code }, include: { airportDetails: { include: { flight: true } } } });
  expect(saved.airportDetails?.flight?.pickupStartOverrideAt).toEqual(new Date(day + "T12:17:00-03:00"));
});

test("el buscador privado encuentra un departamento del relevamiento y un nombre comercial sin cambiar su ubicación", async ({ page }) => {
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
  await page.getByRole("checkbox", { name: /Privada · nave exclusiva/ }).check();
  const destino = page.getByRole("combobox", { name: "Destino 1" });
  await destino.fill("Raíz Sureña");
  await page.getByRole("option", { name: /Departamento Raíz Sureña.*3 de Caballería 448/ }).click();
  await expect(destino).toHaveValue(/Departamento Raíz Sureña/);
  await expect(page.locator(".leaflet-marker-icon")).toBeVisible();
  await destino.fill("Amonite Apart y Spa");
  const options = page.getByRole("listbox", { name: "Sugerencias de lugares" }).getByRole("option");
  await expect(options.filter({ hasText: /Amonite/ })).toHaveCount(1);
  await options.filter({ hasText: /Amonite/ }).click();
  await expect(destino).toHaveValue(/Amonite Apart 3/);
  await expect(page.locator(".leaflet-marker-icon")).toBeVisible();
});

for (const service of ["privado", "especial"]) test(`el buscador ${service} comparte Piedra del Águila, la represa y la esquina de Perito Moreno`, async ({ page }) => {
  if (service === "privado") {
    await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
    await page.getByRole("checkbox", { name: /Privada · nave exclusiva/ }).check();
  } else {
    await page.goto(`/admin/reservas/nueva?servicio=especial&date=${day}`);
  }
  const field = page.getByRole("combobox", { name: service === "privado" ? "Destino 1" : "Hasta", exact: true });
  const cases = [
    { query: "Piedra del Aguila", label: /^Piedra del Águila$/ },
    { query: "La represa", label: /^Represa Piedra del Águila$/ },
    { query: "P. Moreno y Los Robles", label: /^Perito Moreno y Los Robles, San Martín de los Andes/ }
  ];
  for (const { query, label } of cases) {
    const response = page.waitForResponse(res => res.url().endsWith("/api/v1/airport/address") && res.request().postDataJSON()?.address === query);
    await field.fill(query);
    const result = await response;
    expect(result.request().postDataJSON()?.scope).toBe("private");
    expect(result.ok()).toBe(true);
    const { matches } = await result.json();
    expect(matches.find((match: { label: string }) => label.test(match.label))?.point).toEqual(expect.any(Array));
    await page.getByRole("option", { name: label }).first().click();
    await expect(field).toHaveValue(label);
    await expect(page.getByRole("region", { name: "Mapa del punto del traslado" }).locator(".leaflet-marker-icon")).toBeVisible();
  }
});

const riverRanch = { lodgingId: "local-patagonia-river-ranch", point: [-40.0917636, -70.9219849], label: /The River Ranch by PRG/, area: "Chimehuín" };
for (const { query, lodgingId, point, label, area } of [
  { query: "River Ranch", ...riverRanch },
  { query: "PRG", ...riverRanch },
  { query: "Limay River Ranch", lodgingId: "local-limay-river-ranch", point: [-39.882065, -69.8114461], label: /Limay River Ranch/, area: "Piedra del Águila" }
]) test(`el buscador privado ubica ${query} en el marcador del lodge sin arrastrar el mapa`, async ({ page }) => {
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
  await page.getByRole("checkbox", { name: /Privada · nave exclusiva/ }).check();
  const destino = page.getByRole("combobox", { name: "Destino 1" });
  const response = page.waitForResponse(r => r.url().endsWith("/api/v1/airport/address") && r.request().postDataJSON()?.address === query && r.request().postDataJSON()?.kind === "suggestions");
  await destino.fill(query);
  const data = await (await response).json();
  expect(data.matches[0]).toMatchObject({ lodgingId, point });
  const ranch = page.getByRole("option", { name: label });
  await expect(ranch).toHaveCount(1);
  await expect(ranch).toContainText(area);
  await expect(page.getByRole("listbox", { name: "Sugerencias de lugares" }).getByRole("option").filter({ hasText: /Australia|Nevada|Montana/ })).toHaveCount(0);
  await ranch.click();
  await expect(destino).toHaveValue(label);
  await expect(page.getByText("No encontramos el punto exacto. Marcalo en el mapa o anotá la dirección.")).toHaveCount(0);
  await expect(page.locator('.leaflet-marker-icon')).toBeVisible();
});

for (const mode of ["privado", "compartido", "de ida y vuelta"]) test(`el mapa ${mode} es alto y permite acercar y alejar con la rueda`, async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", route => route.fulfill({
    contentType: "image/png",
    body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=", "base64")
  }));
  const direction = mode === "compartido" ? "DEPARTURE" : "ARRIVAL";
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=${direction}&date=${day}`);
  const place = page.getByRole("combobox", { name: mode === "privado" ? "Destino 1" : "Hotel, cabaña o dirección" });
  let initialZoom = 14;
  if (mode === "privado") {
    await page.getByRole("checkbox", { name: /Privada · nave exclusiva/ }).check();
  } else {
    await page.locator(`[data-campo="${direction}"]`).click();
    await page.locator(".trip-search-flight").filter({ hasText: numbers[direction] }).click();
    if (mode === "de ida y vuelta") {
      await page.getByRole("link", { name: /Agregar vuelta/ }).click();
      await page.locator(".trip-search-flight").filter({ hasText: numbers.DEPARTURE }).click();
    }
    await place.fill("River Ranch");
    await page.getByRole("option", { name: /The River Ranch by PRG/ }).click();
    initialZoom = 18;
  }
  const map = page.getByRole("region", { name: "Mapa del punto del traslado" });
  await expect(map).toBeVisible();
  if (mode !== "privado") await expect(map.locator(".leaflet-marker-icon")).toBeVisible();
  const heightInViewports = await map.evaluate(element => element.clientHeight / window.innerHeight);
  expect(heightInViewports).toBeGreaterThanOrEqual(0.65);

  const tiles = (zoom: number) => map.locator(`.leaflet-tile-loaded[src*="openstreetmap.org/${zoom}/"]`).first();
  await expect(tiles(initialZoom)).toBeAttached();
  await page.addStyleTag({ content: "html { scroll-behavior: auto; }" });
  await map.scrollIntoViewIfNeeded();
  await map.hover({ position: { x: 120, y: 100 } });
  const scrollBeforeZoom = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, -50);
  await expect(tiles(initialZoom + 1)).toBeAttached();
  await expect(map.locator(".leaflet-zoom-anim")).toHaveCount(0);
  await page.mouse.wheel(0, 50);
  await expect(tiles(initialZoom + 1)).toHaveCount(0);
  await expect(tiles(initialZoom)).toBeAttached();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBeforeZoom);

  await place.hover();
  const scrollBeforeFormScroll = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollBeforeFormScroll);
});

test("busca una puerta del catálogo local en un traslado privado antes de elegir el vuelo", async ({ page }) => {
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
  await page.getByRole("checkbox", { name: /Privada · nave exclusiva/ }).check();
  const destino = page.getByRole("combobox", { name: "Destino 1" });
  const response = page.waitForResponse(r => r.url().endsWith("/api/v1/airport/address") && r.request().postDataJSON()?.address === "Eduardo Elordi 456");
  await destino.fill("Eduardo Elordi 456");
  expect((await response).status()).toBe(200);
  await page.getByRole("option", { name: "Eduardo Elordi 456, San Martín de los Andes", exact: true }).click();
  await expect(destino).toHaveValue("Eduardo Elordi 456, San Martín de los Andes");
  await expect(page.locator('.leaflet-marker-icon')).toBeVisible();
});

test("al activar el privado permite elegir un punto fuera del país antes del vuelo", async ({ page }) => {
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&sentido=ARRIVAL&date=${day}`);
  await page.getByRole("checkbox", { name: /Privada · nave exclusiva/ }).check();
  const destino = page.getByRole("combobox", { name: "Destino 1" });
  await expect(destino).toBeVisible();
  await destino.fill("Temuco");
  await page.getByRole("option", { name: "Temuco", exact: true }).click();
  await expect(page.locator(".leaflet-marker-icon")).toBeVisible();
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  await expect(page.locator('[data-private-panel="paradas-ida"]')).toContainText("Temuco");
  await page.getByRole("button", { name: "Mi vuelo no está en la lista (vuelo privado)" }).click();
  await page.getByLabel("Número de vuelo o matrícula").fill("LV-ABC");
  await page.getByRole("textbox", { name: "Hora de llegada" }).fill("1430");
  await page.getByRole("button", { name: "Guardar vuelo" }).click();
  await page.getByRole("button", { name: "Editar vuelo privado · LV-ABC · 14:30" }).click();
  await expect(page.getByLabel("Número de vuelo o matrícula")).toHaveValue("LV-ABC");
  await page.getByRole("button", { name: "Volver a elegir de la lista" }).click();
  await expect(page.locator('[data-private-panel="paradas-ida"]')).toContainText("Temuco");
});

test("el traslado se hace privado al elegir Villa Traful en cualquiera de los extremos", async ({ page }) => {
  await page.goto(`/admin/reservas/nueva?servicio=aeropuerto&date=${day}`);
  const mode = page.getByRole("checkbox", { name: /nave exclusiva/ });
  await expect(mode).not.toBeChecked();
  await elegirLugar(page, "desde", "Traful", "Villa Traful");
  await expect(mode).toBeChecked();
  await expect(mode).toBeEnabled();
  await expect(page.locator('[data-campo="DEPARTURE"]')).toBeVisible();
  await expect(page.getByRole("link", { name: /Agregar vuelta/ })).not.toContainText("por persona");
  await mode.uncheck();
  await expect(page.getByRole("button", { name: "Desde", exact: true })).toContainText("San Martín de los Andes");
  await expect(page.getByRole("button", { name: "Hacia", exact: true })).toContainText("Aeropuerto Chapelco");
  await expect(mode).not.toBeChecked();
  await elegirLugar(page, "desde", "Traful", "Villa Traful");
  await expect(mode).toBeChecked();
  await page.getByRole("button", { name: "Invertir origen y destino" }).click();
  await expect(page.getByRole("button", { name: "Hacia", exact: true })).toContainText("Villa Traful");
  await expect(page.locator('[data-campo="ARRIVAL"]')).toBeVisible();
  await page.reload();
  await expect(mode).toBeChecked();
  await expect(mode).toBeEnabled();

  await mode.uncheck();
  await expect(page.getByRole("button", { name: "Desde", exact: true })).toContainText("Aeropuerto Chapelco");
  await expect(page.getByRole("button", { name: "Hacia", exact: true })).toContainText("San Martín de los Andes");
  await page.reload();
  await expect(mode).not.toBeChecked();
  await expect(mode).toBeEnabled();
  const privado = page.getByRole("button", { name: "Aeropuerto Privado", exact: true, pressed: true });
  await expect(privado).toHaveCount(0);
  await mode.check();
  await expect(privado).toBeVisible();
  await expect(page.getByRole("button", { name: "Crear reserva privada" })).toBeVisible();
  await mode.uncheck();
  await expect(privado).toHaveCount(0);

  await elegirLugar(page, "hacia", "Bariloche", "San Carlos de Bariloche");
  await expect(mode).toBeEnabled();
  await page.getByRole("button", { name: "Cambiar base del recorrido" }).click();
  await page.getByRole("button", { name: "Hacia", exact: true }).click();
  await page.getByRole("combobox", { name: "Buscar destino" }).fill("Paraje sin base registrada");
  await page.getByRole("button", { name: "Otra localidad Traslado privado de aeropuerto" }).click();
  await expect(page.getByRole("button", { name: "Hacia", exact: true })).toContainText("Otra localidad");
  await expect(privado).toBeVisible();
  await expect(mode).toBeChecked();
  await mode.uncheck();
  await expect(privado).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Hacia", exact: true })).toContainText("San Martín de los Andes");
});

for (const direction of directions) {
  test(`reemplaza Chapelco directamente en el traslado privado de ${direction}`, async ({ page }) => {
    const arrives = direction === "ARRIVAL";
    if (arrives) await page.setViewportSize({ width: 390, height: 844 });
    const from = arrives ? "CPC" : "San Carlos de Bariloche";
    const to = arrives ? "San Carlos de Bariloche" : "CPC";
    const params = new URLSearchParams({ servicio: "aeropuerto", origenLugar: from, destinoLugar: to, date: day });
    await page.goto("/admin/reservas/nueva?" + params);
    const services = page.locator(".alta-pagina").getByRole("group", { name: "Servicios", exact: true });
    await expect(services.getByRole("button", { name: "Aeropuerto Privado", pressed: true })).toBeVisible();
    const privatePanel = page.getByRole("region", { name: "Recorrido y servicio" });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    const topGap = (await privatePanel.boundingBox())!.y - (await services.boundingBox())!.y;
    const airportButton = page.getByRole("button", { name: arrives ? "Desde" : "Hacia", exact: true });
    await expect(airportButton).toContainText("Aeropuerto Chapelco");
    await airportButton.click();
    const search = page.getByRole("combobox", { name: arrives ? "Buscar origen" : "Buscar destino" });
    await expect(search).toBeFocused();
    await search.press("Escape");
    await expect(airportButton).toBeFocused();
    await airportButton.click();
    await search.fill("Neuquén");
    await page.getByRole("option", { name: /^Neuquén/ }).click();
    await expect(page.getByRole("button", { name: "Viajes especiales", pressed: true })).toBeVisible();
    await expect(services.getByText("Privado", { exact: true })).toBeHidden();
    const specialPanel = page.getByRole("region", { name: "Fechas e itinerario" });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    const nextGap = (await specialPanel.boundingBox())!.y - (await services.boundingBox())!.y;
    expect(Math.abs(nextGap - topGap)).toBeLessThanOrEqual(2);
    await expect(page.getByRole("combobox", { name: "Desde", exact: true })).toHaveValue(arrives ? "Neuquén" : from);
    await expect(page.getByRole("combobox", { name: "Hasta", exact: true })).toHaveValue(arrives ? to : "Neuquén");
    await expect(page.locator(".trip-search-leg")).toHaveCount(0);
  });
}

test("cambia el aeropuerto de la vuelta y conserva la parada elegida para ese tramo", async ({ page }) => {
  const params = new URLSearchParams({ servicio: "aeropuerto", origenLugar: "CPC", destinoLugar: "Bariloche",
    tramos: "ida-y-vuelta", date: day });
  await page.goto("/admin/reservas/nueva?" + params);
  const vuelta = page.locator('[data-private-leg="vuelta"]');
  await vuelta.getByRole("button", { name: "Desde", exact: true }).click();
  const stop = "Hostería del muelle";
  await page.getByRole("combobox", { name: "Origen 1" }).fill(stop);
  await page.getByRole("button", { name: "Anotar dirección", exact: true }).click();
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  await vuelta.getByRole("button", { name: "Hacia", exact: true }).click();
  const destination = "Paraje La Esperanza";
  await page.getByRole("combobox", { name: "Buscar destino" }).fill(destination);
  await page.getByRole("button", { name: `Usar «${destination}» Viaje especial` }).click();
  await expect(page.getByRole("button", { name: "Viajes especiales", pressed: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Desde", exact: true })).toHaveValue(stop);
  await expect(page.getByRole("combobox", { name: "Hasta", exact: true })).toHaveValue(destination);
});

test("una parada elegida fuera de la base antes del vuelo se guarda en su tramo privado", { tag: "@alta-privado" }, async ({ page }) => {
  const stops = { ARRIVAL: "Hostería del lago, Pucón, Chile", DEPARTURE: "Muelle de Villa Traful" };
  const point = [-39.277, -71.975];
  await page.route("**/api/v1/airport/address", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: {} });
    const query = route.request().postDataJSON();
    const matches = query.scope === "private" && query.address === "Hostería del lago"
      ? [{ source: "photon", label: stops.ARRIVAL, point, precision: "exact", approximate: false }] : [];
    return route.fulfill({ json: { matches } });
  });
  const params = new URLSearchParams({ origenLugar: "CPC", destinoLugar: "Traful", date: day });
  await page.goto("/admin/reservas/nueva?" + params);
  const destino = page.getByRole("combobox", { name: "Destino 1" });
  await destino.fill("Hostería del lago");
  await page.getByRole("option", { name: stops.ARRIVAL, exact: true }).click();
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  await page.locator('[data-campo="ARRIVAL"]').click();
  await page.locator(".trip-search-flight").filter({ hasText: numbers.ARRIVAL }).click();
  await page.getByRole("link", { name: /Agregar vuelta/ }).click();
  await expect(page.locator('[data-private-panel="paradas-ida"]')).toContainText(stops.ARRIVAL);
  await page.locator(".trip-search-flight").filter({ hasText: numbers.DEPARTURE }).click();
  await page.locator('[data-private-panel="paradas-vuelta"]').click();
  const regreso = page.getByRole("combobox", { name: "Origen 1" });
  await expect(regreso).toHaveValue("");
  await regreso.fill(stops.DEPARTURE);
  await page.getByRole("button", { name: "Anotar dirección", exact: true }).click();
  await page.getByRole("button", { name: "Listo", exact: true }).click();
  await page.getByLabel(/Precio total del tramo de ida/).fill("80000");
  await page.getByLabel(/Precio total del tramo de vuelta/).fill("90000");
  await page.getByLabel("Referente del grupo", { exact: true }).fill("Prueba");
  await page.getByLabel("Nombre de referencia", { exact: true }).fill("Traful");
  await page.getByLabel("Codigo de pais").selectOption("+54");
  await page.getByLabel("Teléfono de contacto", { exact: true }).fill("9 294 400 0000");
  await page.getByRole("button", { name: "Crear reserva privada" }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  const code = new URL(page.url()).pathname.split("/").at(-1)!;
  const { roundTripId } = await db.reservation.findUniqueOrThrow({ where: { code } });
  expect(roundTripId).toBeTruthy();
  const legs = await db.reservation.findMany({ where: { roundTripId: roundTripId! }, include: { airportDetails: true } });
  expect(legs).toHaveLength(2);
  for (const direction of directions) {
    expect(legs.find(leg => leg.airportDetails?.direction === direction)).toMatchObject({
      totalCents: direction === "ARRIVAL" ? 8000000 : 9000000,
      airportDetails: { isPrivate: true, referenceName: "Traful", flightNumber: numbers[direction], privateStops: [{
        destination: stops[direction], passengers: 1, ...(direction === "ARRIVAL" && { point })
      }] }
    });
  }
});

for (const direction of directions) {
  test(`desde Viajes especiales reconoce Bariloche y Chapelco como privado de ${direction}`, async ({ page }) => {
    await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
    await page.goto(`/admin/reservas/nueva?servicio=especial&date=${day}`);
    const from = page.getByRole("combobox", { name: "Desde", exact: true });
    const to = page.getByRole("combobox", { name: "Hasta", exact: true });
    const arrives = direction === "ARRIVAL";
    const brc = "Aeropuerto de Bariloche";
    await from.fill(arrives ? "CPC" : brc);
    if (arrives) await expect(page.locator('[data-campo="ARRIVAL"]')).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("option", { name: arrives ? /^Aeropuerto Chapelco(?: · (?:Parada del recorrido|Viaje especial))?$/ : brc, exact: true }).click();
    await to.fill(arrives ? brc : "Aeropuerto de San Martín de los Andes");
    if (arrives) await page.getByRole("option", { name: brc, exact: true }).click();
    else {
      await expect(page.locator('[data-campo="DEPARTURE"]')).toHaveAttribute("aria-expanded", "true");
      await to.press("Tab");
    }
    await expect(page.getByRole("button", { name: "Viajes especiales", pressed: true })).toBeVisible();
    await expect(page.getByRole("form", { name: "Traslado privado de aeropuerto" })).toBeVisible();
    await expect(arrives ? to : from).toHaveValue(brc);
    const chooser = page.locator(`[data-campo="${direction}"]`);
    if (await chooser.getAttribute("aria-expanded") !== "true") await chooser.click();
    await page.locator(".trip-search-flight").filter({ hasText: numbers[direction] }).click();
    await expect(chooser).toContainText(numbers[direction]);
    await page.getByLabel(/Precio total del tramo de ida/).fill("85000");
    await page.getByLabel("Referente del grupo", { exact: true }).fill("Prueba");
    await page.getByLabel("Nombre de referencia", { exact: true }).fill("Bariloche");
    await page.getByLabel("Codigo de pais").selectOption("+54");
    await page.getByLabel("Teléfono de contacto", { exact: true }).fill("9 294 400 0000");
    await page.getByRole("button", { name: "Crear reserva privada" }).click();
    await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
    const code = new URL(page.url()).pathname.split("/").at(-1)!;
    const saved = await db.reservation.findUniqueOrThrow({ where: { code }, include: { airportDetails: true } });
    expect(saved.airportDetails).toMatchObject({ isPrivate: true, direction, flightNumber: numbers[direction],
      privateStops: [{ destination: brc, passengers: 1, point: [-41.15, -71.1667] }] });
    await page.goto(`/admin/viajes-especiales?q=${numbers[direction]}`);
    const row = page.locator(`[data-trip="airport:${saved.id}"]`).filter({ hasText: numbers[direction] });
    await expect(row).toHaveCount(1);
    await expect(row.getByRole("link", { name: /Ver reserva/ })).toHaveAttribute("href", `/admin/reservas/${code}`);
    await page.goto(`/admin/viajes-especiales/dia?fecha=${day}`);
    await expect(page.locator(`tr a[href="/admin/reservas/${code}"]`).first()).toBeVisible();
  });
}

for (const direction of directions) {
  const departure = direction === "DEPARTURE";
  test(departure ? "privado de madrugada coordina la recorrida el día anterior" : "arribo privado por agencia admite reintentar una respuesta perdida",
    { tag: "@alta-privado" }, async ({ page }) => {
      const place = departure ? "Muelle de Quila Quina" : "Cabañas del Lago, Aluminé";
      const agency = "Agencia " + run;
      const number = ("LV-" + run.slice(0, 5) + direction[0]).toUpperCase();
      if (!departure) await db.referralAgency.create({ data: { name: agency, nameKey: agency.toLowerCase() } });
      await page.goto("/admin/reservas/nueva?" + new URLSearchParams({ servicio: "aeropuerto", sentido: direction, date: day }));
      await page.getByRole("checkbox", { name: /Privada · nave exclusiva/ }).check();
      await page.getByRole("button", { name: /Mi vuelo no está en la lista/ }).click();
      const modal = page.getByRole("dialog", { name: "Vuelo privado", exact: true });
      await modal.getByLabel("Número de vuelo o matrícula").fill(number);
      await modal.getByRole("textbox", { name: departure ? "Hora de salida" : "Hora de llegada" }).fill("0120");
      const pickup = modal.getByRole("textbox", { name: "Coordinar recorrida" });
      if (departure) await pickup.fill("2345");
      else await expect(pickup).toHaveCount(0);
      await modal.getByRole("button", { name: "Guardar vuelo" }).click();

      await page.getByLabel("Referente del grupo", { exact: true }).fill("Mar");
      await page.getByLabel("Nombre de referencia", { exact: true }).fill(number);
      await page.getByLabel("Codigo de pais").selectOption("+54");
      await page.getByLabel("Teléfono de contacto", { exact: true }).fill("9 294 400 0000");
      const save = page.getByRole("button", { name: "Crear reserva privada" });
      await save.click();
      await expect(page.getByText(/Elegí el lugar de cada parada/)).toBeVisible();
      await page.getByRole("combobox", { name: departure ? "Origen 1" : "Destino 1" }).fill(place);
      await page.getByRole("button", { name: "Anotar dirección", exact: true }).click();
      await page.getByRole("button", { name: "Listo", exact: true }).click();
      if (departure) await page.getByLabel(/Precio total del tramo de ida/).fill("18000,01");
      else {
        await page.getByLabel("Derivado por (opcional)").selectOption({ label: agency });
        await page.getByRole("radiogroup", { name: "Moneda del precio" }).getByRole("radio", { name: /USD/ }).check();
        await expect(page.getByLabel("Precio total del tramo de ida (USD)")).toHaveAttribute("placeholder", "0");
      }
      const keys: string[] = [];
      if (!departure) {
        await page.route("**/api/v1/airport/reservations?source=admin", async route => {
          keys.push(route.request().postDataJSON().idempotencyKey);
          if (keys.length > 1) return route.continue();
          const response = await route.fetch();
          expect(response.ok(), await response.text()).toBe(true);
          await route.fulfill({ status: 503, json: { error: { message: "Respuesta interrumpida" } } });
        });
        await save.click();
        await expect(page.getByText("Respuesta interrumpida")).toBeVisible();
      }
      await save.click();
      await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
      const bookings = await db.reservation.findMany({ where: { airportDetails: { referenceName: number } }, include: { payment: true, airportDetails: { include: { flight: true } } } });
      const cents = departure ? 1800001 : 0;
      const currency = departure ? "ARS" : "USD";
      expect(bookings).toHaveLength(1);
      expect(bookings[0]).toMatchObject({ totalCents: cents, currency, payment: { amountCents: cents, currency }, referredBy: departure ? null : agency, airportDetails: {
        direction, isPrivate: true, flightNumber: number, privateStops: [{ destination: place, passengers: 1 }]
      } });
      if (departure) {
        const previousNight = new Date(new Date(day + "T23:45:00-03:00").getTime() - 86400000);
        expect(bookings[0].airportDetails?.flight?.pickupStartOverrideAt).toEqual(previousNight);
      } else {
        expect(keys).toHaveLength(2);
        expect(keys[0]).toBeTruthy();
        expect(keys[1]).toBe(keys[0]);
      }
    });
}

test("especial con paseo y dos vuelos se ve una vez y conserva los importes de aeropuerto", async ({ page }) => {
  const client = "Catedral" + run.replace(/[0-9]/g, "z");
  const original = await db.specialTrip.count();
  await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
  await page.goto(`/admin/reservas/nueva?servicio=especial&date=${day}&origenEspecial=cpc&destinoEspecial=Bariloche`);
  const row = (i: number) => page.getByRole("group", { name: "Tramo " + i, exact: true });
  const flight = (direction: typeof directions[number]) => page.locator(".trip-search-flight").filter({ hasText: numbers[direction] });
  const bar = page.locator(".private-trip-bar");
  await expect(flight("ARRIVAL")).toBeVisible();
  await page.setViewportSize({ width: 1500, height: 1200 });
  await bar.screenshot({ path: test.info().outputPath("vuelos.png") });
  await flight("ARRIVAL").click();
  await page.getByRole("button", { name: "Agregar parada", exact: true }).click();
  await row(2).getByLabel("Hasta", { exact: true }).fill("Cerro Catedral");
  await row(2).getByLabel("Fecha", { exact: true }).fill(day);
  await row(2).getByLabel("Paseo").check();
  await page.getByRole("button", { name: "Agregar vuelta", exact: true }).click();
  await expect(row(3).getByLabel("Desde", { exact: true })).toHaveValue("Bariloche");
  await flight("DEPARTURE").click();
  await bar.screenshot({ path: test.info().outputPath("especial-privado.png") });
  await page.setViewportSize({ width: 390, height: 1600 });
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const width = await row(1).evaluate(el => el.clientWidth);
  await expect.poll(() => row(1).locator("[data-campo]").evaluate(el => el.clientWidth)).toBeGreaterThan(width * 0.9);
  await bar.screenshot({ path: test.info().outputPath("especial-privado-celular.png") });
  await page.getByLabel("Pasajeros", { exact: true }).fill("3");
  await page.getByLabel(/Precio total del tramo de ida/).fill("80000");
  await page.getByLabel(/Precio total del tramo de vuelta/).fill("90000");
  await page.getByLabel("Referente del grupo", { exact: true }).fill("Ana");
  await page.getByLabel("Nombre de referencia", { exact: true }).fill(client);
  await page.getByLabel("Codigo de pais").selectOption("+54");
  await page.getByLabel("Teléfono de contacto", { exact: true }).fill("9 294 400 0000");
  await page.getByRole("button", { name: "Crear reserva privada" }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  const code = page.url().split("/").at(-1)!;
  const ida = await db.reservation.findUniqueOrThrow({ where: { code }, include: { airportDetails: true } });
  expect(ida.roundTripId).toBeTruthy();
  expect(ida.airportDetails?.privateItinerary).toMatchObject([{ legKind: "outing", origin: "Bariloche", destination: "Cerro Catedral" }]);
  const tickets = await db.reservation.findMany({ where: { roundTripId: ida.roundTripId }, include: { airportDetails: { include: { flight: true } } } });
  expect(tickets).toHaveLength(2);
  expect(tickets.map(r => r.airportDetails?.flight?.number)).toEqual(expect.arrayContaining(Object.values(numbers)));
  expect(tickets.every(r => r.airportDetails?.isPrivate && r.passengerCount === 3)).toBe(true);
  expect(tickets.reduce((total, r) => total + r.totalCents, 0)).toBe(17000000);
  expect(await db.specialTrip.count()).toBe(original);
  await page.goto(`/admin/viajes-especiales?q=${client}`);
  await expect(page.locator("[data-trip]")).toHaveCount(1);
  await expect(page.locator("[data-trip]")).toContainText("Cerro Catedral");
  await expect(page.locator("[data-trip]")).toContainText(numbers.DEPARTURE);
  await page.goto(`/admin/viajes-especiales/mes?mes=${day.slice(0, 7)}&q=${client}`);
  await page.locator(`a[href="/admin/reservas/${code}"]:visible`).first().click();
  await expect(page).toHaveURL(new RegExp("/admin/reservas/" + code));
});

test("detecta CPC en una parada posterior y conserva la salida del primer tramo terrestre", async ({ page }) => {
  const previous = new Date(new Date(day).getTime() - 86400000).toISOString().slice(0, 10);
  await page.route("**/api/v1/airport/address", route => route.fulfill({ json: { matches: [] } }));
  await page.goto(`/admin/reservas/nueva?servicio=especial&date=${previous}&origenEspecial=Bariloche&destinoEspecial=Villa+Traful`);
  await page.getByRole("textbox", { name: "Salida", exact: true }).fill(previous + "T08:10");
  await page.getByRole("button", { name: "Agregar parada", exact: true }).click();
  const row = page.getByRole("group", { name: "Tramo 2" });
  await row.getByLabel("Fecha", { exact: true }).fill(day);
  await row.getByLabel("Hasta", { exact: true }).fill("Aviador Carlos Campos");
  await expect(row.locator('[data-campo="DEPARTURE"]')).toHaveAttribute("aria-expanded", "true");
  await page.locator(".trip-search-flight").filter({ hasText: numbers.DEPARTURE }).click();
  await page.getByLabel("Referente del grupo", { exact: true }).fill("Sol");
  await page.getByLabel("Nombre de referencia", { exact: true }).fill("Montaña");
  await page.getByLabel("Codigo de pais").selectOption("+54");
  await page.getByLabel("Teléfono de contacto", { exact: true }).fill("9 294 400 0000");
  await page.getByRole("button", { name: "Crear reserva privada" }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\/ARC-/);
  const code = page.url().split("/").at(-1)!;
  const agenda = await db.specialAgenda.findFirstOrThrow({ where: { reservationCode: code } });
  expect(agenda.serviceDate.toISOString().slice(0, 10)).toBe(previous);
  expect(agenda.startMinutes).toBe(490);
  expect(agenda.endDate?.toISOString().slice(0, 10)).toBe(day);
  expect(agenda.legs).toMatchObject([{ origin: "Bariloche", destination: "Villa Traful" },
    { destination: "Aeropuerto Chapelco" }]);
});

test("la web pública incluye el vuelo en la cotización sin vender ni cobrar", async ({ page }) => {
  const original = await db.reservation.count();
  await page.goto(`/reservar?servicio=especial&date=${day}`);
  await page.getByRole("combobox", { name: "Desde", exact: true }).fill("CPC");
  await page.locator(".trip-search-flight").filter({ hasText: numbers.ARRIVAL }).click();
  const summary = page.locator(".checkout-summary");
  await expect(summary).toContainText("Vuelo " + numbers.ARRIVAL);
  await expect(summary).toContainText("A cotizar");
  const whatsapp = summary.locator('a[href*="wa.me"]');
  if (await whatsapp.count()) expect(decodeURIComponent((await whatsapp.getAttribute("href"))!)).toContain(numbers.ARRIVAL);
  expect(await db.reservation.count()).toBe(original);
});
