import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1" || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("Se requiere una base local aislada para las alertas del panel.");
}
const db = new PrismaClient({ datasourceUrl: url });
const id = randomUUID();
const admin = id + "A";
const choferes = ["Ana", "Beto", "Caro"].map((name, i) => ({ id: id + String(i + 1), email: `chofer-${i}-${id}@example.test`, name, role: "DRIVER", isActive: true }));
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Salta" }).format(new Date());
const fromDay = new Date(hoy + "T00:00:00Z");
const mensajes = ["Falta revisar cubiertas", "No cargó la planilla de ayer", "Vence el carnet el viernes"];
const avisoNave = "Cambiar el parabrisas";
const alertas = mensajes.map((message, i) => ({ id: randomUUID(), driverId: choferes[i].id, message, fromDay, createdById: admin }));
const aviso = { id: randomUUID(), message: avisoNave, fromDay, createdById: admin };

test.beforeAll(async () => {
  await db.user.create({ data: { id: admin, email: `admin-${id}@example.test`, name: "Oficina", role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(id, 4) } });
  await db.user.createMany({ data: choferes });
  const nave = await db.vehicle.create({ data: { name: `Unidad ${id.slice(0, 4)}` } });
  await db.panelAlert.createMany({ data: [...alertas, { ...aviso, vehicleId: nave.id }] });
});

test.afterAll(async () => {
  await db.panelAlert.deleteMany({ where: { createdById: admin } });
  await db.vehicle.deleteMany({ where: { name: `Unidad ${id.slice(0, 4)}` } });
  await db.user.deleteMany({ where: { email: { contains: id } } });
  await db.$disconnect();
});

async function entrar(page: Page) {
  const claves = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].flatMap(ip => [`acceso-corta:${ip}`, `acceso-hora:${ip}`]);
  await db.rateLimitHit.deleteMany({ where: { key: { in: claves } } });
  expect((await page.request.post("/api/v1/auth/login", { data: { email: `admin-${id}@example.test`, password: id } })).status()).toBe(200);
  await page.goto("/admin");
}

test("la oficina resuelve de una vez las alertas de choferes y las de naves quedan pendientes", async ({ page }) => {
  await entrar(page);
  const alertasDelPanel = page.getByRole("region", { name: "Alertas operativas" });
  await alertasDelPanel.getByRole("button", { name: /Choferes/ }).click();
  for (const mensaje of mensajes) await expect(alertasDelPanel.getByText(mensaje)).toBeVisible();

  page.once("dialog", dialogo => {
    expect(dialogo.message()).toBe("¿Resolver 3 alertas de choferes?");
    void dialogo.accept();
  });
  await alertasDelPanel.getByRole("button", { name: "Resolver todas (3)" }).click();
  await expect(alertasDelPanel.getByText("3 alertas resueltas.")).toBeVisible();
  for (const mensaje of mensajes) await expect(alertasDelPanel.getByText(mensaje)).toHaveCount(0);
  await expect(alertasDelPanel.getByRole("button", { name: /Resolver todas/ })).toHaveCount(0);

  const resueltas = await db.panelAlert.findMany({ where: { id: { in: alertas.map(a => a.id) } } });
  expect(resueltas).toHaveLength(3);
  expect(resueltas.every(a => a.resolvedAt !== null && a.resolvedById === admin)).toBe(true);
  expect((await db.panelAlert.findUniqueOrThrow({ where: { id: aviso.id } })).resolvedAt).toBeNull();

  await alertasDelPanel.getByRole("button", { name: /Naves/ }).click();
  const filaNave = alertasDelPanel.locator("ul li").filter({ hasText: avisoNave });
  await expect(filaNave).toHaveCount(1);
  await expect(filaNave).toBeVisible();
  // Una sola alerta a mano no necesita el botón: ya tiene el suyo en la fila.
  await expect(alertasDelPanel.getByRole("button", { name: /Resolver todas/ })).toHaveCount(0);
  await expect(alertasDelPanel.getByRole("button", { name: "Resolver", exact: true })).toHaveCount(1);
});
