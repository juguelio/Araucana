import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { expect, test } from "@playwright/test";
import { createReservationShortCode } from "../../src/lib/booking/codes";

/**
 * Detalle de reserva: «Derivado por» tiene que verse aunque la reserva se haya cargado
 * desde el listado (#485).
 */
if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
if (!["localhost", "127.0.0.1"].includes(new URL(process.env.E2E_DATABASE_URL).hostname)) throw new Error("Local database only");

const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
const suffix = randomUUID();
const email = `derivado-${suffix}@example.com`;
const password = `Test-${suffix}`;
const agencyName = `Agencia Los Andes ${suffix.slice(0, 8)}`;
const conAgencia = `ARC-2611-${randomUUID().replaceAll("-", "").toUpperCase()}`;
const sinAgencia = `ARC-2611-${randomUUID().replaceAll("-", "").toUpperCase()}`;

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Admin derivado", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 10) } });
  await db.referralAgency.create({ data: { name: agencyName, nameKey: agencyName.toLowerCase() } });
  const route = await db.travelRoute.create({
    data: { slug: `derivado-${suffix}`, from: "Aeropuerto Chapelco (CPC)", to: "San Martín", via: "Directo", durationMin: 30, priceCents: 1500000, category: "Argentina", description: "Prueba aislada", stops: [] }
  });
  const vehicle = await db.vehicle.create({ data: { name: `Derivado ${suffix}`, seats: { create: Array.from({ length: 4 }, (_, i) => ({ number: String(i + 1), row: i + 1, column: 1 })) } } });
  const day = new Date(Date.now() + 86400000 * 12).toISOString().slice(0, 10);
  const schedule = await db.schedule.create({
    data: { routeId: route.id, vehicleId: vehicle.id, departureAt: new Date(`${day}T10:09:00-03:00`), arrivalAt: new Date(`${day}T10:39:00-03:00`), status: "OPEN" }
  });
  await db.reservation.create({
    data: {
      code: conAgencia,
      shortCode: createReservationShortCode(),
      schedule: { connect: { id: schedule.id } },
      route: { connect: { id: route.id } },
      passengerCount: 1,
      status: "PENDING_PAYMENT",
      totalCents: 1500000,
      currency: "ARS",
      referralAgency: { connect: { name: agencyName } },
      passenger: { create: { firstName: "Con", lastName: "Agencia", email: `con-${suffix}@example.com`, phone: "+549****0001", documentType: "DNI", documentId: "30111223" } }
    }
  });
  await db.reservation.create({
    data: {
      code: sinAgencia,
      shortCode: createReservationShortCode(),
      schedule: { connect: { id: schedule.id } },
      route: { connect: { id: route.id } },
      passengerCount: 1,
      status: "PENDING_PAYMENT",
      totalCents: 1500000,
      currency: "ARS",
      passenger: { create: { firstName: "Sin", lastName: "Derivacion", email: `sin-${suffix}@example.com`, phone: "+549****0002", documentType: "DNI", documentId: "30111224" } }
    }
  });
});

test.afterAll(async () => {
  await db.reservation.deleteMany({ where: { code: { in: [conAgencia, sinAgencia] } } });
  await db.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await db.rateLimitHit.deleteMany();
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
});

test("el detalle muestra «Derivado por» y distingue la venta directa", async ({ page }) => {
  await page.goto(`/admin/reservas/${conAgencia}`);
  await expect(page.getByText("Derivado por:", { exact: false })).toBeVisible();
  await expect(page.getByText(agencyName, { exact: true })).toBeVisible();
  await page.screenshot({ path: "/tmp/araucana-485-derivado.png", fullPage: true });

  await page.goto(`/admin/reservas/${sinAgencia}`);
  await expect(page.getByText("Derivado por:", { exact: false })).toBeVisible();
  await expect(page.getByText("Sin derivación", { exact: true })).toBeVisible();
});
