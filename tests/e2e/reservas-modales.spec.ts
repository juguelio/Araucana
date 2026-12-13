import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";
import sharp from "sharp";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createReservationShortCode } from "../../src/lib/booking/codes";

/**
 * Accesos directos del listado de reservas y sus modales de edición.
 */
if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID();
const email = `modales-${suffix}@example.com`;
const password = `Test-${suffix}`;
const codes = { pago: "", estado: "", comprobante: "", porValidar: "", borrar: "", editar: "", pagada: "", pagadaSinArchivo: "", pagadaPorConfirmar: "", quitarPago: "", cancelar: "", documentacion: "", precio: "", precioCero: "", precioSimultaneo: "", moneda: "", precioEnUsd: "", comprobanteUsd: "", bancoUsd: "" };

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Admin modales", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
  const route = await db.travelRoute.create({ data: { slug: `modales-${suffix}`, from: "Origen", to: "Destino", via: "Directo", durationMin: 60, priceCents: 1500000, category: "Argentina", description: "Prueba aislada", stops: [] } });
  const vehicle = await db.vehicle.create({ data: { name: `Modales ${suffix}`, seats: { create: Object.keys(codes).map((_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
  const day = new Date(Date.now() + 86400000 * 12).toISOString().slice(0, 10);
  const schedule = await db.schedule.create({ data: { routeId: route.id, vehicleId: vehicle.id, departureAt: new Date(`${day}T12:00:00-03:00`), arrivalAt: new Date(`${day}T13:00:00-03:00`), status: "OPEN" } });
  for (const key of Object.keys(codes) as Array<keyof typeof codes>) {
    const code = `ARC-2611-${randomUUID().replaceAll("-", "").toUpperCase()}`;
    const confirmada = key === "pagada" || key === "quitarPago" || key === "pagadaSinArchivo";
    const conComprobante = key === "pagada" || key === "quitarPago" || key === "porValidar" || key === "comprobanteUsd";
    const pagada = confirmada || key === "pagadaPorConfirmar";
    const totalCents = key === "precioEnUsd" ? 2500 : key === "precioCero" ? 0 : 1500000;
    const currency = key === "precioEnUsd" ? "USD" : "ARS";
    codes[key] = code;
    await db.reservation.create({ data: {
      code, shortCode: createReservationShortCode(), route: { connect: { id: route.id } }, schedule: { connect: { id: schedule.id } },
      bookingMode: key === "quitarPago" ? "CHARTER" : "SEATED",
      passengerCount: 1, status: confirmada || key === "precioCero" ? "CONFIRMED" : "PENDING_PAYMENT", totalCents, currency,
      passenger: { create: { firstName: "Modal", lastName: key, email: "modal@example.com", phone: "+5492944000000", documentType: "DNI", documentId: "30111222" } },
      payment: key === "precioCero" ? undefined : { create: {
        provider: "MANUAL", status: pagada ? "APPROVED" : "PENDING", amountCents: totalCents, currency,
        ...(key === "pagada" ? { method: "Transferencia", externalRef: "OP-2481" } : {}),
        ...(conComprobante ? { receiptBlobPathname: "local/pago.png", receiptFileName: "pago.png", receiptUploadedAt: new Date() } : {})
      } }
    } });
  }
});
test.afterAll(async () => { await db.$disconnect(); });

test.beforeEach(async ({ page }) => {
  await db.rateLimitHit.deleteMany();
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
});

async function fila(page: Page, code: string) {
  await page.goto(`/admin/reservas?code=${code}`);
  const row = page.getByRole("listitem").filter({ has: page.locator(`a[href="/admin/reservas/${code}"]`) });
  await expect(row).toHaveCount(1);
  return row;
}

async function comprobarSinScroll(modal: Locator) {
  await expect(modal).toBeInViewport({ ratio: 1 });
  expect(await modal.evaluate(el => ({ vertical: el.scrollHeight - el.clientHeight, horizontal: el.scrollWidth - el.clientWidth })))
    .toEqual({ vertical: 0, horizontal: 0 });
}

test("scroll continuo mantiene las acciones de reservas en ambas páginas y respeta el tamaño elegido", async ({ page }) => {
  const { scheduleId, routeId, passengerId } = await db.reservation.findUniqueOrThrow({ where: { code: codes.pago } });
  const extras = Array.from({ length: 12 }, () => ({
    code: randomUUID(), shortCode: createReservationShortCode(), scheduleId, routeId, passengerId,
    bookingMode: "SEATED", passengerCount: 1, status: "PENDING_PAYMENT", totalCents: 1500000
  }));
  await db.reservation.createMany({ data: extras });
  try {
    await page.goto(`/admin/reservas?scheduleId=${scheduleId}&pageSize=25`);
    const rows = page.locator("li.reservas-fila");
    const nav = page.getByRole("navigation", { name: "Paginación de reservas" });
    await expect(rows).toHaveCount(25);
    const first = await rows.first().locator(".reservas-fila-codigo").innerText();
    await nav.scrollIntoViewIfNeeded();
    const count = Object.keys(codes).length + extras.length;
    await expect(rows).toHaveCount(count);
    await expect(rows.first().locator(".reservas-fila-codigo")).toHaveText(first);
    expect(new Set(await rows.locator(".reservas-fila-codigo").allTextContents()).size).toBe(count);
    for (const row of [rows.first(), rows.last()]) {
      await row.getByRole("button", { name: /Ver estado y pago/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
    }
    await nav.getByRole("link", { name: "50", exact: true }).click();
    await expect(page).toHaveURL(/pageSize=50/);
    await expect(rows).toHaveCount(count);
    await expect(nav).toContainText("página 1 de 1");
  } finally {
    await db.reservation.deleteMany({ where: { code: { in: extras.map(r => r.code) } } });
  }
});

test("el precio se edita desde la fila, conserva los filtros y actualiza el importe pendiente", async ({ page }) => {
  const row = await fila(page, codes.precio);
  const trigger = row.getByRole("button", { name: /^Editar precio/ });
  await trigger.press("Enter");
  const modal = page.getByRole("dialog", { name: "Editar precio" });
  const input = modal.getByRole("textbox", { name: "Precio total (ARS)" });
  const guardar = modal.getByRole("button", { name: "Guardar precio" });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("15000");
  await expect(guardar).toBeDisabled();
  await comprobarSinScroll(modal);
  await page.setViewportSize({ width: 390, height: 844 });
  await comprobarSinScroll(modal);
  await input.fill("-10");
  await expect(modal.getByRole("alert")).toContainText("Ingresá un precio válido");
  await expect(guardar).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(input).toHaveValue("15000");
  await input.fill("17500,75");
  await guardar.click();
  await expect(modal).toHaveCount(0);
  await expect(trigger).toHaveText(/17\.500,75/);
  await expect(page.getByRole("status").filter({ hasText: "Precio actualizado." })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("code")).toBe(codes.precio);
  expect(await db.reservation.findUniqueOrThrow({ where: { code: codes.precio }, include: { payment: true } }))
    .toMatchObject({ status: "PENDING_PAYMENT", totalCents: 1750075, payment: { status: "PENDING", amountCents: 1750075 } });
});

test("una reserva confirmada en cero puede recibir un precio sin registrar un cobro", async ({ page }) => {
  const row = await fila(page, codes.precioCero);
  const trigger = row.getByRole("button", { name: /^Editar precio/ });
  await expect(trigger).toHaveText(/\$\s*0$/);
  await trigger.click();
  const modal = page.getByRole("dialog", { name: "Editar precio" });
  await modal.getByRole("textbox").fill("12000");
  await modal.getByRole("button", { name: "Guardar precio" }).click();
  await expect(trigger).toHaveText(/12\.000/);
  expect(await db.reservation.findUniqueOrThrow({ where: { code: codes.precioCero }, include: { payment: true } }))
    .toMatchObject({ status: "CONFIRMED", totalCents: 1200000, payment: null });
});

test("un precio modificado o un pago aprobado por otro operador quedan protegidos", async ({ page }) => {
  const where = { code: codes.precioSimultaneo };
  const row = await fila(page, where.code);
  const trigger = row.getByRole("button", { name: /^Editar precio/ });
  const modal = page.getByRole("dialog", { name: "Editar precio" });
  const input = modal.getByRole("textbox");
  const guardar = modal.getByRole("button", { name: "Guardar precio" });
  await trigger.click();
  await input.fill("13000");
  await db.reservation.update({ where, data: { totalCents: 1600000, payment: { update: { amountCents: 1600000 } } } });
  await guardar.click();
  await expect(modal.getByRole("alert")).toContainText("El precio cambió mientras editabas");
  await modal.getByRole("button", { name: "Cancelar" }).click();
  await expect(trigger).toHaveText(/16\.000/);
  await trigger.click();
  await expect(input).toHaveValue("16000");
  await input.fill("12500");
  await db.reservation.update({ where, data: { payment: { update: { status: "APPROVED" } } } });
  await guardar.click();
  await expect(modal.getByRole("alert")).toContainText("pago aprobado");
  await modal.getByRole("button", { name: "Cerrar" }).click();
  await expect(trigger).toHaveCount(0);
  await expect(row.locator(".reservas-fila-total")).toHaveText(/16\.000/);
  expect(await db.reservation.findUniqueOrThrow({ where, include: { payment: true } }))
    .toMatchObject({ totalCents: 1600000, payment: { status: "APPROVED", amountCents: 1600000 } });
});

test("el nombre abre el pasajero y la fila conserva el acceso al detalle por teclado", async ({ page }) => {
  const row = await fila(page, codes.pago);
  await expect(row.getByRole("link", { name: "Ver", exact: true })).toHaveCount(0);
  await expect(row.getByRole("button", { name: /Borrar/ })).toHaveCount(0);
  const pasajero = row.getByRole("button", { name: /^Editar pasajero y cantidades/ });
  await pasajero.getByText("Modal pago", { exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Editar pasajero" });
  await expect(modal.getByLabel("Nombre", { exact: true })).toHaveValue("Modal");
  await page.keyboard.press("Escape");
  await expect(pasajero).toBeFocused();
  await row.getByRole("link", { name: /^Ver reserva de Modal pago/ }).press("Enter");
  await expect(page).toHaveURL(new RegExp(`/admin/reservas/${codes.pago}$`));
});

async function reservaDeAeropuertoParaPasajeros(privada = false) {
  const token = randomUUID();
  const dia = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
  const route = await db.travelRoute.create({ data: {
    slug: "pasajeros-" + token, from: "Aeropuerto Chapelco (CPC)", to: "San Martín", via: "Directo", durationMin: 45,
    priceCents: 1200000, category: "Argentina", description: "Prueba aislada", stops: [], bookingMode: "AIRPORT", specialType: "ARRIVAL"
  } });
  const flight = await db.flight.create({ data: {
    number: "AR" + token.slice(0, 4).toUpperCase(), origin: "Aeroparque (AEP)", scheduledAt: new Date(dia + "T11:00:00-03:00")
  } });
  const stops = [{ destination: "Hotel Centro", passengers: 1, point: [-40.15, -71.35] }, { destination: "Cabañas del Lago", passengers: 1 }];
  return db.reservation.create({ data: {
    code: "ARC-TEST-" + token.toUpperCase(), shortCode: createReservationShortCode(), route: { connect: { id: route.id } },
    bookingMode: "AIRPORT", status: "CONFIRMED", passengerCount: privada ? 2 : 1, totalCents: 1200000,
    passenger: { create: { firstName: "Elena", lastName: "Lago", email: "", phone: "", documentType: "DNI", documentId: "" } },
    airportDetails: { create: { flightId: flight.id, flightNumber: flight.number, direction: "ARRIVAL", serviceDate: new Date(dia),
      ...(privada && { isPrivate: true, privateStops: stops }) } },
    payment: { create: { provider: "MANUAL", status: "APPROVED", amountCents: 1200000, currency: "ARS" } }
  } });
}

test("completa el DNI y ajusta las cantidades y el pago desde el listado filtrado", async ({ page }) => {
  const { id, code, passengerId } = await reservaDeAeropuertoParaPasajeros();
  const row = await fila(page, code);
  await row.getByText("Falta documento", { exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Editar pasajero" });
  const documento = modal.getByLabel(/Número de documento/);
  const guardar = modal.getByRole("button", { name: "Guardar cambios" });
  const entera = modal.getByRole("group", { name: "Pasajeros con tarifa completa" });
  const media = modal.getByRole("group", { name: /4 a 8 años/ });
  const gratis = modal.getByRole("group", { name: /Menores de 4 años/ });
  await expect(documento).toBeFocused();
  await expect(guardar).toBeDisabled();
  await comprobarSinScroll(modal);
  await page.setViewportSize({ width: 390, height: 844 });
  await comprobarSinScroll(modal);
  await documento.fill("12");
  await guardar.click();
  await expect(modal.getByText("Ingresá un DNI de 7 u 8 dígitos.")).toBeVisible();
  await documento.fill("12.345.678");
  await modal.getByLabel("Nombre", { exact: true }).fill("Elena María");
  await expect(modal.getByLabel("Codigo de pais")).toHaveValue("+54");
  await modal.getByLabel(/Teléfono/).fill("9 294 400 0000");
  await expect(entera.getByRole("button", { name: "Restar uno" })).toBeDisabled();
  await media.getByRole("button", { name: "Sumar uno" }).click();
  await expect(modal.getByText("2 lugares en total.")).toBeVisible();
  await gratis.getByRole("button", { name: "Sumar uno" }).click();
  await expect(modal.getByText("3 lugares en total.")).toBeVisible();
  const confirmar = modal.getByRole("checkbox", { name: /12.000.*18.000/ });
  await expect(confirmar).toBeVisible();
  await expect(guardar).toBeDisabled();
  await confirmar.check();
  await guardar.click();
  await expect(modal).toHaveCount(0);
  await expect(row.getByText("Elena María Lago", { exact: true })).toBeVisible();
  await expect(row.getByText("Falta documento")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Cambios guardados." })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("code")).toBe(code);
  expect(await db.reservation.findUniqueOrThrow({ where: { id }, include: { passenger: true, airportDetails: true, payment: true } }))
    .toMatchObject({ passengerCount: 3, halfFareCount: 1, freeFareCount: 1, totalCents: 1800000,
      passenger: { documentId: "12345678", firstName: "Elena María", phone: "+5492944000000" },
      airportDetails: { halfFareCount: 1 }, payment: { status: "APPROVED", amountCents: 1800000 } });
  expect((await db.auditLog.findFirstOrThrow({ where: { entity: "RESERVATION", entityId: id, action: "UPDATE" } })).changes)
    .toMatchObject({ passengerCount: { before: 1, after: 3 }, halfFareCount: { before: 0, after: 1 }, freeFareCount: { before: 0, after: 1 } });
  await row.getByText("3 lugares", { exact: true }).click();
  await expect(documento).toHaveValue("12345678");
  await expect(modal.getByLabel(/Teléfono/)).toHaveValue("92944000000");
  for (const grupo of [entera, media, gratis]) await expect(grupo.locator("strong")).toHaveText("1");
  await modal.getByLabel(/Email/).fill("elena@example.com");
  await guardar.click();
  await expect(modal).toHaveCount(0);
  expect((await db.passenger.findUniqueOrThrow({ where: { id: passengerId } })).email).toBe("elena@example.com");
});

test("separa el prefijo histórico y permite buscar país, pegar un internacional y borrar el teléfono", async ({ page }) => {
  const { code, passengerId } = await reservaDeAeropuertoParaPasajeros();
  const where = { id: passengerId };
  await db.passenger.update({ where, data: { phone: "0056 9 1234 5678" } });
  const row = await fila(page, code);
  const abrir = row.getByRole("button", { name: /^Editar pasajero/ });
  const modal = page.getByRole("dialog", { name: "Editar pasajero" });
  const prefijo = modal.getByLabel("Codigo de pais");
  const telefono = modal.getByLabel(/Teléfono/);
  const guardar = modal.getByRole("button", { name: "Guardar cambios" });
  await abrir.click();
  await expect(prefijo).toHaveValue("+56");
  await expect(telefono).toHaveValue("912345678");
  await expect(guardar).toBeDisabled();
  await modal.getByLabel("Nombre", { exact: true }).fill("Carolina");
  await guardar.click();
  await expect(modal).toHaveCount(0);
  expect((await db.passenger.findUniqueOrThrow({ where })).phone).toBe("0056 9 1234 5678");
  await abrir.click();
  await prefijo.click();
  await modal.getByPlaceholder("Buscar país o prefijo").fill("Uruguay");
  await modal.getByRole("option", { name: /Uruguay/ }).click();
  await telefono.fill("99 123 456");
  await guardar.click();
  await expect(modal).toHaveCount(0);
  expect((await db.passenger.findUniqueOrThrow({ where })).phone).toBe("+59899123456");
  await abrir.click();
  await telefono.fill("+44 7700 900123");
  await expect(prefijo).toHaveValue("+44");
  await guardar.click();
  await expect(modal).toHaveCount(0);
  expect((await db.passenger.findUniqueOrThrow({ where })).phone).toBe("+447700900123");
  await abrir.click();
  await expect(telefono).toHaveValue("7700900123");
  await telefono.fill("");
  await guardar.click();
  await expect(modal).toHaveCount(0);
  expect((await db.passenger.findUniqueOrThrow({ where })).phone).toBe("");
});

test("un cambio sin cupo conserva la cantidad y los datos del pasajero", async ({ page }) => {
  const row = await fila(page, codes.estado);
  await row.getByText("1 lugar", { exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Editar pasajero" });
  await modal.getByLabel("Apellido", { exact: true }).fill("Prueba");
  const entera = modal.getByRole("group", { name: "Pasajeros con tarifa completa" });
  await entera.getByRole("button", { name: "Sumar uno" }).click();
  await modal.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(modal.getByText(/No hay lugar en esa salida/)).toBeVisible();
  await modal.getByRole("button", { name: "Cerrar" }).click();
  await row.getByText("Modal estado", { exact: true }).click();
  await expect(entera.locator("strong")).toHaveText("1");
  await expect(modal.getByLabel("Apellido", { exact: true })).toHaveValue("estado");
});

test("una edición simultánea de las tarifas protege el grupo aunque ocupe los mismos lugares", async ({ page }) => {
  const { code, id } = await reservaDeAeropuertoParaPasajeros();
  const where = { id };
  await db.reservation.update({ where, data: { passengerCount: 2 } });
  const row = await fila(page, code);
  await row.getByRole("button", { name: /^Editar pasajero/ }).click();
  const modal = page.getByRole("dialog", { name: "Editar pasajero" });
  await modal.getByRole("group", { name: /Menores de 4 años/ }).getByRole("button", { name: "Sumar uno" }).click();
  await db.reservation.update({ where, data: { halfFareCount: 1 } });
  await modal.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(modal.getByRole("alert")).toContainText("Otro operador cambió el grupo");
  expect(await db.reservation.findUniqueOrThrow({ where })).toMatchObject({ passengerCount: 2, halfFareCount: 1, freeFareCount: 0 });
});

test("con un comprobante pendiente se puede corregir el titular y se explica el bloqueo de cantidades", async ({ page }) => {
  const row = await fila(page, codes.porValidar);
  await expect(row.getByRole("button", { name: /^Editar precio/ })).toHaveCount(0);
  await row.getByRole("button", { name: /^Editar pasajero y cantidades/ }).click();
  const modal = page.getByRole("dialog", { name: "Editar pasajero" });
  await expect(modal.getByText(/Validá el comprobante pendiente/)).toBeVisible();
  await expect(modal.getByRole("button", { name: "Sumar uno" })).toHaveCount(0);
  await modal.getByLabel("Nacionalidad").fill("Argentina");
  await modal.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(modal).toHaveCount(0);
  expect(await db.reservation.findUniqueOrThrow({ where: { code: codes.porValidar }, include: { passenger: true, payment: true } }))
    .toMatchObject({ passengerCount: 1, passenger: { nationality: "Argentina" }, payment: { status: "PENDING" } });
});

test("un traslado privado conserva sus paradas, las coordenadas y el precio al ajustar el grupo", async ({ page }) => {
  const { code } = await reservaDeAeropuertoParaPasajeros(true);
  const row = await fila(page, code);
  await row.getByText("2 lugares", { exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Editar pasajero" });
  await expect(modal.getByLabel("Hotel Centro")).toHaveValue("1");
  await modal.getByLabel("Cabañas del Lago").fill("3");
  await modal.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(modal).toHaveCount(0);
  await expect(row.getByText("4 lugares", { exact: true })).toBeVisible();
  expect(await db.reservation.findUniqueOrThrow({ where: { code }, include: { airportDetails: true } }))
    .toMatchObject({ passengerCount: 4, totalCents: 1200000, airportDetails: {
      pickupAddress: "Hotel Centro (1 pax) · Cabañas del Lago (3 pax)",
      privateStops: [{ destination: "Hotel Centro", passengers: 1, point: [-40.15, -71.35] }, { destination: "Cabañas del Lago", passengers: 3 }]
    } });
});

test("cambiar un alojamiento privado actualiza sólo la parada elegida", async ({ page }) => {
  const { code } = await reservaDeAeropuertoParaPasajeros(true);
  const row = await fila(page, code);
  await row.getByRole("button", { name: /^Cambiar vuelo/ }).click();
  const modal = page.getByRole("dialog", { name: "Cambiar vuelo" });
  await modal.getByRole("button", { name: /Cambiar alojamiento/ }).click();
  await modal.getByLabel("Parada del traslado").selectOption("1");
  await modal.getByRole("combobox", { name: "Hotel, cabaña o dirección" }).fill("Alcedro");
  await modal.getByRole("option", { name: /^Alcedro/ }).first().click();
  await modal.getByRole("button", { name: "Guardar cambio" }).click();
  await expect(modal).toHaveCount(0);
  const saved = await db.reservation.findUniqueOrThrow({ where: { code }, include: { airportDetails: true, payment: true } });
  expect(saved).toMatchObject({ passengerCount: 2, totalCents: 1200000, payment: { status: "APPROVED", amountCents: 1200000 },
    airportDetails: { privateStops: [
      { destination: "Hotel Centro", passengers: 1, point: [-40.15, -71.35] },
      { destination: expect.stringContaining("Alcedro"), passengers: 1, point: [expect.any(Number), expect.any(Number)] }
    ] } });
  await row.getByRole("button", { name: /^Cambiar vuelo/ }).click();
  await expect(modal.getByRole("button", { name: /Hacia .*Hotel Centro.*Alcedro.*Cambiar alojamiento/ })).toBeVisible();
});

test("cerrar el modal descarta el domicilio y una edición simultánea conserva el nuevo alojamiento", async ({ page }) => {
  const { code, id } = await reservaDeAeropuertoParaPasajeros();
  const row = await fila(page, code);
  const open = row.getByRole("button", { name: /^Cambiar vuelo/ });
  const modal = page.getByRole("dialog", { name: "Cambiar vuelo" });
  const elegir = modal.getByRole("button", { name: /Cambiar alojamiento/ });
  const address = modal.getByRole("textbox", { name: /Dirección o referencia/ });
  await open.click();
  await elegir.click();
  await address.fill("Hotel provisorio");
  await modal.getByRole("button", { name: "Cerrar", exact: true }).click();
  await open.click();
  await elegir.click();
  await expect(address).toHaveValue("");
  await address.fill("Hotel de prueba");
  await db.airportReservationDetails.update({ where: { reservationId: id }, data: { pickupAddress: "Domicilio de otro operador" } });
  await modal.getByRole("button", { name: "Guardar cambio" }).click();
  await expect(modal.getByRole("alert")).toContainText("El traslado cambió mientras editabas");
  expect((await db.airportReservationDetails.findUniqueOrThrow({ where: { reservationId: id } })).pickupAddress)
    .toBe("Domicilio de otro operador");
});

test("administra las tarifas de aeropuerto y Chapelco en dólares", async ({ page }) => {
  page.setDefaultTimeout(7000);
  const airport = await db.travelRoute.create({ data: {
    slug: `tarifa-aeropuerto-${suffix}`, from: `Aeropuerto ${suffix}`, to: "San Martín", via: "Directo",
    durationMin: 30, priceCents: 1500000, currency: "ARS", bookingMode: "AIRPORT", specialType: "ARRIVAL",
    category: "Argentina", description: "Tarifa de prueba", stops: []
  } });
  const chapelco = await db.travelRoute.findFirstOrThrow({ where: { bookingMode: "CHAPELCO", specialType: "CHAPELCO" } });
  try {
    await page.goto("/admin/aeropuerto/rutas");
    const airportFare = page.locator("details").filter({ has: page.locator(`input[name=id][value="${airport.id}"]`) });
    await airportFare.locator(":scope > summary").click();
    await airportFare.locator("input[name=price]").fill("10");
    const monedasAeropuerto = airportFare.getByRole("radiogroup", { name: "Moneda", exact: true });
    const pesos = monedasAeropuerto.getByRole("radio", { name: /ARS/ });
    await expect(pesos).toBeChecked();
    await pesos.press("ArrowRight");
    await expect(monedasAeropuerto.getByRole("radio", { name: /USD/ })).toBeChecked();
    await airportFare.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText("Ruta guardada con exito.", { exact: true })).toBeVisible();
    expect(await db.travelRoute.findUnique({ where: { id: airport.id } })).toMatchObject({ priceCents: 1000, currency: "USD" });

    await page.goto("/admin/chapelco");
    await page.locator("summary").filter({ hasText: "Tarifa por persona" }).click();
    await page.getByLabel("Precio por persona").fill("10,50");
    await page.getByRole("radiogroup", { name: "Moneda de la tarifa" }).getByRole("radio", { name: /USD/ }).check();
    await page.getByRole("button", { name: "Guardar tarifa" }).click();
    await expect(page.getByText("Tarifa actualizada.", { exact: true })).toBeVisible();
    expect(await db.travelRoute.findUnique({ where: { id: chapelco.id } })).toMatchObject({ priceCents: 1050, currency: "USD" });
  } finally {
    await db.travelRoute.delete({ where: { id: airport.id } });
    await db.travelRoute.update({ where: { id: chapelco.id }, data: { currency: chapelco.currency, priceCents: chapelco.priceCents } });
  }
});

test("cobra en dólares una tarifa en pesos y conserva ambas monedas en el voucher, la planilla y Caja", async ({ page }) => {
  const code = codes.moneda;
  await page.goto(`/admin/reservas/${code}/pago`);
  await page.getByRole("radiogroup", { name: "Moneda recibida" }).getByRole("radio", { name: /USD/ }).check();
  await page.getByLabel("Importe recibido (USD)").fill("10");
  await page.getByRole("button", { name: "Registrar pago", exact: true }).click();
  await expect(page.getByText("Pago registrado", { exact: true })).toBeVisible();
  const saved = await db.reservation.findUniqueOrThrow({ where: { code }, include: { payment: true } });
  expect(saved).toMatchObject({ currency: "ARS", totalCents: 1500000,
    payment: { status: "APPROVED", currency: "USD", amountCents: 1000, appliedCents: 1500000 } });
  await page.goto(`/reservas/${code}/voucher`);
  await expect(page.getByText(/USD.*10|10.*USD/).first()).toBeVisible();
  await expect(page.locator(".voucher-saldo dd")).toHaveText(/^\$\s*0 ARS$/);

  await page.goto(`/admin/rutas/${saved.routeId}/salidas/${saved.scheduleId}/planilla`);
  const filaPagada = page.getByRole("row").filter({ hasText: "Modal moneda" });
  await expect(filaPagada.locator('[data-columna="Pago"]')).toHaveText(/Pagado US\$\s*10$/);
  await expect(page.locator(".orden-total strong")).toHaveText(/\$\s*[\d.]+ · US\$\s*25$/);
  const excel = await page.request.get((await page.getByRole("link", { name: "Descargar Excel" }).getAttribute("href"))!);
  expect(excel.ok()).toBe(true);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await excel.body() as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.getWorksheet("Planilla de la salida")!;
  const rows = sheet.getRows(7, sheet.rowCount - 6)!;
  expect(rows.find(row => row.getCell(1).text === "Modal moneda")?.getCell(6).text).toMatch(/Pagado US\$\s*10$/);
  expect(rows.at(-1)?.getCell(6).text).toMatch(/\$\s*[\d.]+ · US\$\s*25$/);

  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Salta" }).format(saved.payment!.approvedAt!);
  await page.goto(`/admin/contabilidad/caja?fecha=${day}&moneda=USD`);
  await expect(page.getByRole("region", { name: "Resumen de caja en USD" }).getByText("Cobrado en el día")).toBeVisible();
});

test("concilia un depósito en dólares contra una reserva en pesos", async ({ page }) => {
  const code = codes.bancoUsd;
  const description = `Transferencia USD ${suffix}`;
  const movement = await db.bankTransaction.create({ data: { externalId: suffix, description,
    postedAt: new Date(), currency: "USD", amountCents: 1000 } });
  try {
    await page.goto("/admin/contabilidad/banco");
    const row = page.getByRole("row").filter({ hasText: description });
    await row.locator("select[name=code]").selectOption(code);
    await row.getByLabel("Equivalente aplicado (ARS)").fill("15000");
    await row.getByRole("button", { name: "Conciliar cobro" }).click();
    await expect(page.getByText(`Cobro conciliado: ${code}.`, { exact: true })).toBeVisible();
    const saved = await db.reservation.findUniqueOrThrow({ where: { code }, include: { payment: true } });
    expect(saved.payment).toMatchObject({ currency: "USD", amountCents: 1000, appliedCents: 1500000, status: "APPROVED" });
    expect(await db.bankTransaction.findUnique({ where: { id: movement.id } })).toMatchObject({
      status: "MATCHED", matchedKind: "PAYMENT", matchedId: saved.payment!.id
    });
  } finally {
    await db.bankTransaction.delete({ where: { id: movement.id } });
  }
});

test("la API valida un comprobante en la moneda recibida", async ({ page }) => {
  const code = codes.comprobanteUsd;
  const url = `/api/v1/admin/reservations/${code}/approve-payment`;
  const incomplete = await page.request.post(url, { data: { currency: "USD", expectedCurrency: "ARS" } });
  expect(incomplete.status()).toBe(400);
  const approved = await page.request.post(url, { data: { currency: "USD", amountCents: 1000, expectedCurrency: "ARS" } });
  expect(approved.status()).toBe(200);
  expect((await approved.json()).reservation).toMatchObject({ currency: "ARS", status: "CONFIRMED",
    payment: { status: "APPROVED", currency: "USD", amountCents: 1000, appliedCents: 1500000 } });
});

test("imputa una seña en dólares al saldo en pesos de un viaje especial", async ({ page }) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Salta" }).format(new Date());
  const trip = await db.specialTrip.create({ data: {
    serviceDate: new Date(today), client: `Viaje con cobro USD ${suffix.slice(0, 8)}`, status: "CONFIRMED", legs: [],
    destinationSearch: "San Martín de los Andes", billingMode: "FIXED", totalCents: 5000000, currency: "ARS", payments: []
  } });
  await page.goto(`/admin/viajes-especiales/${trip.id}`);
  const editor = page.locator("details").filter({ has: page.getByText("Registrar seña o pago", { exact: true }) });
  await editor.getByText("Registrar seña o pago", { exact: true }).click();
  await editor.getByLabel("Tipo de cobro").selectOption("DEPOSIT");
  await editor.getByRole("radiogroup", { name: "Moneda recibida" }).getByRole("radio", { name: /USD/ }).check();
  await editor.getByLabel("Importe recibido (USD)").fill("10");
  await editor.getByLabel("Equivalente aplicado (ARS)").fill("15000");
  await editor.getByRole("button", { name: "Registrar cobro" }).click();
  await expect(page.getByText("Cobro registrado.", { exact: true })).toBeVisible();
  const saved = await db.specialTrip.findUniqueOrThrow({ where: { id: trip.id } });
  expect(saved.payments).toMatchObject([{ currency: "USD", appliedAmount: "15000.00", amount: "10.00", kind: "DEPOSIT" }]);
  await expect(page.getByText("Saldo pendiente", { exact: true }).locator("..")).toContainText("35.000");

  const detalle = await page.request.get(`/admin/viajes-especiales/${trip.id}/detalle`);
  expect(detalle.ok()).toBe(true);
  expect((await detalle.json()).sections).toEqual(expect.arrayContaining([
    expect.objectContaining({ title: "Facturación", rows: expect.arrayContaining([{ label: "Cobrado", value: expect.stringMatching(/US\$\s*10$/) }]) })
  ]));

  const cuenta = new URLSearchParams({ seccion: "viajes", month: today.slice(0, 7), cliente: trip.client });
  await page.goto(`/admin/contabilidad?${cuenta}`);
  await expect(page.locator('dl[aria-label="Cuenta en USD"]')).toContainText(/US\$\s*10$/);
  await expect(page.locator('dl[aria-label="Cuenta en ARS"]').getByText("Saldo pendiente", { exact: true }).locator("..")).toContainText("35.000");
  await expect(page.locator('table[aria-label^="Viajes de"]').getByText(/^US\$\s*10 · 1 registro$/)).toBeVisible();
});

test("«Por cobrar» registra el pago sin un botón duplicado en la fila", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const row = await fila(page, codes.pago);
  await expect(row.getByRole("button", { name: "Registrar pago" })).toHaveCount(0);
  await row.getByRole("button", { name: "Por cobrar. Ver estado y pago" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal).toContainText("$ 15.000");
  const monedas = modal.getByRole("radiogroup", { name: "Moneda recibida" });
  const pesos = monedas.getByRole("radio", { name: /ARS/ });
  const dolares = monedas.getByRole("radio", { name: /USD/ });
  await expect(pesos).toBeInViewport({ ratio: 1 });
  await expect(dolares).toBeInViewport({ ratio: 1 });
  await expect(pesos).toBeChecked();
  await dolares.check();
  await expect(modal.getByLabel("Importe recibido (USD)")).toBeVisible();
  await pesos.check();
  await expect(modal.getByLabel("Importe recibido (USD)")).toHaveCount(0);
  const medios = modal.getByRole("group", { name: "Forma de pago" });
  await expect(medios.getByRole("radio", { name: "Sin indicar" })).toBeChecked();
  await medios.getByText("Tarjeta", { exact: true }).click();
  await expect(medios.getByRole("radio", { name: "Tarjeta" })).toBeChecked();
  await modal.getByRole("button", { name: "Registrar pago" }).click();
  await expect(page.getByText("Pago registrado.")).toBeVisible();
  const saved = await db.reservation.findUniqueOrThrow({ where: { code: codes.pago }, include: { payment: true } });
  expect(saved.payment?.status).toBe("APPROVED");
  expect(saved.payment?.method).toBe("Tarjeta");
});

test("«Pagada» muestra el comprobante y permite editar la reserva o quitar el pago desde el listado", async ({ page }) => {
  const sinArchivo = await fila(page, codes.pagadaSinArchivo);
  const etiquetaSinArchivo = sinArchivo.getByRole("button", { name: "Pagada. Ver estado y pago" }).getByText("Pagada");
  await expect(etiquetaSinArchivo).not.toHaveCSS("background-color", "rgb(62, 91, 62)");
  const receiptPath = `/admin/reservas/${codes.pagada}/comprobante`;
  await page.route(receiptPath, (route) => route.fulfill({ path: "public/logo.png", contentType: "image/png" }));
  const row = await fila(page, codes.pagada);
  await row.getByLabel(/^Más opciones de/).click();
  await row.getByRole("button", { name: "Ver comprobante" }).click();
  const adjunto = page.getByRole("dialog");
  await expect(adjunto.getByRole("img", { name: "Comprobante pago.png" })).toBeVisible();
  await expect(adjunto.locator('input[type="file"]')).toHaveCount(0);
  await adjunto.getByRole("button", { name: "Cerrar" }).click();
  const pagada = page.getByRole("button", { name: "Pagada con comprobante. Ver estado y pago" });
  await expect(pagada.getByText("Pagada")).toHaveCSS("background-color", "rgb(62, 91, 62)");
  await expect(pagada.getByText("Pagada")).toHaveCSS("color", "rgb(255, 255, 255)");
  await pagada.click();

  const modal = page.getByRole("dialog", { name: /^Pagada/ });
  const receipt = modal.getByRole("img", { name: "Comprobante pago.png" });
  const reason = modal.getByLabel("Motivo de la cancelación");
  await modal.getByRole("link", { name: "Editar reserva" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/reservas/${codes.pagada}/editar$`));
  await expect(page.getByRole("heading", { name: "Modal pagada", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  await fila(page, codes.pagada);
  await pagada.click();
  await expect(modal.getByText("Quitar pago", { exact: true })).toBeVisible();
  await expect(receipt).toHaveAttribute("src", receiptPath);
  await expect(receipt).toBeVisible();
  await expect(modal.getByText("Transferencia", { exact: true })).toBeVisible();
  await expect(modal.getByText("OP-2481")).toBeVisible();
  await comprobarSinScroll(modal);
  await expect(reason).toBeHidden();
  await modal.getByText("Cancelar reserva", { exact: true }).click();
  await expect(reason).toBeVisible();
  await expect(modal.getByRole("button", { name: "Confirmar cancelación" })).toBeVisible();

  const receiptDesktop = (await receipt.boundingBox())!;
  const reasonDesktop = (await reason.boundingBox())!;
  expect(receiptDesktop.x + receiptDesktop.width).toBeLessThan(reasonDesktop.x);

  await page.setViewportSize({ width: 390, height: 844 });
  const receiptMobile = (await receipt.boundingBox())!;
  const reasonMobile = (await reason.boundingBox())!;
  expect(receiptMobile.y + receiptMobile.height).toBeLessThan(reasonMobile.y);
  await comprobarSinScroll(modal);

  const confirmar = modal.getByRole("button", { name: "Confirmar y dejar pendiente" });
  await expect(confirmar).toBeHidden();
  await modal.getByText("Quitar pago", { exact: true }).click();
  await expect(modal.getByText("El comprobante seguirá adjunto a la reserva.")).toBeVisible();
  await confirmar.click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Pago quitado" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("code")).toBe(codes.pagada);
  await expect(page.getByRole("button", { name: "Confirmada · pago pendiente. Ver estado y pago" })).toBeVisible();
  const reserva = await db.reservation.findUniqueOrThrow({ where: { code: codes.pagada }, include: { payment: true } });
  expect(reserva).toMatchObject({ status: "CONFIRMED", payment: { status: "PENDING", receiptBlobPathname: "local/pago.png" } });
  await row.getByRole("button", { name: "Confirmada · pago pendiente. Ver estado y pago" }).click();
  const pendiente = page.getByRole("dialog", { name: /^Confirmada · pago pendiente/ });
  await pendiente.getByText("Ver comprobante", { exact: true }).click();
  await expect(pendiente.getByRole("img", { name: "Comprobante pago.png" })).toBeVisible();
  await comprobarSinScroll(pendiente);
  await pendiente.getByText("Volver", { exact: true }).filter({ visible: true }).click();
  await expect(pendiente.getByRole("button", { name: "Registrar pago" })).toBeVisible();
});

test("una reserva pagada sin archivo permite adjuntar, confirmar y cancelar con motivo", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const code = codes.pagadaPorConfirmar;
  const row = await fila(page, code);
  await row.getByRole("button", { name: "Pagada · sin confirmar. Ver estado y pago" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("link", { name: "Editar reserva" })).toBeVisible();
  await expect(modal.getByLabel("Archivo del comprobante")).toBeVisible();
  await comprobarSinScroll(modal);
  await modal.getByRole("button", { name: "Confirmar reserva", exact: true }).click();
  await expect(modal).toHaveCount(0);
  await row.getByRole("button", { name: "Pagada. Ver estado y pago" }).click();
  await expect(modal.getByText("Reserva confirmada y pago aprobado.")).toBeVisible();
  await comprobarSinScroll(modal);
  await modal.getByLabel("Archivo del comprobante").setInputFiles({
    name: "pago.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%prueba\n")
  });
  await modal.getByRole("button", { name: "Subir comprobante" }).click();
  await expect(modal.getByRole("alert")).toContainText(/carga de comprobantes no está disponible/);
  const motivo = modal.getByLabel("Motivo de la cancelación");
  await expect(motivo).toBeHidden();
  await modal.getByText("Cancelar reserva", { exact: true }).click();
  await modal.getByRole("button", { name: "Confirmar cancelación" }).click();
  await expect(motivo).toBeFocused();
  expect((await db.reservation.findUniqueOrThrow({ where: { code } })).status).toBe("CONFIRMED");
  await motivo.fill("El pasajero canceló el viaje");
  await modal.getByRole("button", { name: "Confirmar cancelación" }).click();
  await expect(row.getByRole("button", { name: "Cancelada. Ver estado y pago" })).toBeVisible();
  expect(await db.reservation.findUniqueOrThrow({ where: { code } })).toMatchObject({
    status: "CANCELLED", cancellationReason: "El pasajero canceló el viaje"
  });
});

test("Editar y Ver reserva permiten quitar un cobro manual y el voucher reúne las opciones para compartir", async ({ page }) => {
  const code = codes.quitarPago;
  const path = `/admin/reservas/${code}/editar`;
  await page.goto(path);
  const quitar = page.getByRole("button", { name: "Quitar pago", exact: true });
  const aviso = page.locator(".ficha-aviso");
  await quitar.click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await quitar.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirmar y dejar pendiente" }).click();
  await expect(aviso).toContainText("Pago quitado");
  const reserva = await db.reservation.findUniqueOrThrow({ where: { code }, include: { payment: true } });
  expect(reserva).toMatchObject({ status: "CONFIRMED", totalCents: 1500000, payment: {
    status: "PENDING", amountCents: 1500000, method: null, approvedAt: null, externalRef: null, receiptBlobPathname: "local/pago.png"
  } });
  expect(await db.auditLog.count({ where: { entityId: reserva.id, action: "PAYMENT_REVERSED", actorEmail: email } })).toBe(1);
  await page.goto(path);
  await expect(quitar).toHaveCount(0);
  await page.getByRole("radio", { name: "Efectivo" }).check();
  await page.getByRole("button", { name: "Registrar pago", exact: true }).click();
  await expect(aviso).toContainText("Pago registrado");
  const pago = await db.payment.findUniqueOrThrow({ where: { reservationId: reserva.id } });
  expect(pago).toMatchObject({ status: "APPROVED", method: "Efectivo", amountCents: 1500000 });

  const cabecera = page.locator(".ficha-acciones");
  await expect(cabecera.getByRole("button", { name: /Copiar/ })).toHaveCount(0);
  await expect(cabecera.getByRole("link", { name: /Enviar/ })).toHaveCount(0);
  const ventana = page.waitForEvent("popup");
  await cabecera.getByRole("link", { name: "Ver voucher", exact: true }).click();
  const voucher = await ventana;
  await voucher.waitForURL(`**/reservas/${code}/voucher`);
  const compartir = voucher.getByRole("link", { name: "Enviar por WhatsApp" });
  const enlace = new URL((await compartir.getAttribute("href"))!);
  expect(enlace.pathname).toBe("/5492944000000");
  expect(enlace.searchParams.get("text")).toContain(voucher.url());
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(voucher.url()).origin });
  await voucher.getByRole("button", { name: "Copiar voucher" }).click();
  await expect(voucher.getByRole("button", { name: "¡Voucher copiado!" })).toBeVisible();
  expect(await voucher.evaluate(() => navigator.clipboard.readText())).toBe(voucher.url());
  await voucher.emulateMedia({ media: "print" });
  await expect(compartir).toBeHidden();
  await voucher.close();

  await quitar.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirmar y dejar pendiente" }).click();
  await expect(aviso).toContainText("Pago quitado");
  await expect(quitar).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/admin/reservas/${code}\\?`));
  await page.setViewportSize({ width: 320, height: 740 });
  const panel = page.getByRole("region", { name: "Pago y comprobante" });
  const medios = panel.getByRole("group", { name: "Forma de pago" });
  await expect(medios.getByRole("radio")).toHaveCount(5);
  await expect(medios.getByRole("radio", { name: "Sin indicar" })).toBeChecked();
  await medios.getByText("Tarjeta", { exact: true }).click();
  await panel.getByRole("button", { name: "Registrar pago" }).click();
  await expect(aviso).toContainText("Pago registrado");
  await expect(panel).toContainText("Tarjeta");
});

test("la etiqueta «Por cobrar» abre el modal de estado: registrar pago, cancelar con motivo y restituir", async ({ page }) => {
  const row = await fila(page, codes.estado);
  await row.getByRole("button", { name: "Por cobrar. Ver estado y pago" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("group", { name: "Forma de pago" })).toBeVisible();
  await expect(modal.getByRole("button", { name: "Confirmar reserva" })).toBeDisabled();
  await expect(modal.getByLabel("Motivo de la cancelación")).toBeHidden();
  await expect(modal.getByRole("button", { name: "Confirmar cancelación" })).toBeHidden();
  await modal.getByText("Cancelar reserva", { exact: true }).click();
  await modal.getByLabel("Motivo de la cancelación").fill("El pasajero no viaja");
  await modal.getByRole("button", { name: "Confirmar cancelación" }).click();
  await expect(page.getByText("Reserva cancelada.")).toBeVisible();
  const cancelada = await db.reservation.findUniqueOrThrow({ where: { code: codes.estado } });
  expect(cancelada.status).toBe("CANCELLED");
  expect(cancelada.cancellationReason).toBe("El pasajero no viaja");

  await row.getByRole("button", { name: "Cancelada. Ver estado y pago" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Restituir reserva" }).click();
  await expect(page.getByText("Reserva restituida.")).toBeVisible();
  expect((await db.reservation.findUniqueOrThrow({ where: { code: codes.estado } })).status).not.toBe("CANCELLED");
});

test("Por cobrar permite elegir Otro o un medio de pago desde las tarjetas en celular", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const row = await fila(page, codes.comprobante);
  await row.getByRole("button", { name: "Por cobrar. Ver estado y pago" }).click();
  const modal = page.getByRole("dialog");
  const medios = modal.getByRole("group", { name: "Forma de pago" });
  await expect(medios.getByRole("radio")).toHaveCount(5);
  await medios.getByText("Otro", { exact: true }).click();
  await modal.getByLabel("Otra forma de pago").fill("Cheque");
  await medios.getByText("Transferencia", { exact: true }).click();
  await expect(modal.getByLabel("Otra forma de pago")).toHaveCount(0);
  await expect(medios.getByRole("radio", { name: "Transferencia" })).toBeChecked();
});

test("Por cobrar permite elegir, cambiar y quitar el comprobante con las acciones a la vista", async ({ page }) => {
  const row = await fila(page, codes.comprobante);
  await row.getByRole("button", { name: "Por cobrar. Ver estado y pago" }).click();
  const modal = page.getByRole("dialog");
  const archivo = modal.getByLabel("Comprobante (opcional)", { exact: true });
  const nombreLargo = "comprobante-de-transferencia-con-referencia-bancaria-12345678901234567890.pdf";
  const elegir = page.waitForEvent("filechooser");
  await archivo.press("Enter");
  await (await elegir).setFiles({ name: nombreLargo, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await expect(modal.getByText(nombreLargo, { exact: true })).toBeVisible();
  await modal.getByText("Cancelar reserva", { exact: true }).click();
  await modal.getByText("Volver", { exact: true }).click();
  await expect(modal.getByText(nombreLargo, { exact: true })).toBeVisible();

  for (const [width, height] of [[1309, 790], [1024, 600], [375, 667], [320, 568], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await expect(modal.getByRole("button", { name: "Registrar pago" })).toBeInViewport({ ratio: 1 });
    await expect(modal.getByText("Cancelar reserva", { exact: true })).toBeInViewport({ ratio: 1 });
    await comprobarSinScroll(modal);
  }

  await archivo.setInputFiles({ name: "otro.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await expect(modal.getByText("otro.pdf", { exact: true })).toBeVisible();
  await modal.getByRole("button", { name: "Quitar archivo seleccionado" }).click();
  await expect(archivo).toHaveValue("");
  await expect(archivo).toBeFocused();
  await expect(modal.getByText("Elegir archivo", { exact: true })).toBeVisible();
});

test("comprime la foto antes de enviarla y respeta «Solo adjuntar» aunque se pulse de inmediato", async ({ page }) => {
  const code = codes.comprobante;
  await page.goto(`/admin/reservas/${code}/editar`);
  const panel = page.getByRole("region", { name: "Pago y comprobante" });
  const input = panel.getByLabel("Comprobante (opcional)");
  // PNG sin comprimir, mayor que el límite de la función. No se envían datos reales a Blob.
  const buffer = await sharp({ create: { width: 1200, height: 1800, channels: 3, background: "#f0f0e0" } })
    .png({ compressionLevel: 0 }).toBuffer();
  expect(buffer.length).toBeGreaterThan(4.5 * 1024 * 1024);
  await input.evaluate(field => {
    const form = (field as HTMLInputElement).form!;
    form.addEventListener("formdata", event => {
      const file = event.formData.get("receipt") as File;
      form.dataset.sent = JSON.stringify([file.name, file.type, file.size]);
    });
    // Hacer clic en el mismo turno del cambio, antes de que termine el decodificador.
    document.addEventListener("change", () => {
      const button = Array.from(form.querySelectorAll("button")).find(b => b.textContent === "Solo adjuntar comprobante")!;
      button.click();
    }, { once: true });
  });
  await input.setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer });
  await expect(panel.getByRole("alert")).toContainText(/carga de comprobantes no está disponible/);
  const [name, type, bytes] = JSON.parse((await input.evaluate(el => (el as HTMLInputElement).form!.dataset.sent))!);
  expect([name, type]).toEqual(["comprobante.jpg", "image/jpeg"]);
  expect(bytes).toBeGreaterThan(0);
  expect(bytes).toBeLessThan(768 * 1024);
  expect((await db.reservation.findUniqueOrThrow({ where: { code }, include: { payment: true } })).payment?.status).toBe("PENDING");
});

test("el estado y el acceso directo muestran el comprobante junto a la decisión de pago", async ({ page }) => {
  const code = codes.porValidar;
  const ruta = `/admin/reservas/${code}/comprobante`;
  await page.route(ruta, route => route.fulfill({ path: "public/logo.png", contentType: "image/png" }));
  const row = await fila(page, code);
  const modal = page.getByRole("dialog");
  for (const nombre of ["Comprobante por validar. Ver estado y pago", "Validar pago"]) {
    await row.getByRole("button", { name: nombre, exact: true }).click();
    for (const [width, height] of [[1309, 790], [375, 667]]) {
      await page.setViewportSize({ width, height });
      await expect(modal.getByRole("img", { name: "Comprobante pago.png" })).toBeInViewport({ ratio: 1 });
      await expect(modal.getByRole("link", { name: "Abrir archivo" })).toHaveAttribute("href", ruta);
      await expect(modal.getByRole("button", { name: "Rechazar comprobante" })).toBeInViewport({ ratio: 1 });
      await comprobarSinScroll(modal);
    }
    if (nombre === "Validar pago") {
      await modal.getByRole("button", { name: "Validar pago" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Pago validado con éxito." })).toBeVisible();
    } else {
      await page.keyboard.press("Escape");
    }
  }
});

test("Editar permite subir el comprobante y muestra el resultado en esa sección", async ({ page }) => {
  await page.goto(`/admin/reservas/${codes.comprobante}/editar`);
  const seccion = page.getByRole("region", { name: "Pago y comprobante" });
  await expect(seccion.locator('input[type="file"]')).toHaveCount(1);
  await seccion.getByLabel("Comprobante (opcional)").setInputFiles({ name: "comprobante.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%prueba\n") });
  await seccion.getByRole("button", { name: "Solo adjuntar comprobante" }).click();
  await expect(seccion.getByRole("alert")).toContainText(/carga de comprobantes no está disponible/);
});

test("Editar permite cancelar con motivo desde un modal", async ({ page }) => {
  const path = `/admin/reservas/${codes.cancelar}`;
  const trigger = page.getByRole("button", { name: "Cancelar reserva", exact: true });
  await page.goto(`${path}/editar`);
  await page.getByText("Más acciones", { exact: true }).click();
  await trigger.click();
  const modal = page.getByRole("dialog", { name: "Cancelar reserva" });
  const reason = modal.getByLabel("Motivo de la cancelación");
  const submit = modal.getByRole("button", { name: "Cancelar reserva" });
  await submit.click();
  await expect(reason).toBeFocused();
  await modal.getByRole("button", { name: "Cerrar" }).click();
  await expect(modal).toHaveCount(0);
  await trigger.click();
  await reason.fill("El pasajero cambió su vuelo");
  await submit.click();
  await expect(page.getByRole("status")).toContainText("Reserva cancelada.");
  await expect(page.getByText("El pasajero cambió su vuelo", { exact: true })).toBeVisible();
  expect(await db.reservation.findUniqueOrThrow({ where: { code: codes.cancelar } }))
    .toMatchObject({ status: "CANCELLED", cancellationReason: "El pasajero cambió su vuelo", cancelledByName: "Admin modales" });
  await page.goto(`${path}/editar`);
  await expect(trigger).toHaveCount(0);
});

test("Borrar está dentro de Editar", async ({ page }) => {
  await page.goto(`/admin/reservas/${codes.borrar}/editar`);
  await page.getByText("Más acciones", { exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Borrar reserva" }).click();
  await expect(page).toHaveURL(/\/admin\/reservas\?notice=/);
  expect(await db.reservation.findUnique({ where: { code: codes.borrar } })).toBeNull();
});

test("Editar reserva permite registrar y corregir el medio de pago con tarjetas", async ({ page }) => {
  await page.goto(`/admin/reservas/${codes.editar}/editar`);
  const seccion = page.getByRole("region", { name: "Pago y comprobante" });
  const aviso = page.locator(".ficha-aviso");
  await expect(seccion.getByLabel("Precio total (ARS)")).toHaveValue("15000.00");
  const medios = seccion.getByRole("group", { name: "Forma de pago" });
  await expect(medios.getByRole("radio")).toHaveCount(5);
  await expect(medios.getByRole("radio", { name: "Sin indicar" })).toBeChecked();
  await medios.getByText("Transferencia", { exact: true }).click();
  await expect(medios.getByRole("radio", { name: "Transferencia" })).toBeChecked();
  await seccion.getByLabel("Referencia (opcional)").fill("OP-123");
  // El comprobante se adjunta al registrar el pago. Sin almacenamiento de archivos (como en esta base
  // local) el pago se registra igual y el aviso dice que falta el comprobante.
  await seccion.getByLabel("Comprobante (opcional)").setInputFiles({ name: "comprobante.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%comprobante\n") });
  await page.screenshot({ path: "/tmp/araucana-editar-pago.png", fullPage: true });
  await seccion.getByRole("button", { name: "Registrar pago" }).click();

  await expect(page).toHaveURL(new RegExp(`/admin/reservas/${codes.editar}\\?`));
  await expect(aviso).toContainText("Pago registrado, pero el comprobante no se adjuntó");
  const pagada = await db.reservation.findUniqueOrThrow({ where: { code: codes.editar }, include: { payment: true } });
  expect(pagada.payment?.status).toBe("APPROVED");
  expect(pagada.payment?.method).toBe("Transferencia");

  await page.goto(`/admin/reservas/${codes.editar}/editar`);
  await expect(seccion.getByRole("button", { name: "Registrar pago" })).toHaveCount(0);
  await expect(medios.getByRole("radio", { name: "Transferencia" })).toBeChecked();
  await page.setViewportSize({ width: 320, height: 740 });
  await medios.getByText("Otro", { exact: true }).click();
  await seccion.getByLabel("Otra forma de pago").fill("Cheque de agencia");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(seccion).toContainText("Cheque de agencia");
  await page.getByRole("link", { name: "Editar reserva" }).click();
  await expect(medios.getByRole("radio", { name: "Otro", exact: true })).toBeChecked();
  await expect(seccion.getByLabel("Otra forma de pago")).toHaveValue("Cheque de agencia");
  await medios.getByRole("radio", { name: "Sin indicar" }).check();
  await expect(seccion.getByLabel("Otra forma de pago")).toHaveCount(0);
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(aviso).toContainText("Cambios guardados");
  expect(await db.payment.findUniqueOrThrow({ where: { reservationId: pagada.id } })).toMatchObject({
    method: null, status: "APPROVED", amountCents: 1500000, externalRef: "OP-123"
  });
});

test("detalle y edición conservan las secciones, el medio histórico y el acceso directo al documento", async ({ page }) => {
  const code = codes.pagadaSinArchivo;
  await db.reservation.update({ where: { code }, data: {
    payment: { update: { method: "tr" } }, passenger: { update: { documentId: "" } }
  } });
  const ruta = `/admin/reservas/${code}`;
  const secciones = ["Viaje y traslado", "Pasajero y contacto", "Pasajeros y equipaje", "Origen e historial", "Pago y comprobante"];
  await page.goto(ruta);
  for (const editar of [false, true]) {
    if (editar) {
      await page.getByRole("link", { name: "Completar documento" }).click();
      await expect(page).toHaveURL(new RegExp(`${code}/editar#documento$`));
      await expect(page.locator("#documento")).toBeInViewport();
      await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
      await expect(page.getByRole("radio", { name: "Transferencia" })).toBeChecked();
    } else {
      await expect(page.getByRole("region", { name: "Pago y comprobante" })).toContainText("Transferencia");
    }
    await expect(page.locator(".ficha-seccion h2")).toHaveText(secciones);
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 820 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const viaje = (await page.getByRole("region", { name: "Viaje y traslado" }).boundingBox())!;
      const pago = (await page.getByRole("region", { name: "Pago y comprobante" }).boundingBox())!;
      if (width === 1280) expect(pago.x).toBeGreaterThanOrEqual(viaje.x + viaje.width);
      else {
        expect(pago.x).toBe(viaje.x);
        await page.getByRole("link", { name: "Ver pago" }).click();
        const titulo = page.getByRole("heading", { name: "Pago y comprobante" });
        await expect(titulo).toBeInViewport();
        await expect.poll(() => titulo.evaluate(elemento => {
          const caja = elemento.getBoundingClientRect();
          return elemento.contains(document.elementFromPoint(caja.left + caja.width / 2, caja.top + caja.height / 2));
        })).toBe(true);
      }
    }
  }
  await page.locator("#documento").fill("30111223");
  await page.getByLabel("Referencia (opcional)").fill("FICHA-01");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("status")).toContainText("Cambios guardados");
  await expect(page.getByRole("region", { name: "Pasajero y contacto" })).toContainText("30111223");
  await expect(page.getByRole("region", { name: "Pago y comprobante" })).toContainText("FICHA-01");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(page.url()).origin });
  await page.getByRole("button", { name: "Copiar código" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  const guardada = await db.reservation.findUniqueOrThrow({ where: { code }, include: { passenger: true, payment: true } });
  expect(guardada).toMatchObject({ passenger: { documentId: "30111223" }, payment: { status: "APPROVED", method: "tr", externalRef: "FICHA-01" } });
});

test("sólo administración puede ver y validar la documentación en ambas fichas", async ({ page }) => {
  const ruta = `/admin/reservas/${codes.documentacion}`;
  const archivo = "documento-de-prueba.png";
  await db.reservation.update({ where: { code: codes.documentacion }, data: {
    status: "DOCUMENTATION_PENDING", totalCents: 0,
    payment: { update: { provider: "DISABILITY_DOCUMENT", amountCents: 0, receiptFileName: archivo,
      receiptBlobPathname: `local/${archivo}`, receiptUploadedAt: new Date() } }
  } });
  const secretaria = await db.user.create({ data: {
    email: `secretaria-${suffix}@example.com`, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(password, 4)
  } });
  for (const admin of [true, false]) {
    if (!admin) expect((await page.request.post("/api/v1/auth/login", { data: { email: secretaria.email, password } })).ok()).toBe(true);
    for (const path of [ruta, `${ruta}/editar`]) {
      await page.goto(path);
      const panel = page.getByRole("region", { name: "Pago y comprobante" });
      await expect(panel).toContainText("Sin cargo");
      if (admin) {
        await expect(panel.getByRole("link", { name: "Abrir archivo" })).toBeVisible();
        await expect(panel.getByRole("button", { name: "Aprobar documentación" })).toBeEnabled();
        await expect(panel.getByRole("button", { name: "Rechazar documentación" })).toBeEnabled();
      } else {
        await expect(panel.getByRole("link", { name: "Abrir archivo" })).toHaveCount(0);
        await expect(panel.locator("button, input[type=file]")).toHaveCount(0);
        expect(await page.content()).not.toContain(archivo);
      }
      await page.getByText("Más acciones", { exact: true }).click();
      await expect(page.getByRole("button", { name: "Borrar reserva" })).toHaveCount(admin ? 1 : 0);
    }
  }
});
