import { bookOnlineExcursion } from "../../src/lib/excursions/online";
import { createReservationCode } from "../../src/lib/booking/codes";
import { prepareApprovedArrivals } from "../../src/lib/traveler/arrival-batch";
import { argentinaDateKey } from "../../src/lib/booking/admin-filters";
import type { ServicioApp } from "../../src/lib/driver/jornada-app-types";
import { createHash, randomUUID } from "node:crypto";
import { createExcursionBooking, InvalidSurveyCoupon } from "../../src/lib/excursions/booking-repository";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const url = process.env.E2E_DATABASE_URL;
if (
  !url ||
  process.env.E2E_ISOLATED_DATABASE !== "1" ||
  !["localhost", "127.0.0.1"].includes(new URL(url).hostname)
) {
  throw new Error("Las pruebas de Mis viajes necesitan PostgreSQL local aislado.");
}
const db = new PrismaClient({ datasourceUrl: url });
const key = randomUUID();
const email = "viajes_" + key + "@example.test";
const token = randomUUID();
const code = "ARC-2612-" + key.replaceAll("-", "").toUpperCase();
const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const route = "/mis-viajes";
const tokenHash = createHash("sha256").update(token).digest("hex");

test.beforeEach(async () => {
  // Los casos comparten la misma IP en la base local aislada.
  await db.rateLimitHit.deleteMany({ where: { key: { in: [
    "acceso-corta:127.0.0.1", "acceso-hora:127.0.0.1", "acceso-corta:::1", "acceso-hora:::1",
    "acceso-corta:::ffff:127.0.0.1", "acceso-hora:::ffff:127.0.0.1"
  ] } } });
});

test.beforeAll(async () => {
  await db.travelerAccount.create({
    data: {
      googleSub: key,
      name: "Ana",
      email,
      hostedEmail: true,
      sessions: { create: { tokenHash, email, expiresAt: new Date(Date.now() + 3600000) } }
    }
  });
  for (const [i, mail] of ["  " + email.toUpperCase() + " ", email.replace("_", "X")].entries()) {
    await db.passenger.create({
      data: {
        id: key + i,
        firstName: "Ana",
        lastName: "Prueba",
        email: mail,
        phone: "123",
        documentType: "DNI",
        documentId: key + i
      }
    });
  }
  await db.travelRoute.create({
    data: {
      id: key,
      slug: key,
      from: "San Martín de los Andes",
      to: "Villa Traful",
      via: "Ruta 40",
      durationMin: 90,
      priceCents: 2000000,
      category: "Regular",
      description: "",
      stops: []
    }
  });
  await db.user.create({
    data: { id: key, email: "chofer-" + key + "@example.test", role: "DRIVER", isActive: true }
  });
  await db.vehicle.create({ data: { id: key, name: "Combi de prueba" } });
  await db.schedule.create({
    data: {
      id: key,
      routeId: key,
      driverId: key,
      vehicleId: key,
      departureAt: new Date(Date.now() - 60000),
      arrivalAt: new Date(Date.now() + 3600000)
    }
  });
  await db.driverVehicleLocation.create({
    data: {
      driverId: key,
      vehicleId: key,
      servicioId: "salida-" + key,
      latitude: -40.15,
      longitude: -71.35,
      recordedAt: new Date()
    }
  });
  for (const [i, c] of [code, "ARC-2612-" + randomUUID().replaceAll("-", "").toUpperCase()].entries()) {
    await db.reservation.create({
      data: {
        id: key + i,
        code: c,
        shortCode: key.slice(0, 7).toUpperCase() + i,
        routeId: key,
        passengerId: key + i,
        scheduleId: key,
        status: "CONFIRMED",
        totalCents: 2000000
      }
    });
  }
  await db.excursion.create({
    data: { id: key, name: "Circuito de los lagos", duration: "1 día", description: "" }
  });
  await db.excursionBooking.create({
    data: {
      id: key,
      excursionId: key,
      passengerId: key + "0",
      code: key,
      shortCode: key.slice(-8).toUpperCase(),
      serviceRating: 4,
      status: "CONFIRMED",
      departureAt: new Date(Date.now() - 4 * 86400000),
      totalCents: 2500000
    }
  });
});

test.afterAll(async () => {
  await db.travelerAccount.deleteMany({ where: { googleSub: key } });
  await db.excursionBooking.deleteMany({ where: { id: key } });
  await db.excursion.deleteMany({ where: { id: key } });
  await db.reservation.deleteMany({ where: { routeId: key } });
  await db.schedule.deleteMany({ where: { id: key } });
  await db.travelRoute.deleteMany({ where: { id: key } });
  await db.driverVehicleLocation.deleteMany({ where: { driverId: key } });
  await db.vehicle.deleteMany({ where: { id: key } });
  await db.user.deleteMany({ where: { id: key } });
  await db.passenger.deleteMany({ where: { id: { in: [key + "0", key + "1"] } } });
  await db.$disconnect();
});

test("acceso público, ayuda y retorno de OAuth sin sesión", async ({ page }) => {
  await page.goto(route);
  await expect(page.getByRole("heading", { name: "Mis viajes" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Contactar a la oficina" })).toHaveAttribute(
    "href",
    /^https:\/\/wa.me/
  );
  await expect(page.getByText(email, { exact: false })).toHaveCount(0);
  const google = await page.request.get("/api/v1/auth/google?acceso=cuenta", { maxRedirects: 0 });
  const consent = new URL(google.headers().location);
  expect(consent.hostname).toBe("accounts.google.com");
  expect(consent.searchParams.get("state")).toMatch(/^cuenta-/);
  const callback = await page.request.get("/api/v1/auth/google/callback?state=viaje-invalido", {
    maxRedirects: 0
  });
  expect(callback.headers().location).toContain("/mis-viajes?error=google");
  expect((await page.request.get(route + "/ubicacion/" + key + "0")).status()).toBe(401);
});

test("el titular consulta sus viajes, ubicación, calificación y preferencias", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([{ name: "araucana_viajero", value: token, url: base }]);
  await page.goto(route);
  await expect(page.getByRole("link", { name: "Próximos (1)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver reserva", exact: true })).toHaveAttribute(
    "href",
    "/reservas/" + code
  );
  await expect(page.getByRole("link", { name: "Consultar por WhatsApp" })).not.toHaveAttribute(
    "href",
    new RegExp(code)
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const gps = route + "/ubicacion/" + key;
  await expect(page.getByText("Subís en Terminal de Ómnibus de San Martín de los Andes")).toBeVisible();
  await expect(page.getByText("Ver dónde está mi combi")).toHaveCount(0);
  expect(await (await page.request.get(gps + "0")).json()).toBeNull();
  expect(await (await page.request.get(gps + "1")).json()).toBeNull();
  await page.getByRole("button", { name: "Quiero recibir descuentos" }).click();
  await expect(page.getByRole("button", { name: "Dejar de recibir novedades" })).toBeVisible();
  await page.getByRole("button", { name: "Dejar de recibir novedades" }).click();
  await expect(page.getByRole("button", { name: "Quiero recibir descuentos" })).toBeVisible();
  await page.getByRole("link", { name: "Historial (1)" }).click();
  await page.getByText("Calificar este viaje").click();
  await expect(page.getByText("Tu calificación general anterior fue 4/5.")).toBeVisible();
  await expect(page.getByRole("link", { name: /en Google/ })).toBeVisible();
  for (const [field, score] of [["driver", 5], ["punctuality", 3], ["vehicle", 4], ["cleanliness", 2], ["valueForMoney", "na"]])
    await page.locator(`label:has(input[name="${field}"][value="${score}"])`).click();
  await page.getByLabel("Comentario (opcional)").fill("La unidad llegó tarde.");
  await page.getByRole("button", { name: "Guardar calificación" }).click();
  await expect(page.getByText("Calificación guardada · Ver o editar")).toBeVisible();
  await page.reload();
  await page.getByText("Calificación guardada · Ver o editar").click();
  await expect(page.locator('input[name="punctuality"][value="3"]')).toBeChecked();
  const stored = await db.excursionBooking.findUniqueOrThrow({ where: { id: key }, include: { review: true } });
  expect(stored.serviceRating).toBe(4);
  expect(stored.review).toMatchObject({ driver: 5, punctuality: 3, vehicle: 4, cleanliness: 2, valueForMoney: null, comment: "La unidad llegó tarde." });
});

test("Mis viajes abre los boletos emitidos por pasajero y respeta el titular de boletos anteriores", async ({ page }) => {
  const reservationId = key + "0";
  const legacy = "ARC-ANT-" + key.toUpperCase();
  const series = await db.ticketSeries.create({ data: { series: key } });
  try {
    await page.context().addCookies([{ name: "araucana_viajero", value: token, url: base }]);
    await page.goto(route);
    await expect(page.getByText("Boleto pendiente de emisión")).toBeVisible();
    for (const [i, status] of ["EMITIDO", "ANULADO"].entries()) {
      await db.serviceTicket.create({ data: { series: key, seriesId: series.id, number: i + 1, displayNumber: key + i,
        status, reservationId, passengerIndex: i, serviceDate: new Date(), origin: "San Martín de los Andes",
        destination: "Villa Traful", fareCents: 2000000 } });
    }
    await page.reload();
    await expect(page.locator(".site-header").getByRole("link", { name: "Mis viajes" })).toHaveAttribute("href", route);
    await expect(page.getByText(key + "1 (anulado)", { exact: false })).toBeVisible();
    await page.getByRole("link", { name: "Ver mis boletos" }).click();
    await expect(page).toHaveURL(new RegExp(code + "/boleto$"));
    await expect(page.locator("article.boleto")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Imprimir o guardar en PDF" })).toBeVisible();
    await db.reservation.update({ where: { id: reservationId }, data: { code: legacy } });
    await page.goto(route);
    await page.getByRole("link", { name: "Ver mis boletos" }).click();
    await expect(page.locator("article.boleto")).toHaveCount(2);
    await db.reservation.update({ where: { id: reservationId }, data: { passengerId: key + "1" } });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Boleto privado" })).toBeVisible();
    await page.context().clearCookies();
    await page.goto("/reservas/" + legacy + "/boleto");
    await expect(page.getByRole("heading", { name: "Boleto privado" })).toBeVisible();
  } finally {
    await db.reservation.update({ where: { id: reservationId }, data: { code, passengerId: key + "0" } });
    await db.serviceTicket.deleteMany({ where: { seriesId: series.id } });
    await db.ticketSeries.delete({ where: { id: series.id } });
  }
});

test("Entrar da acceso al personal y a pasajeros en escritorio y celular", async ({ page }) => {
  const admin = "admin-" + email;
  const password = randomUUID();
  await db.user.create({ data: { email: admin, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const header = page.locator(".site-header");
    await expect(header.locator("a.nav-account")).toHaveCount(1);
    await header.getByRole("link", { name: "Entrar" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".mobile-menu-button").click();
    const menu = page.locator("#mobile-navigation");
    await expect(menu.getByRole("link", { name: "Entrar" })).toHaveAttribute("href", "/login");
    await menu.getByRole("link", { name: "Entrar" }).click();
    await expect(page.getByRole("link", { name: "Continuar con Google" })).toHaveAttribute("href", "/api/v1/auth/google?acceso=cuenta");
    await page.goto("/login");
    await page.locator('input[name="email"]').fill(admin);
    await page.locator('input[name="password"]').fill(password);
    await page.locator("form button[type=submit], form button:not([type])").first().click();
    await expect(page).toHaveURL(/\/admin(?:[?#]|$)/);
    await page.goto("/");
    await page.locator(".mobile-menu-button").click();
    await expect(menu.getByRole("link", { name: "Mi cuenta" })).toHaveAttribute("href", "/admin");
    const travelerToken = randomUUID();
    const hash = createHash("sha256").update(travelerToken).digest("hex");
    await db.travelerSession.create({ data: { googleSub: key, email, tokenHash: hash, expiresAt: new Date(Date.now() + 60000) } });
    await page.context().addCookies([{ name: "araucana_viajero", value: travelerToken, url: base }]);
    await page.goto("/mis-viajes");
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page.getByRole("link", { name: "Contactar a la oficina" })).toBeVisible();
    expect(await db.travelerSession.count({ where: { tokenHash: hash } })).toBe(0);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login$/);
  } finally {
    await db.user.deleteMany({ where: { email: admin } });
  }
});

test("el GPS sigue la orden de aeropuerto o la asignación del viaje especial del titular", async ({ page }) => {
  await page.context().addCookies([{ name: "araucana_viajero", value: token, url: base }]);
  const now = new Date();
  const airport = key + "-airport";
  const special = key + "-special";
  const assignment = key + "-unit";
  const position = async (id: string) => (await page.request.get(route + "/ubicacion/" + id)).json();
  try {
    await db.flight.create({ data: { id: airport, number: "AR1655", origin: "AEP", scheduledAt: now,
      assignments: { create: { id: assignment, driverId: key, vehicleId: key } } } });
    await db.reservation.create({ data: { id: airport, passengerId: key + "0", bookingMode: "AIRPORT",
      code: randomUUID(), shortCode: key.slice(0, 7) + "A", status: "CONFIRMED", totalCents: 1200000,
      airportDetails: { create: { flightId: airport, direction: "ARRIVAL", flightNumber: "AR1655", serviceDate: now, assignmentId: assignment } } } });
    expect(await position(airport)).toBeNull();
    await db.driverVehicleLocation.update({ where: { driverId: key },
      data: { servicioId: "orden-" + airport + ":" + assignment, recordedAt: new Date() } });
    expect(await position(airport)).toMatchObject({ lat: -40.15, lng: -71.35 });
    await db.specialTrip.create({ data: { id: special, contact: email, serviceDate: now, client: "Prueba",
      currency: "ARS", payments: [], billingMode: "MANUAL", status: "CONFIRMED", legs: [], destinationSearch: "Neuquén",
      assignments: { create: { id: special, driverId: key, vehicleId: key, startsAt: now, endsAt: new Date(+now + 3600000) } } } });
    const specialUrl = special + "?tipo=especial";
    expect(await position(specialUrl)).toBeNull();
    await db.driverVehicleLocation.update({ where: { driverId: key }, data: { servicioId: "especial-" + special } });
    expect(await position(specialUrl)).toMatchObject({ lat: -40.15 });
    expect(await position(airport)).toBeNull();
    await page.goto(route);
    await expect(page.getByText("Ver dónde está mi combi")).toHaveCount(2);
    await db.driverVehicleLocation.update({ where: { driverId: key }, data: { recordedAt: new Date(+now - 100000) } });
    expect(await position(specialUrl)).toBeNull();
    await db.specialTrip.update({ where: { id: special }, data: { contact: email.replace("_", "X") } });
    await db.driverVehicleLocation.update({ where: { driverId: key }, data: { recordedAt: new Date() } });
    expect(await position(specialUrl)).toBeNull();
  } finally {
    await db.specialTrip.deleteMany({ where: { id: special } });
    await db.reservation.deleteMany({ where: { id: airport } });
    await db.flight.deleteMany({ where: { id: airport } });
  }
});

test("una encuesta privada con puntaje bajo genera un único cupón canjeable por su titular", async ({ page, browser }) => {
  const adminEmail = "promo-" + email;
  const password = randomUUID();
  const source = key + "0";
  const oldSchedule = await db.schedule.findUniqueOrThrow({ where: { id: key } });
  const staff = await browser.newContext({ baseURL: base });
  const campaign = await db.surveyCampaign.findUnique({ where: { id: "post-trip" } });
  try {
    await db.surveyCampaign.deleteMany({ where: { id: "post-trip" } });
    await db.schedule.update({ where: { id: key }, data: {
      departureAt: new Date(Date.now() - 7200000), arrivalAt: new Date(Date.now() - 3600000) } });
    await db.passenger.update({ where: { id: source }, data: { phone: "+5492944123456" } });
    await db.user.create({ data: { email: adminEmail, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
    const login = await staff.request.post("/api/v1/auth/login", { data: { email: adminEmail, password } });
    expect(login.ok()).toBe(true);
    const office = await staff.newPage();
    await office.goto("/admin/excursiones/planilla");
    await office.getByRole("navigation", { name: "Administración", exact: true }).getByRole("link", { name: "Reseñas", exact: true }).click();
    await expect(office.getByRole("heading", { name: "Reseñas recibidas" })).toBeVisible();
    await office.getByRole("link", { name: "Invitaciones", exact: true }).click();
    const settings = office.getByRole("region", { name: "Campaña semanal" });
    await settings.getByLabel("Descuento en excursiones (%)").fill("15");
    await settings.getByLabel("Días de vigencia").fill("8");
    await settings.getByRole("button", { name: "Activar campaña" }).click();
    await expect(settings.getByRole("button", { name: "Pausar campaña" })).toBeVisible();
    expect(await db.surveyOffer.count({ where: { reservationId: source } })).toBe(0);
    const rowToInvite = office.getByRole("row").filter({ has: office.locator('input[name="viaje"][value="' + source + '"]') });
    await office.getByRole("link", { name: /Completar contacto/ }).click();
    const missingContact = office.getByRole("row").filter({ hasText: "Falta teléfono válido" });
    await expect(missingContact.first()).toBeVisible();
    await expect(missingContact.getByRole("button", { name: "Preparar mensaje" })).toHaveCount(0);
    await office.getByRole("link", { name: /Listas para invitar/ }).click();
    await office.getByRole("searchbox").fill("no-existe-esta-reserva");
    await office.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(office.getByText("Ningún viaje coincide con la búsqueda.")).toBeVisible();
    await office.getByRole("link", { name: "Limpiar" }).click();
    await expect(rowToInvite).toBeVisible();
    await rowToInvite.getByRole("checkbox").check();
    // Interceptá el enlace externo: el ensayo no contacta a WhatsApp ni envía mensajes.
    await staff.route("https://wa.me/**", r => r.fulfill({ contentType: "text/html", body: "WhatsApp de prueba" }));
    await rowToInvite.getByRole("button", { name: "Preparar mensaje" }).click();
    const draft = office.getByRole("region", { name: "Invitación seleccionada" });
    await expect(draft.getByText("Envío sin confirmar.")).toBeVisible();
    const popupPromise = office.waitForEvent("popup");
    await draft.getByRole("link", { name: /Abrir chat en WhatsApp/ }).click();
    const popup = await popupPromise;
    await expect(popup).toHaveURL(/^https:\/\/wa.me\/5492944123456/);
    const message = new URL(popup.url()).searchParams.get("text")!;
    await popup.close();
    expect(message).not.toContain("Google");
    const surveyUrl = message.slice(message.lastIndexOf("https://") >= 0 ? message.lastIndexOf("https://") : message.lastIndexOf("http://"));
    const issued = await db.surveyOffer.findUniqueOrThrow({ where: { reservationId: source } });
    expect(new URL(surveyUrl).searchParams.get("invitacion")).toBe(issued.id);
    expect(issued.sentRecordedAt).toBeNull();
    await draft.getByRole("button", { name: "Ya lo envié" }).click();
    await expect(draft.getByRole("status")).toContainText(adminEmail);
    expect((await db.surveyOffer.findUniqueOrThrow({ where: { id: issued.id } })).sentRecordedBy).toBe(adminEmail);
    await settings.getByRole("button", { name: "Pausar campaña" }).click();
    await expect(settings).toContainText("Pausada · 15%");
    await settings.getByText("Editar descuento y vigencia").click();
    await settings.getByLabel("Descuento en excursiones (%)").fill("10");
    await settings.getByRole("button", { name: "Guardar descuento" }).click();
    await expect(settings).toContainText("Pausada · 10%");
    await expect(settings.getByRole("button", { name: "Reanudar campaña" })).toBeVisible();
    await settings.getByRole("button", { name: "Reanudar campaña" }).click();
    await settings.getByRole("button", { name: "Pausar campaña" }).click();
    await expect(settings).toContainText("Pausada · 10%");
    await settings.getByText("Eliminar campaña", { exact: true }).click();
    await settings.getByRole("button", { name: "Confirmar eliminación" }).click();
    await expect(office.getByRole("status").filter({ hasText: "Campaña eliminada" })).toBeVisible();
    await expect(settings.getByRole("button", { name: "Activar campaña" })).toBeVisible();
    const historyRow = office.getByRole("row").filter({ has: office.locator('a[href*="invitacion=' + issued.id + '"]') });
    await expect(historyRow).toContainText("Envío registrado");
    await page.goto(surveyUrl);
    await expect(page.getByRole("link", { name: "Continuar con Google" })).toHaveAttribute("href", "/api/v1/auth/google?acceso=historial&invitacion=" + issued.id);
    await page.context().addCookies([{ name: "araucana_viajero", value: token, url: base }]);
    await page.goto(surveyUrl);
    await expect(page.locator("article")).toHaveCount(1);
    const card = page.locator("article").filter({ hasText: "Servicio público" });
    await expect(card.getByText(/recibí 15%/)).toBeVisible();
    await expect(card.getByRole("link", { name: /en Google/ })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Guardar calificación" })).toBeVisible();
    for (const field of ["driver", "punctuality", "vehicle", "cleanliness", "valueForMoney"])
      await card.locator(`label:has(input[name="${field}"][value="1"])`).click();
    await card.getByRole("button", { name: "Guardar calificación" }).click();
    await expect(card.getByText(/Tu descuento del 15%/)).toBeVisible();
    const offer = await db.surveyOffer.findUniqueOrThrow({ where: { reservationId: source } });
    expect(offer.coupon).toMatch(/^EX-/);
    await expect(card.getByRole("button", { name: "Copiar cupón" })).toBeVisible();
    await office.goto("/admin/reservas/nueva?servicio=excursion");
    const sale = office.locator("form").filter({ has: office.getByLabel("Código de descuento") });
    await sale.locator('input[name="email"]').fill("otra-persona@example.test");
    await sale.getByLabel("Importe total antes de descuentos").fill("4000");
    await sale.getByLabel("Código de descuento").fill(offer.coupon!.toLowerCase());
    await sale.getByRole("button", { name: "Aplicar cupón" }).click();
    await expect(sale.getByText(/Revisá el cupón y el email/)).toBeVisible();
    await sale.locator('input[name="email"]').fill(email);
    await sale.getByRole("button", { name: "Aplicar cupón" }).click();
    const summary = sale.locator("dl").filter({ hasText: "Total a cobrar" });
    await expect(summary).toContainText("Descuento (15%)");
    await expect(summary.locator("dd").last()).toContainText(/3[.]?400/);
    await sale.getByLabel("Importe total antes de descuentos").fill("5000");
    await expect(summary).toHaveCount(0);
    await expect(sale.getByRole("button", { name: "Registrar venta" })).toBeDisabled();
    await sale.getByRole("button", { name: "Quitar cupón" }).click();
    await expect(sale.getByRole("button", { name: "Registrar venta" })).toBeEnabled();
    expect((await db.surveyOffer.findUniqueOrThrow({ where: { id: offer.id } })).redeemedBookingId).toBeNull();
    const data = { excursionId: key, departureAt: new Date(), passengerCount: 1, totalCents: 400000,
      code: randomUUID(), shortCode: randomUUID().slice(0, 8), surveyCoupon: offer.coupon!,
      passenger: { firstName: "Prueba", lastName: "Cupón", documentType: "DNI", documentId: key + "-promo", phone: "123", email } };
    await expect(createExcursionBooking({ ...data, passenger: { ...data.passenger, email: "otro@example.test" } })).rejects.toBeInstanceOf(InvalidSurveyCoupon);
    const sales = await Promise.allSettled([createExcursionBooking(data),
      createExcursionBooking({ ...data, code: randomUUID(), shortCode: randomUUID().slice(0, 8) })]);
    const successes = sales.filter(result => result.status === "fulfilled");
    expect(successes).toHaveLength(1);
    expect(successes[0].value.totalCents).toBe(340000);
    expect((await db.surveyOffer.findUniqueOrThrow({ where: { id: offer.id } })).discountCents).toBe(60000);
    await page.reload();
    await expect(card.getByText("Descuento de excursión utilizado.")).toBeVisible();
    await office.goto("/admin/reservas/calificaciones");
    await office.getByRole("link", { name: /Seguimiento/ }).click();
    const caseRow = office.getByRole("row").filter({ has: office.locator('a[href="/admin/reservas/' + code + '"]') });
    await expect(caseRow).toContainText("Combi de prueba");
    await expect(caseRow).toContainText("chofer-" + key + "@example.test");
    await expect(caseRow).toContainText("San Martín de los Andes → Villa Traful");
    await expect(caseRow.getByRole("link", { name: "Llamar al pasajero" })).toHaveAttribute("href", "tel:+5492944123456");
    await caseRow.getByRole("button", { name: "Marcar atendida" }).click();
    await expect(caseRow).toHaveCount(0);
    await office.getByRole("link", { name: "Atendidas", exact: true }).click();
    await expect(caseRow).toContainText(adminEmail);
    await office.getByRole("link", { name: "Todas las reseñas", exact: true }).click();
    await expect(office).toHaveURL(/vista=resultados/);
    await db.tripReview.upsert({ where: { excursionBookingId: key }, update: {},
      create: { excursionBookingId: key, driver: 5, vehicle: 4, punctuality: 5, cleanliness: 4 } });
    await office.reload();
    const excursionReview = office.getByRole("row").filter({ has: office.locator('input[name="reserva"][value="' + key + '"]') });
    await excursionReview.getByText("Registrar equipo", { exact: true }).click();
    await excursionReview.getByLabel("Chofer de la reserva").selectOption(key);
    await excursionReview.getByLabel("Camioneta de la reserva").selectOption(key);
    await excursionReview.getByRole("button", { name: "Guardar equipo" }).click();
    await expect(office.getByRole("status").filter({ hasText: "Equipo del viaje guardado." })).toBeVisible();
    await office.reload();
    await expect(excursionReview.locator(".sv-crew")).toContainText("Combi de prueba");
    await expect(excursionReview.locator(".sv-crew")).toContainText("chofer-" + key + "@example.test");
    const row = office.getByRole("row").filter({ hasText: "15% · Canjeado" }).filter({ has: office.locator('a[href="/admin/reservas/' + code + '"]') });
    await expect(row).toHaveCount(1);
    const search = office.getByRole("searchbox", { name: "Nombre o código de reserva" });
    const reviewCode = key.slice(0, 7) + "0";
    await search.fill(reviewCode.slice(0, 4) + "-" + reviewCode.slice(4));
    await office.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(office).toHaveURL(/buscar=/);
    await expect(row).toHaveCount(1);
    await expect(excursionReview).toHaveCount(0);
    await search.fill("persona-sin-resena-" + key);
    await office.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(office.getByText("Ninguna reseña coincide con la búsqueda.")).toBeVisible();
    await office.getByRole("link", { name: "Limpiar búsqueda" }).click();
    await expect(excursionReview).toBeVisible();
    const comment = card.locator('textarea[name="comment"]');
    if (!await comment.isVisible()) await card.getByText("Calificación guardada · Ver o editar").click();
    await comment.fill("Agrego que el atraso fue de media hora.");
    await card.getByRole("button", { name: "Guardar calificación" }).click();
    await expect.poll(async () => (await db.tripReview.findUniqueOrThrow({ where: { reservationId: source } })).handledAt).toBeNull();
    await office.getByRole("link", { name: /Seguimiento/ }).click();
    await expect(caseRow).toContainText("el atraso fue de media hora");
  } finally {
    if (campaign) await db.surveyCampaign.upsert({ where: { id: campaign.id }, create: campaign, update: campaign });
    else await db.surveyCampaign.deleteMany({ where: { id: "post-trip" } });
    await staff.close();
    const offer = await db.surveyOffer.findUnique({ where: { reservationId: source } });
    await db.surveyOffer.deleteMany({ where: { reservationId: source } });
    if (offer?.redeemedBookingId) await db.excursionBooking.deleteMany({ where: { id: offer.redeemedBookingId } });
    await db.passenger.deleteMany({ where: { documentId: key + "-promo" } });
    await db.user.deleteMany({ where: { email: adminEmail } });
    await db.schedule.update({ where: { id: key }, data: { departureAt: oldSchedule.departureAt, arrivalAt: oldSchedule.arrivalAt } });
  }
});

test("la llegada a San Martín habilita la encuesta de hoy y una sola promoción en el IN/OUT", async ({ browser, page }) => {
  const office = await browser.newContext({ baseURL: base });
  const driver = await browser.newContext({ baseURL: base });
  const password = randomUUID();
  const adminEmail = "arribos-" + email;
  const pair = randomUUID();
  const surname = "Arribos" + key;
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const flight = randomUUID();
  const now = new Date();
  const midnight = new Date(argentinaDateKey(now) + "T00:00:00-03:00");
  const flightAt = new Date(Math.max(+midnight, +now - 45 * 60000));
  const oldCampaign = await db.surveyCampaign.findUnique({ where: { id: "post-trip" } });
  try {
    await db.surveyCampaign.upsert({ where: { id: "post-trip" }, update: { enabled: true, arrivalWaitMinutes: 30 },
      create: { id: "post-trip", enabled: true, percent: 12, validDays: 7, arrivalWaitMinutes: 30 } });
    const hash = await bcrypt.hash(password, 4);
    await db.user.create({ data: { email: adminEmail, role: "ADMIN", isActive: true, passwordHash: hash } });
    await db.user.update({ where: { id: key }, data: { passwordHash: hash } });
    await db.passenger.update({ where: { id: key + "0" }, data: { phone: "+5492944112233", lastName: surname } });
    await db.flight.create({ data: { id: flight, number: "AR1601", origin: "AEP", scheduledAt: flightAt,
      assignments: { create: { id: flight, vehicleId: key, driverId: key } } } });
    for (const [i, id] of ids.entries()) {
      await db.reservation.create({ data: { id, passengerId: key + "0", bookingMode: "AIRPORT",
        code: randomUUID(), shortCode: randomUUID().slice(0, 8).toUpperCase(), status: "CONFIRMED",
        roundTripId: i < 2 ? pair : null, totalCents: 1200000,
        airportDetails: { create: { direction: i === 1 ? "DEPARTURE" : "ARRIVAL", serviceDate: midnight,
          flightNumber: "AR1601", flightId: i === 0 ? flight : null, assignmentId: i === 0 ? flight : null } } } });
    }
    for (const [context, loginEmail] of [[office, adminEmail], [driver, "chofer-" + key + "@example.test"]] as const)
      expect((await context.request.post("/api/v1/auth/login", { data: { email: loginEmail, password } })).ok()).toBe(true);
    const back = await office.newPage();
    const path = "/admin/reservas/calificaciones?cola=llegadas&q=" + surname;
    await back.goto(path);
    const approval = (id: string) => back.locator('input[name="llegada"]').filter({ visible: true })
      .and(back.locator('input[value*="' + id + '"]'));
    await approval(ids[0]).check();
    await approval(ids[2]).check();
    await back.getByRole("button", { name: "Autorizar tanda de llegadas" }).click();
    await expect(back.getByRole("status").filter({ hasText: "Tanda autorizada" })).toBeVisible();
    expect(await db.surveyOffer.count({ where: { reservationId: { in: ids } } })).toBe(0);
    const jornada = await (await driver.request.get("/api/v1/driver/jornada")).json();
    const sheet = (jornada.servicios as ServicioApp[]).find(s => s.filas.some(f => f.arrivalReservationId === ids[0]));
    expect(sheet?.comprobante).toBeTruthy();
    const payload = { id: randomUUID(), tipo: "fin", at: new Date().toISOString(), servicioId: sheet!.id,
      vehicleId: key, comprobante: sheet!.comprobante };
    const mark = () => driver.request.post("/api/v1/driver/marcas", { data: payload });
    expect(await (await mark()).json()).toMatchObject({ estado: "guardada" });
    expect((await mark()).ok()).toBe(true);
    const arrival = await db.airportReservationDetails.findUniqueOrThrow({ where: { reservationId: ids[0] } });
    expect(arrival.arrivalCompletedById).toBe(key);
    expect(arrival.arrivalCompletedAt?.toISOString()).toBe(payload.at);
    await back.goto(path);
    const manual = back.getByRole("row").filter({ has: back.locator('input[name="reserva"][value="' + ids[2] + '"]') });
    await manual.getByRole("button", { name: "Confirmar que llegó" }).click();
    await expect(back.getByRole("status").filter({ hasText: "Llegada confirmada" })).toBeVisible();
    expect((await db.airportReservationDetails.findUniqueOrThrow({ where: { reservationId: ids[1] } })).arrivalCompletedAt).toBeNull();
    await prepareApprovedArrivals(new Date(+arrival.arrivalCompletedAt! - 1));
    expect(await db.surveyOffer.count({ where: { reservationId: { in: ids } } })).toBe(0);
    const due = new Date(Date.now() + 31 * 60000);
    await prepareApprovedArrivals(due, true);
    expect(await db.surveyOffer.count({ where: { reservationId: { in: ids } } })).toBe(0);
    await db.passenger.update({ where: { id: key + "0" }, data: { phone: "+5492944112234" } });
    await prepareApprovedArrivals(due);
    expect(await db.surveyOffer.count({ where: { reservationId: { in: ids } } })).toBe(0);
    await db.passenger.update({ where: { id: key + "0" }, data: { phone: "+5492944112233" } });
    await Promise.all([prepareApprovedArrivals(due), prepareApprovedArrivals(due)]);
    await prepareApprovedArrivals(due);
    expect(await db.surveyOffer.count({ where: { reservationId: { in: ids } } })).toBe(2);
    expect(await db.surveyOffer.findUnique({ where: { reservationId: ids[1] } })).toBeNull();
    const offer = await db.surveyOffer.findUniqueOrThrow({ where: { reservationId: ids[0] } });
    expect(offer.sentRecordedAt).toBeNull();
    await page.context().addCookies([{ name: "araucana_viajero", value: token, url: base }]);
    await page.goto("/mis-viajes?vista=historial&invitacion=" + offer.id);
    const card = page.locator("article").filter({ hasText: "Desde el aeropuerto Chapelco" });
    for (const field of ["driver", "punctuality", "vehicle", "cleanliness", "valueForMoney"])
      await card.locator('label:has(input[name="' + field + '"][value="4"])').click();
    await card.getByRole("button", { name: "Guardar calificación" }).click();
    await expect(card.getByText(/Tu descuento del/)).toBeVisible();
  } finally {
    await Promise.allSettled([office.close(), driver.close()]);
    await db.passenger.update({ where: { id: key + "0" }, data: { lastName: "Prueba", phone: "123" } });
    await db.surveyOffer.deleteMany({ where: { reservationId: { in: ids } } });
    await db.driverServiceMark.deleteMany({ where: { driverId: key } });
    await db.reservation.deleteMany({ where: { id: { in: ids } } });
    await db.flight.deleteMany({ where: { id: flight } });
    await db.user.deleteMany({ where: { email: adminEmail } });
    if (oldCampaign) await db.surveyCampaign.update({ where: { id: oldCampaign.id }, data: oldCampaign });
    else await db.surveyCampaign.deleteMany({ where: { id: "post-trip" } });
  }
});

test("el pasajero reserva desde su cupón y oficina comparte el cupo", async ({ page, browser }) => {
  const staff = await browser.newContext({ baseURL: base });
  const excursionId = randomUUID();
  const officeEmail = "excursiones-" + email;
  const password = randomUUID();
  const departureAt = new Date(Date.now() + 2 * 86400000);
  const { departures: [departure] } = await db.excursion.create({
    data: { id: excursionId, name: "Lagos online de prueba", description: "Excursión con guía", duration: "4 horas",
      isPublished: true, priceCents: 4500000, currency: "ARS", onlineCapacity: 2,
      photos: { create: { blobPathname: "excursion-photos/mock/prueba.jpg", contentType: "image/jpeg" } },
      departures: { create: { departureAt } } },
    include: { departures: true }
  });
  const offer = await db.surveyOffer.create({ data: {
    excursionBookingId: key, recipientEmail: email, authorizedPhone: "+5492944112233",
    percent: 15, expiresAt: new Date(Date.now() + 7 * 86400000), coupon: "EX-" + key.replaceAll("-", "").slice(0, 16).toUpperCase(),
    createdById: key
  } });
  const otherId = randomUUID();
  const other = await db.travelerAccount.create({ data: { googleSub: otherId, hostedEmail: false, email: "otro-" + email } });
  const request = { code: createReservationCode(), excursionId, departureId: departure.id, count: 1,
    expectedUnitCents: 4500000, expectedCurrency: "ARS", expectedPercent: 15, offerId: offer.id,
    firstName: "Ana", lastName: "Prueba", documentType: "DNI", documentId: "12345678", phone: "+5492944112233" };
  try {
    await expect(bookOnlineExcursion(other, request)).rejects.toThrow("El cupón venció o ya fue utilizado");
    await page.context().addCookies([{ name: "araucana_viajero", value: token, url: base }]);
    await page.goto("/mis-viajes?vista=historial&invitacion=" + offer.id);
    await page.getByRole("link", { name: "Reservar excursión con descuento" }).click();
    await page.getByRole("listitem").filter({ hasText: "Lagos online de prueba" }).getByRole("link", { name: "Elegir salida" }).click();
    await expect(page.getByRole("button", { name: "Quitar un pasajero" })).toBeDisabled();
    await page.getByRole("button", { name: "Sumar un pasajero" }).click();
    await expect(page.getByLabel("Pasajeros", { exact: true })).toHaveValue("2");
    await expect(page.getByRole("button", { name: "Sumar un pasajero" })).toBeDisabled();
    await page.getByLabel("Apellido").fill("Prueba");
    await page.getByLabel("Número de documento").fill("12345678");
    await page.getByLabel("Teléfono").fill("+5492944112233");
    await expect(page.getByText("Descuento del 15%")).toBeVisible();
    await expect(page.getByText(/76[.]500/)).toBeVisible();
    await page.getByRole("button", { name: "Reservar excursión", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /Reserva.*guardada/ })).toContainText("76.500");
    const saved = await db.excursionBooking.findFirstOrThrow({ where: { excursionId, status: "PENDING_PAYMENT" } });
    expect(saved).toMatchObject({ onlineTravelerId: key, passengerCount: 2, totalCents: 7650000, paidAt: null });
    expect((await db.surveyOffer.findUniqueOrThrow({ where: { id: offer.id } })).redeemedBookingId).toBe(saved.id);
    await expect(bookOnlineExcursion(other, { ...request, offerId: "", expectedPercent: 0 })).rejects.toThrow(/no quedan/i);
    await expect(createExcursionBooking({ ...request, shortCode: "TEST5555", departureAt, passengerCount: 1,
      totalCents: 4500000, passenger: { ...request, email: other.email } })).rejects.toThrow(/no quedan/i);
    await db.user.create({ data: { email: officeEmail, passwordHash: await bcrypt.hash(password, 4), isActive: true, role: "ADMIN" } });
    expect((await staff.request.post("/api/v1/auth/login", { data: { email: officeEmail, password } })).ok()).toBe(true);
    const planilla = await staff.newPage();
    await planilla.goto("/admin/excursiones/planilla?date=" + argentinaDateKey(departureAt));
    await expect(planilla.getByText("Lagos online de prueba", { exact: false }).first()).toBeVisible();
    await expect(planilla.getByText("Cancelar reserva web", { exact: true })).toBeVisible();
    await page.goto("/mis-viajes");
    const card = page.locator("article").filter({ hasText: "Lagos online de prueba" });
    await card.getByText("Cancelar reserva", { exact: true }).click();
    await card.getByRole("button", { name: "Confirmar cancelación" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Reserva cancelada" })).toBeVisible();
    expect((await db.surveyOffer.findUniqueOrThrow({ where: { id: offer.id } })).redeemedBookingId).toBeNull();
    const noCoupon = { ...request, offerId: "", expectedPercent: 0, count: 2 };
    const owner = await db.travelerAccount.findUniqueOrThrow({ where: { googleSub: key } });
    const race = await Promise.allSettled([
      bookOnlineExcursion(other, { ...noCoupon, code: createReservationCode() }),
      bookOnlineExcursion(owner, { ...noCoupon, code: createReservationCode() })
    ]);
    expect(race.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await db.excursionBooking.count({ where: { excursionId, status: "PENDING_PAYMENT" } })).toBe(1);
  } finally {
    await db.surveyOffer.delete({ where: { id: offer.id } });
    const passengers = await db.excursionBooking.findMany({ where: { excursionId }, select: { passengerId: true } });
    await db.excursionBooking.deleteMany({ where: { excursionId } });
    await db.passenger.deleteMany({ where: { id: { in: passengers.map(p => p.passengerId) } } });
    await db.excursion.delete({ where: { id: excursionId } });
    await db.travelerAccount.deleteMany({ where: { googleSub: otherId } });
    await db.user.deleteMany({ where: { email: officeEmail } });
    await staff.close();
  }
});

test("un correo externo vincula sólo el traslado de su enlace privado y puede cerrar la sesión", async ({
  page
}) => {
  await db.travelerAccount.update({ where: { googleSub: key }, data: { hostedEmail: false } });
  await page.context().addCookies([{ name: "araucana_viajero", value: token, url: base }]);
  await page.goto(route);
  await expect(page.getByRole("link", { name: "Próximos (0)" })).toBeVisible();
  await page.getByLabel("Enlace de tu reserva").fill("/reservas/" + code);
  await page.getByRole("button", { name: "Vincular", exact: true }).click();
  await expect(page.getByRole("link", { name: "Próximos (1)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Historial (0)" })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("link", { name: "Contactar a la oficina" })).toBeVisible();
  expect(await db.travelerSession.count({ where: { tokenHash } })).toBe(0);
});

test("las fichas conectan la reseña con el pasajero unificado, la agencia y la unidad que hizo el viaje", async ({ page }) => {
  const adminEmail = "fichas-" + email;
  const password = randomUUID();
  const agency = "Agencia " + key;
  const other = key + "-extra";
  const rating = { driver: 5, punctuality: 3, vehicle: 4, cleanliness: 4, valueForMoney: null, comment: "Llegó limpia." };
  const first = key + "0";
  const second = key + "1";
  try {
    await db.user.create({ data: { email: adminEmail, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
    await db.referralAgency.create({ data: { name: agency, nameKey: agency.toLowerCase() } });
    await db.passenger.update({ where: { id: second }, data: { crmProfileId: first } });
    await db.vehicle.create({ data: { id: other, name: "Segunda combi" } });
    const seat = await db.seat.create({ data: { vehicleId: other, row: 1, column: 1, number: "1" } });
    await db.schedule.update({ where: { id: key }, data: {
      departureAt: new Date(Date.now() - 7200000), arrivalAt: new Date(Date.now() - 3600000),
      extraUnits: { create: { vehicleId: other } }
    } });
    await db.reservation.update({ where: { id: second }, data: { seatId: seat.id, referredBy: agency } });
    await db.tripReview.upsert({ where: { reservationId: second }, create: { reservationId: second, ...rating }, update: rating });
    await db.tripReview.deleteMany({ where: { OR: [{ reservationId: first }, { excursionBookingId: key }] } });
    await db.specialTrip.create({ data: { id: other, serviceDate: new Date(), client: agency, status: "COMPLETED", legs: [],
      destinationSearch: "Neuquén", billingMode: "FIXED", currency: "ARS", payments: [] } });
    expect((await page.request.post("/api/v1/auth/login", { data: { email: adminEmail, password } })).ok()).toBeTruthy();

    const summary = page.getByRole("region", { name: "Reseñas y satisfacción" });
    const metric = (name: string) => summary.locator("dt").filter({ hasText: name }).locator("..").locator("dd");
    await page.goto("/admin/pasajeros/" + second);
    await expect(page).toHaveURL(new RegExp(first + "$"));
    await expect(metric("Viajes realizados")).toHaveText("3");
    await expect(metric("Satisfacción promedio")).toHaveText("4 / 5");
    await summary.getByRole("link", { name: "Ver encuestas (1)" }).click();
    const row = page.getByRole("row").filter({ hasText: "Llegó limpia." });
    await expect(row).toHaveCount(1);
    await row.getByRole("link", { name: "Segunda combi" }).click();
    await expect(metric("Estado del vehículo")).toHaveText("4 / 5");
    await page.goto("/admin/naves/" + key);
    await expect(metric("Viajes con reseña")).toHaveText("0");
    await page.goto("/admin/choferes/" + key + "/actividad");
    await expect(metric("Atención del chofer")).toHaveText("Sin respuestas");
    await db.scheduleUnit.update({ where: { scheduleId_vehicleId: { scheduleId: key, vehicleId: other } }, data: { driverId: key } });
    await page.reload();
    await expect(metric("Atención del chofer")).toHaveText("5 / 5");
    await summary.getByRole("link", { name: "Ver encuestas (1)" }).click();
    await row.getByRole("link", { name: agency }).click();
    await expect(metric("Viajes realizados")).toHaveText("2");
    await expect(metric("Viajes con reseña")).toHaveText("1");
  } finally {
    await db.reservation.update({ where: { id: second }, data: { seatId: null, referredBy: null } });
    await db.passenger.update({ where: { id: second }, data: { crmProfileId: null } });
    await db.scheduleUnit.deleteMany({ where: { vehicleId: other } });
    await db.seat.deleteMany({ where: { vehicleId: other } });
    await db.vehicle.deleteMany({ where: { id: other } });
    await db.specialTrip.deleteMany({ where: { id: other } });
    await db.referralAgency.deleteMany({ where: { name: agency } });
    await db.user.deleteMany({ where: { email: adminEmail } });
  }
});
