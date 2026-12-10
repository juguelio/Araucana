import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se requiere una base de pruebas aislada.");
const db = new PrismaClient({ datasourceUrl: url });
test.afterAll(() => db.$disconnect());

test("la ficha de la nave registra quién la guarda y la muestra en el chofer", async ({ page }) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(15_000);
  const key = randomUUID();
  const admin = await db.user.create({
    data: { email: `guarda-admin-${key}@example.test`, role: "ADMIN", isActive: true, passwordHash: await bcrypt.hash(key, 4) }
  });
  const driver = await db.user.create({
    data: { name: "Chofer de guarda", email: `guarda-chofer-${key}@example.test`, role: "DRIVER", isActive: true }
  });
  const first = await db.vehicle.create({ data: { name: "Nave de prueba A" } });
  const second = await db.vehicle.create({ data: { name: "Nave de prueba B" } });
  try {
    expect((await page.request.post("/api/v1/auth/login", { data: { email: admin.email, password: key } })).ok()).toBe(true);
    const area = page.getByRole("region", { name: "Guarda nocturna" });
    const select = area.getByRole("combobox");
    await page.goto(`/admin/naves/${first.id}`);
    await select.selectOption(driver.id);
    await area.getByRole("button", { name: "Guardar asignación" }).click();
    await expect(page.getByText("Guarda nocturna guardada.")).toBeVisible();
    await page.goto(`/admin/choferes/${driver.id}`);
    await expect(page.getByRole("region", { name: "Nave en guarda nocturna" }).getByRole("link", { name: first.name })).toBeVisible();
    await page.goto(`/admin/naves/${second.id}`);
    await expect(select.getByRole("option", { name: `Chofer de guarda · ${first.name}` })).toHaveAttribute("disabled", "");
    await page.goto(`/admin/naves/${first.id}`);
    await select.selectOption("");
    await area.getByRole("button", { name: "Guardar asignación" }).click();
    await expect(page.getByText("Guarda nocturna liberada.")).toBeVisible();
  } finally {
    await db.vehicle.deleteMany({ where: { id: { in: [first.id, second.id] } } });
    await db.user.deleteMany({ where: { id: { in: [admin.id, driver.id] } } });
  }
});
