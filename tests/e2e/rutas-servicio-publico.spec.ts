import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Estas pruebas de borrado requieren una base local aislada.");
}

const db = new PrismaClient({ datasourceUrl: url });
const token = randomUUID();
const email = `rutas-${token}@example.com`;
const password = `Prueba-${token}`;
const from = `! Terminal ${token}`;
const regular = `regular-${token}`;
const reserved = `reservada-${token}`;
const airport = `aeropuerto-${token}`;

test.beforeAll(async () => {
  await db.user.create({ data: { email, name: "Admin de prueba", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
  const common = { from, via: "Ruta 40", category: "Traslados", description: "", durationMin: 25, priceCents: 1200000, stops: [], featured: true };
  await db.travelRoute.createMany({ data: [
    { ...common, id: reserved, slug: reserved, to: "Otro destino de prueba" },
    { ...common, id: regular, slug: regular, to: "Terminal de prueba" },
    { ...common, id: airport, slug: airport, to: "Aeropuerto de prueba", bookingMode: "AIRPORT", specialType: "ARRIVAL" }
  ] });
});

test.afterAll(async () => {
  await db.reservation.deleteMany({ where: { code: token } });
  await db.passenger.deleteMany({ where: { id: token } });
  await db.travelRoute.deleteMany({ where: { id: { in: [regular, airport, reserved] } } });
  await db.auditLog.deleteMany({ where: { actorEmail: email } });
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});

test("separa Aeropuerto y sólo borra la ruta de Servicio público después de confirmar", async ({ page }) => {
  const session = await page.request.post("/api/v1/auth/login", { data: { email, password } });
  expect(session.status()).toBe(200);
  const headers = { Authorization: `Bearer ${(await session.json()).token}` };
  const api = "/api/v1/admin/routes";
  const list = await page.request.get(api, { headers });
  expect(list.status()).toBe(200);
  const ids = (await list.json()).routes.map((r: { id: string }) => r.id);
  expect(ids).toContain(regular);
  expect(ids).not.toContain(airport);
  expect((await page.request.delete(`${api}/${airport}`, { headers: { ...headers, "X-Confirm-Route-Id": airport } })).status()).toBe(404);
  expect((await page.request.delete(`${api}/${regular}`, { headers })).status()).toBe(428);
  expect((await page.request.delete(`${api}/${regular}`, { headers: { ...headers, "X-Confirm-Route-Id": airport } })).status()).toBe(428);

  await page.goto("/admin/aeropuerto/rutas");
  const airportSummary = page.getByText(`${from} → Aeropuerto de prueba · Activa`, { exact: true });
  await airportSummary.click();
  await page.getByLabel("Precio", { exact: true }).fill("13000");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page).toHaveURL(/\/admin\/aeropuerto\/rutas\?notice=/);
  expect(await db.travelRoute.findUnique({ where: { id: airport } })).toMatchObject({ priceCents: 1300000 });
  await expect(page.getByRole("button", { name: "Borrar", exact: true })).toHaveCount(0);
  await page.goto("/admin/rutas");
  const row = page.getByRole("row").filter({ hasText: `${from} → Terminal de prueba` });
  await expect(row).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: `${from} → Aeropuerto de prueba` })).toHaveCount(0);

  const button = row.getByRole("button", { name: "Borrar", exact: true });
  const dialog = page.waitForEvent("dialog");
  const click = button.click();
  const question = await dialog;
  expect(question.type()).toBe("confirm");
  expect(question.message()).toContain(`${from} → Terminal de prueba`);
  await question.dismiss();
  await click;
  await page.reload();
  await expect(row).toBeVisible();

  page.once("dialog", (confirmation) => confirmation.accept());
  await button.click();
  await expect(row).toHaveCount(0);
  expect(await db.travelRoute.findUnique({ where: { id: regular } })).toBeNull();
  expect(await db.travelRoute.findUnique({ where: { id: airport } })).toMatchObject({ isActive: true, bookingMode: "AIRPORT" });
});

test("confirmar la baja archiva una ruta con reserva directa y conserva su vínculo", async ({ request }) => {
  const session = await request.post("/api/v1/auth/login", { data: { email, password } });
  expect(session.status()).toBe(200);
  await db.reservation.create({
    data: {
      code: token, shortCode: token, totalCents: 100, route: { connect: { id: reserved } },
      passenger: { create: { id: token, firstName: "Prueba", lastName: "Local", email, phone: "", documentType: "DNI", documentId: token, nationality: "AR" } }
    }
  });
  const response = await request.delete(`/api/v1/admin/routes/${reserved}`, {
    headers: { Authorization: `Bearer ${(await session.json()).token}`, "X-Confirm-Route-Id": reserved }
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ archived: true });
  expect(await db.travelRoute.findUnique({ where: { id: reserved } })).toMatchObject({ isActive: false });
  expect(await db.reservation.findUnique({ where: { code: token } })).toMatchObject({ routeId: reserved });
});
