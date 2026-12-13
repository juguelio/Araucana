import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";
import { createReservationCode, createReservationShortCode, formatShortCode } from "../../src/lib/booking/codes";

if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
const prisma = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const email = `airport-payment-${randomUUID()}@example.com`;
const password = randomUUID();
let routeId: string;

test.beforeAll(async () => {
  await prisma.user.create({ data: { email, role: "SECRETARY", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
  const route = await prisma.travelRoute.create({ data: {
    slug: `airport-payment-${randomUUID()}`, from: "Aeropuerto", to: "San Martín", via: "Directo",
    durationMin: 60, priceCents: 10000, category: "Aeropuerto", description: "Prueba aislada", stops: [], bookingMode: "AIRPORT"
  } });
  routeId = route.id;
});
test.afterAll(async () => { await prisma.$disconnect(); });

async function reservation(firstName: string, flightNumber: string, totalCents: number, details: {
  roundTripId?: string;
  receiptBlobPathname?: string;
  direction?: string;
} = {}) {
  return prisma.reservation.create({ data: {
    code: createReservationCode(), shortCode: createReservationShortCode(), bookingMode: "AIRPORT", roundTripId: details.roundTripId,
    totalCents, route: { connect: { id: routeId } },
    passenger: { create: { firstName, lastName: "Prueba", email: "passenger@example.com", phone: "+5492944000000", documentType: "DNI", documentId: "TEST1234" } },
    payment: { create: { provider: "MANUAL", amountCents: totalCents, receiptBlobPathname: details.receiptBlobPathname } },
    airportDetails: { create: { flightNumber, direction: details.direction ?? "ARRIVAL", serviceDate: new Date() } }
  } });
}

test("registra una transferencia para dos vuelos y muestra el único comprobante desde ambas reservas", async ({ page }) => {
  const first = await reservation("Ana", "AR1670", 3500000);
  const second = await reservation("José", "AR1672", 4000000, { receiptBlobPathname: "isolated-test/transfer.pdf" });
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).ok()).toBeTruthy();
  await page.goto(`/admin/reservas?code=${first.code}`);
  await page.getByRole("button", { name: "Por cobrar. Ver estado y pago" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("searchbox", { name: "Agregar reservas a este pago" })).toHaveValue("");
  await modal.getByRole("button", { name: "Cerrar" }).click();
  await expect(page.getByRole("link", { name: "Registrar pago", exact: true })).toHaveCount(0);
  await page.goto(`/admin/reservas/${first.code}/pago`);
  await expect(page.locator('[aria-current="step"]')).toHaveText(/Reservas/);
  await page.getByLabel("Código de la otra reserva").fill(formatShortCode(second.shortCode));
  await page.getByRole("button", { name: "Agregar reserva" }).click();
  await page.getByRole("link", { name: "Revisar pago" }).click();
  await expect(page.locator('[aria-current="step"]')).toHaveText(/Datos del pago/);
  const summary = page.getByRole("region", { name: "Resumen del pago" });
  await expect(summary.getByText(/AR1670/)).toBeVisible();
  await expect(summary.getByText(/AR1672/)).toBeVisible();
  await expect(summary.getByText(/75\.000/)).toBeVisible();
  await page.getByLabel("Referencia (opcional)").fill("TRANSFER-123");
  await page.getByRole("button", { name: "Confirmar ambas reservas" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Ambas reservas quedaron confirmadas" })).toBeVisible();
  await expect(page.locator('[aria-current="step"]')).toHaveText(/Confirmación/);
  await expect(page.getByRole("link", { name: "Ver comprobante compartido" })).toHaveAttribute("href", `/admin/reservas/${second.code}/comprobante`);

  const paidFirst = await prisma.reservation.findUniqueOrThrow({ where: { id: first.id }, include: { payment: true } });
  const paidSecond = await prisma.reservation.findUniqueOrThrow({ where: { id: second.id }, include: { payment: true } });
  for (const paid of [paidFirst, paidSecond]) {
    expect(paid.status).toBe("CONFIRMED");
    expect(paid.payment).toMatchObject({ status: "APPROVED", method: "Transferencia", amountCents: paid.totalCents, externalRef: "TRANSFER-123" });
  }
  expect(paidFirst.payment?.transferGroupId).toBeTruthy();
  expect(paidSecond.payment?.transferGroupId).toBe(paidFirst.payment?.transferGroupId);
  expect(paidFirst.payment?.receiptBlobPathname).toBeNull();
  expect(paidSecond.payment?.receiptBlobPathname).toBe("isolated-test/transfer.pdf");
});

test("Por cobrar busca por pasajero o código y registra las reservas elegidas dentro del modal", async ({ page }) => {
  const roundTripId = randomUUID();
  const first = await reservation("Ana", "AR1670", 3500000, { roundTripId });
  const second = await reservation("Ana", "AR1671", 3500000, { roundTripId, direction: "DEPARTURE" });
  const apellidoExtra = randomUUID().slice(0, 6);
  const tercero = await reservation("José " + apellidoExtra, "AR1672", 2500000);
  const quitada = await reservation("Marina", "AR1673", 1800000);
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).ok()).toBeTruthy();
  await page.setViewportSize({ width: 375, height: 667 });
  const modal = page.getByRole("dialog");
  const buscar = modal.getByRole("searchbox", { name: "Agregar reservas a este pago" });
  const agregar = (code: string) => modal.getByRole("button", { name: "Agregar reserva " + formatShortCode(code) });
  for (const [actual, pareja] of [[second, first], [first, second]]) {
    await page.goto("/admin/reservas?code=" + actual.code);
    await page.getByRole("button", { name: "Por cobrar. Ver estado y pago" }).click();
    await expect(buscar).toHaveValue(formatShortCode(pareja.shortCode));
    await expect(agregar(pareja.shortCode)).toBeVisible();
    await expect(agregar(pareja.shortCode)).toHaveText("+");
    await expect(modal.getByRole("button", { name: "Registrar pago", exact: true })).toBeVisible();
  }
  await modal.getByLabel("Referencia (opcional)").fill("COBRO-MODAL");
  await agregar(second.shortCode).click();
  const agregadas = modal.getByRole("list", { name: "Reservas agregadas al pago" });
  await expect(agregadas.getByRole("listitem")).toHaveCount(1);
  await expect(agregadas.getByRole("button", { name: "Quitar reserva " + formatShortCode(second.shortCode) })).toBeVisible();
  await expect(modal.getByText(formatShortCode(first.shortCode), { exact: false })).toHaveCount(1);
  await expect(modal.getByText(/Total de 2 reservas.*70\.000/)).toBeVisible();
  await buscar.fill("Prueba Jose " + apellidoExtra);
  await agregar(tercero.shortCode).click();
  await buscar.fill(quitada.shortCode.toLowerCase());
  await agregar(quitada.shortCode).click();
  await modal.getByRole("button", { name: "Quitar reserva " + formatShortCode(quitada.shortCode) }).click();
  await buscar.fill(second.shortCode);
  await expect(modal.getByText(/Sin reservas pendientes/)).toBeVisible();
  await expect(agregadas.getByRole("listitem")).toHaveCount(2);
  await expect(agregadas.getByRole("button", { name: /Quitar reserva/ })).toHaveCount(2);
  await expect(modal.getByText(/Total de 3 reservas.*95\.000/)).toBeVisible();
  await expect(modal.getByLabel("Referencia (opcional)")).toHaveValue("COBRO-MODAL");
  expect(new URL(page.url()).searchParams.get("code")).toBe(first.code);
  await modal.getByRole("button", { name: "Registrar pago de 3 reservas" }).click();
  await expect(page.getByText("Transferencia registrada para 3 reservas.", { exact: true })).toBeVisible();
  const pagos = await prisma.payment.findMany({ where: { reservationId: { in: [first.id, second.id, tercero.id] } } });
  expect(pagos).toHaveLength(3);
  expect(pagos[0].transferGroupId).toBeTruthy();
  for (const pago of pagos) expect(pago).toMatchObject({ status: "APPROVED", transferGroupId: pagos[0].transferGroupId, externalRef: "COBRO-MODAL" });
  expect((await prisma.reservation.findUniqueOrThrow({ where: { id: quitada.id } })).status).toBe("PENDING_PAYMENT");
});

test("un importe editado durante el cobro mantiene el modal abierto y deja ambas reservas pendientes", async ({ page }) => {
  const base = await reservation("Eva", "AR1600", 2000000);
  const otra = await reservation("Cecilia", "AR1601", 1000000, { receiptBlobPathname: "isolated-test/previo.pdf" });
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).ok()).toBeTruthy();
  await page.goto("/admin/reservas?code=" + base.code);
  await page.getByRole("button", { name: "Por cobrar. Ver estado y pago" }).click();
  const modal = page.getByRole("dialog");
  const input = modal.getByRole("searchbox");
  await input.fill(otra.shortCode);
  await modal.getByRole("button", { name: "Agregar reserva " + formatShortCode(otra.shortCode) }).click();
  await expect(modal.getByText("Este pago usa el comprobante ya cargado en una de las reservas.")).toBeVisible();
  await prisma.reservation.update({ where: { id: otra.id }, data: { totalCents: 1500000 } });
  await modal.getByRole("button", { name: "Registrar pago de 2 reservas" }).click();
  await expect(modal.getByRole("alert")).toContainText("Cambió el importe");
  expect(await prisma.payment.count({ where: { reservationId: { in: [base.id, otra.id] }, status: "PENDING" } })).toBe(2);
  await modal.getByRole("button", { name: "Quitar reserva " + formatShortCode(otra.shortCode) }).click();
  await expect(modal.getByLabel("Comprobante (opcional)", { exact: true })).toBeEnabled();
});

test("agrupa tres reservas, permite corregir la selección y enlaza el comprobante desde cada reserva", async ({ page }) => {
  const first = await reservation("Ana", "AR1670", 3500000);
  const second = await reservation("José", "AR1672", 4000000);
  const third = await reservation("Julia", "AR1673", 2500000, { receiptBlobPathname: "isolated-test/group.pdf" });
  const removed = await reservation("Bruno", "AR1674", 3000000);
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).ok()).toBeTruthy();
  await page.goto(`/admin/reservas/${first.code}/pago`);
  const summary = page.getByRole("region", { name: "Resumen del pago" });
  for (const member of [second, removed, third]) {
    const shortCode = formatShortCode(member.shortCode);
    await page.getByLabel("Código de la otra reserva").fill(shortCode);
    await page.getByRole("button", { name: "Agregar reserva" }).click();
    await expect(summary.getByRole("link", { name: `Quitar reserva ${shortCode}` })).toBeVisible();
  }
  await page.getByRole("link", { name: "Revisar pago" }).click();
  await expect(page.getByRole("button", { name: "Confirmar 4 reservas" })).toBeVisible();
  await page.getByRole("link", { name: "Cambiar reservas" }).click();
  await summary.getByRole("link", { name: `Quitar reserva ${formatShortCode(removed.shortCode)}` }).click();
  await expect(summary.getByText(/100\.000/)).toBeVisible();
  await page.getByRole("link", { name: "Revisar pago" }).click();
  await page.getByRole("button", { name: "Confirmar 3 reservas" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Las 3 reservas quedaron confirmadas" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver comprobante compartido" })).toHaveAttribute("href", `/admin/reservas/${third.code}/comprobante`);
  await page.getByRole("link", { name: `Ver reserva ${formatShortCode(second.shortCode)}` }).click();
  for (const member of [first, third]) {
    await expect(page.getByRole("link", { name: formatShortCode(member.shortCode), exact: true })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Ver comprobante compartido" })).toHaveAttribute("href", `/admin/reservas/${third.code}/comprobante`);

  const grouped = await prisma.payment.findMany({ where: { reservationId: { in: [first.id, second.id, third.id] } } });
  expect(new Set(grouped.map(({ transferGroupId }) => transferGroupId)).size).toBe(1);
  expect(grouped.map(({ amountCents }) => amountCents).sort()).toEqual([2500000, 3500000, 4000000]);
  expect((await prisma.reservation.findUniqueOrThrow({ where: { id: removed.id } })).status).toBe("PENDING_PAYMENT");
});
