import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";
import { findPassengerMatches, contactFields } from "../../src/lib/crm/passenger-matches";
import { mergePassengers } from "../../src/lib/crm/merge-passengers";
import { randomUUID } from "node:crypto";

if (!process.env.E2E_DATABASE_URL || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Requires isolated E2E database");
const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
test.afterAll(() => db.$disconnect());

test("el CRM unifica sólo la selección y conserva el historial de traslados y excursiones", async ({ page }) => {
  const suffix = randomUUID();
  const email = `crm-${suffix}@example.com`;
  const lastName = "Pérez " + suffix;
  const data = { firstName: "María", lastName, documentType: "DNI", documentId: "12345678", phone: "+542944112345", email };
  await db.user.create({ data: { email, name: "Operador", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(suffix, 4) } });
  const primary = await db.passenger.create({ data });
  const alias = await db.passenger.create({ data: { ...data, email: `anterior-${email}`, firstName: "MARIA" } });
  const other = await db.passenger.create({ data: { ...data, email: `otra-${email}`, documentId: "87654321" } });
  const code = "CRM-" + suffix;
  await db.reservation.create({ data: { code, shortCode: suffix, passengerId: alias.id, totalCents: 500, passengerCount: 3 } });
  const excursion = await db.excursion.create({ data: { name: "Prueba", duration: "1 h", description: "Prueba CRM" } });
  await db.excursionBooking.create({ data: { code, shortCode: suffix, passengerId: primary.id, departureAt: new Date(),
    excursionId: excursion.id } });

  await page.goto("/admin/pasajeros/unificar");
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.post("/api/v1/auth/login", { data: { email, password: suffix } })).status()).toBe(200);
  await page.goto("/admin/pasajeros");
  await page.getByRole("link", { name: "Unificar pasajeros" }).click();
  const group = page.locator(".crm-match").filter({ has: page.getByRole("heading", { name: "María " + lastName, exact: true }) });
  while (await group.count() === 0 && await page.getByRole("link", { name: /Siguiente →/ }).count()) {
    await page.getByRole("link", { name: /Siguiente →/ }).click();
  }
  const primaryRow = group.getByRole("row").filter({ has: page.getByRole("cell", { name: email, exact: true }) });
  const aliasRow = group.getByRole("row").filter({ has: page.getByRole("cell", { name: alias.email, exact: true }) });
  await primaryRow.getByRole("checkbox").check();
  await aliasRow.getByRole("checkbox").check();
  await group.getByRole("button", { name: "Revisar selección (2)" }).click();
  await primaryRow.getByRole("radio").check();
  await group.getByRole("button", { name: "Confirmar unificación" }).click();
  await expect(page.getByText("Se unificaron las fichas en un solo contacto.")).toBeVisible();

  await page.getByRole("link", { name: "Volver a pasajeros" }).click();
  await page.getByLabel("Buscar pasajeros").fill(alias.email);
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page.getByText("1 contacto", { exact: true })).toBeVisible();
  const result = page.getByRole("row").filter({ hasText: primary.email });
  await expect(result.getByRole("cell", { name: "1", exact: true })).toHaveCount(2);
  await expect(result.getByRole("link")).toHaveAttribute("href", "/admin/reservas/" + code);
  expect((await db.passenger.findUniqueOrThrow({ where: { id: other.id } })).crmProfileId).toBeNull();
  expect(await db.reservation.findUnique({ where: { code } })).toMatchObject({ passengerId: alias.id, passengerCount: 3 });
  expect(await db.auditLog.count({ where: { entity: "PASSENGER", entityId: primary.id } })).toBe(1);
});

test("dos operadores concurrentes sólo confirman una unión y una revisión vencida se rechaza", async () => {
  const data = { firstName: "Prueba", lastName: randomUUID(), email: "", phone: "", documentType: "DNI", documentId: "32123456" };
  const rows = await Promise.all([1, 2, 3].map(() => db.passenger.create({ data, select: contactFields })));
  const [first, second, third] = rows;
  const [original] = findPassengerMatches(rows);
  const actor = { role: "ADMIN" };
  const versions = new Map(original.candidates.slice(0, 2).map(c => [c.id, c.version]));
  const results = await Promise.all([first, second].map(c => mergePassengers(db, actor, original.key, c.id, versions)));
  expect(results.filter(Boolean)).toHaveLength(1);

  const absorbed = results[0] ? second : first;
  const stale = new Map(original.candidates.filter(c => c.id !== absorbed.id).map(c => [c.id, c.version]));
  expect(await mergePassengers(db, actor, original.key, third.id, stale)).toBe(false);

  const current = await db.passenger.findMany({ where: { id: { in: rows.map(c => c.id) } }, select: contactFields });
  const [group] = findPassengerMatches(current);
  expect(group.candidates).toHaveLength(2);
  const reviewed = new Map(group.candidates.map(c => [c.id, c.version]));
  expect(await mergePassengers(db, actor, group.key, third.id, reviewed)).toBe(true);
  expect(await db.passenger.count({ where: { crmProfileId: third.id } })).toBe(2);
});
