import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";
import { createReservationShortCode } from "../../src/lib/booking/codes";

/**
 * Voucher del ida y vuelta: muestra los dos tramos, suma el valor y lo pagado de los dos, y nombra el
 * código del otro tramo. Se abre con el enlace privado (el `code`), sin sesión.
 */
if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const roundTripId = randomUUID();
const adminEmail = `horarios-${roundTripId}@example.com`;
const passengerEmail = `ida-${roundTripId}@example.com`;
const tramos = {
  ida: { code: `ARC-2611-${randomUUID().replaceAll("-", "").toUpperCase()}`, shortCode: createReservationShortCode(), direction: "ARRIVAL", flight: "JA3181", day: "2031-04-10", paid: true },
  vuelta: { code: `ARC-2611-${randomUUID().replaceAll("-", "").toUpperCase()}`, shortCode: createReservationShortCode(), direction: "DEPARTURE", flight: "AR1655", day: "2031-04-15", paid: false }
};

test.beforeAll(async () => {
  await db.user.create({ data: { email: adminEmail, name: "Operaciones", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(roundTripId, 4) } });
  const passenger = await db.passenger.create({ data: { firstName: "Ida", lastName: "Vuelta", email: passengerEmail, phone: "+5492944000000", documentType: "DNI", documentId: "" } });
  const ida = await db.flight.create({ data: {
    id: roundTripId, number: `${tramos.ida.flight}-${roundTripId.slice(0, 6)}`, direction: "ARRIVAL", origin: "AEP", destination: "CPC",
    scheduledAt: new Date(`${tramos.ida.day}T13:05:00-03:00`)
  } });
  const vuelta = await db.flight.create({ data: {
    id: `${roundTripId}-out`, number: `${tramos.vuelta.flight}-${roundTripId.slice(0, 6)}`, direction: "DEPARTURE", origin: "CPC", destination: "AEP",
    scheduledAt: new Date(`${tramos.vuelta.day}T15:10:00-03:00`),
    pickupStartOverrideAt: new Date(`${tramos.vuelta.day}T12:17:00-03:00`)
  } });
  for (const tramo of Object.values(tramos)) {
    const vuelo = tramo.direction === "ARRIVAL" ? ida : vuelta;
    const route = await db.travelRoute.create({ data: {
      slug: `voucher-${tramo.direction.toLowerCase()}-${roundTripId}`, from: "Aeropuerto", to: "Ciudad", via: "Ruta 234", durationMin: 30,
      priceCents: 1200000, category: "aeropuerto", description: "Prueba aislada", stops: [], bookingMode: "AIRPORT"
    } });
    await db.reservation.create({ data: {
      routeId: route.id,
      code: tramo.code, shortCode: tramo.shortCode, roundTripId, bookingMode: "AIRPORT", status: tramo.paid ? "CONFIRMED" : "PENDING_PAYMENT",
      passengerCount: 1, totalCents: 1200000, currency: "ARS", passengerId: passenger.id,
      payment: { create: { provider: "MANUAL", status: tramo.paid ? "APPROVED" : "PENDING", amountCents: 1200000, currency: "ARS" } },
      airportDetails: { create: { flightNumber: vuelo.number, flightId: vuelo.id, direction: tramo.direction, serviceDate: new Date(`${tramo.day}T03:00:00Z`) } }
    } });
  }
});
test.afterAll(async () => {
  await db.reservation.deleteMany({ where: { roundTripId } });
  await db.flight.deleteMany({ where: { id: { in: [roundTripId, `${roundTripId}-out`] } } });
  await db.travelRoute.deleteMany({ where: { slug: { endsWith: roundTripId } } });
  await db.passenger.deleteMany({ where: { email: passengerEmail } });
  await db.auditLog.deleteMany({ where: { actorEmail: adminEmail } });
  await db.user.deleteMany({ where: { email: adminEmail } });
  await db.$disconnect();
});

test("el voucher de cualquiera de los tramos trae los dos, con el total del viaje", async ({ page }) => {
  for (const tramo of [tramos.ida, tramos.vuelta]) {
    await page.goto(`/reservas/${tramo.code}/voucher`);
    const filas = page.locator(".voucher-tabla tbody tr");
    await expect(filas).toHaveCount(2);
    await expect(filas.nth(0)).toContainText("JA3181");
    await expect(filas.nth(1)).toContainText("AR1655");
    await expect(filas.nth(0).locator(".voucher-recorrida")).toHaveCount(0);
    await expect(filas.nth(1).locator(".voucher-recorrida")).toHaveText("Inicio de recorrida 12:17");
    await expect(filas.nth(1)).toContainText("Vuelo 15:10");
    // La vuelta sin dirección cargada sale de la ciudad, no «Aeropuerto → Aeropuerto».
    await expect(filas.nth(1)).toContainText("San Martín de los Andes");

    const valores = page.locator(".voucher-valores");
    await expect(valores).toContainText("24.000");
    await expect(valores.locator(".voucher-saldo")).toContainText("12.000");
    await expect(page.locator(".voucher-ida-vuelta")).toContainText("Ida y vuelta");
  }
  await page.screenshot({ path: "/tmp/araucana-voucher-ida-vuelta.png", fullPage: true });
  await page.emulateMedia({ media: "print" });
  await expect(page.getByText("12:17", { exact: true })).toBeVisible();
});

test("Reservas abre el voucher desde el listado y reúne sus acciones en el documento", async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email: adminEmail, password: roundTripId } })).status()).toBe(200);
  const { ida } = tramos;
  await page.goto(`/admin/reservas?code=${ida.shortCode}&vista=todas`);
  const row = page.getByRole("listitem").filter({ has: page.locator(`a[href="/admin/reservas/${ida.code}"]`) });
  await row.locator("summary.menu-fila-boton").click();
  await expect(row.getByRole("button", { name: "Copiar voucher" })).toHaveCount(0);
  await expect(row.getByRole("link", { name: /WhatsApp/ })).toHaveCount(0);
  await row.getByRole("link", { name: "Voucher", exact: true }).click();
  await expect(page).toHaveURL(`/reservas/${ida.code}/voucher`);
  await expect(page.getByRole("button", { name: "Copiar voucher" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Enviar por WhatsApp" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Imprimir", exact: true })).toBeVisible();
});

test("al cargar o borrar una estimación coinciden el tablero, la orden de servicio, las reservas y los vouchers", async ({ page }) => {
  expect((await page.request.post("/api/v1/auth/login", { data: { email: adminEmail, password: roundTripId } })).status()).toBe(200);
  for (const estimada of [true, false]) {
    await page.goto(`/admin/aeropuerto/${roundTripId}/editar`);
    await page.getByLabel("Fecha y hora estimada (opcional)").fill(estimada ? `${tramos.ida.day}T13:37` : "");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page).toHaveURL(/\/admin\/aeropuerto\?date=/);
    const hora = estimada ? "13:37" : "13:05";
    await expect(page.locator(`#vuelo-${roundTripId} .flight-time strong`)).toHaveText(hora);
    await page.goto(`/admin/aeropuerto/orden-de-servicio/ver?date=${tramos.ida.day}&flight=${roundTripId}`);
    await expect(page.getByRole("heading", { name: new RegExp(tramos.ida.flight) })).toContainText(`llega ${hora}`);
    await page.goto(`/admin/reservas?code=${tramos.ida.shortCode}&vista=todas`);
    await expect(page.locator(".reservas-fila-hora")).toHaveText(hora + (estimada ? "Estimada" : ""));
    await page.goto(`/admin/reservas?code=${tramos.vuelta.shortCode}&vista=todas`);
    const enlaceIda = page.locator(".reservas-tramo");
    await expect(enlaceIda).toContainText(hora + (estimada ? " (est.)" : ""));
    await enlaceIda.click();
    const etiqueta = estimada ? "Horario estimado del vuelo" : "Horario del vuelo";
    await expect(page.getByText(etiqueta, { exact: true }).locator("..")).toContainText(hora);
    await page.goto(`/reservas/${tramos.ida.code}`);
    await expect(page.getByText(etiqueta, { exact: true }).locator("..")).toContainText(hora);
    for (const tramo of Object.values(tramos)) {
      await page.goto(`/reservas/${tramo.code}/voucher`);
      const filaIda = page.locator(".voucher-tabla tbody tr").filter({ hasText: tramos.ida.flight });
      await expect(filaIda.locator("td").nth(1)).toHaveText(hora + (estimada ? " (est.)" : ""));
    }
  }
});
