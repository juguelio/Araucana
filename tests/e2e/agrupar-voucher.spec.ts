import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se requiere una base aislada.");
const db = new PrismaClient({ datasourceUrl: url });
const key = randomUUID();
const email = `grupo-${key}@example.test`;
const client = "Pucón " + key.slice(0, 8);
const trip = { client, serviceDate: new Date("2032-02-11"), passengers: 40, status: "CONFIRMED",
  destinationSearch: "Loi Suites → Pucón", currency: "ARS", billingMode: "FIXED", totalCents: 100000, legs: [], payments: [] };

test.afterAll(async () => {
  await db.specialTrip.deleteMany({ where: { client } });
  await db.reservation.deleteMany({ where: { passenger: { email } } });
  await db.passenger.deleteMany({ where: { email } });
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});

test("agrupa cinco privados y un especial, actualiza el voucher y desvincula sin cancelar", async ({ page }) => {
  test.setTimeout(90000);
  await db.user.create({ data: { email, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(key, 4) } });
  const parent = await db.specialTrip.create({ data: trip });
  const child = await db.specialTrip.create({ data: { ...trip, serviceDate: new Date("2032-02-12"), destinationSearch: "Termas", passengers: 8 } });
  const passenger = await db.passenger.create({ data: { firstName: "Grupo", lastName: "Prueba", email,
    documentId: key, documentType: "DNI", phone: "123456789" } });
  for (const [i, count] of [15,12,13,20,20].entries()) {
    await db.reservation.create({ data: { code: randomUUID().toUpperCase(), shortCode: key.slice(0, 5) + i,
      passengerId: passenger.id, passengerCount: count, status: "CONFIRMED", totalCents: 9000, bookingMode: "AIRPORT",
      airportDetails: { create: { isPrivate: true, referenceName: client, direction: i < 3 ? "ARRIVAL" : "DEPARTURE",
        serviceDate: new Date(i < 3 ? "2032-02-10" : "2032-02-15"), flightNumber: "AR166" + i, pickupAddress: "Loi Suites" } } } });
  }
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: key } })).status()).toBe(200);
  await page.setViewportSize({ width: 390, height: 844 });
  const path = "/admin/viajes-especiales/" + parent.id;
  await page.goto(path);
  await page.getByRole("button", { name: "Agrupar reservas" }).click();
  const modal = page.getByRole("dialog");
  await modal.getByRole("searchbox").fill(client);
  await expect(modal.getByText("Todas las fechas")).toBeVisible();
  await expect(modal.getByRole("checkbox")).toHaveCount(6);
  await modal.getByText("Seleccionar privados del grupo (5)").click();
  await modal.getByText("Termas").click();
  await expect(modal.getByText("IN 40/40 ✓", { exact: true })).toBeVisible();
  await expect(modal.getByText("OUT 40/40 ✓", { exact: true })).toBeVisible();
  await modal.getByText("Vincular reservas (6)").click();
  await page.getByText("Voucher unificado", { exact: true }).click();
  const rows = page.locator(".voucher-tabla tbody tr");
  await expect(rows).toHaveCount(7);
  await expect(rows.first()).toContainText("10/02/2032");
  await expect(rows.last()).toContainText("15/02/2032");
  await expect(rows.nth(4)).toContainText("Termas");
  const voucher = page.url();
  await db.specialTrip.update({ where: { id: child.id }, data: { status: "CANCELLED" } });
  await page.reload();
  await expect(rows).toHaveCount(6);
  await page.goto(path);
  await page.getByRole("button", { name: "Gestionar vínculos" }).click();
  await modal.getByText(/AR1660/).click();
  await modal.getByText("Guardar cambios (5)").click();
  await expect(modal).toHaveCount(0);
  await page.goto(voucher);
  await expect(rows).toHaveCount(5);
  expect(await db.reservation.count({ where: { passengerId: passenger.id, status: "CONFIRMED", totalCents: 9000 } })).toBe(5);
});
