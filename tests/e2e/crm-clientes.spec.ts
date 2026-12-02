import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se requiere una base de pruebas aislada.");
const db = new PrismaClient({ datasourceUrl: url });
test.afterAll(() => db.$disconnect());

for (const role of ["ADMIN", "SECRETARY"] as const) {
  test(`Clientes se abre desde el CRM con las pestañas de ${role}`, async ({ page }) => {
    const password = randomUUID();
    const email = `crm-${password}@example.test`;
    const user = await db.user.create({ data: { role, email, isActive: true, passwordHash: await bcrypt.hash(password, 4) } });
    try {
      expect((await page.request.post("/api/v1/auth/login", { data: { email, password } })).status()).toBe(200);
      await page.goto("/admin/clientes");
      const menu = page.getByRole("navigation", { name: "Administración", exact: true });
      const crm = menu.getByRole("link", { name: "CRM", exact: true });
      const tabs = page.getByRole("navigation", { name: "Secciones del CRM" });
      await expect(menu.getByRole("link", { name: "Clientes" })).toHaveCount(0);
      await expect(crm).toHaveAttribute("aria-current", "page");
      await crm.click();
      if (role === "ADMIN") {
        await expect(tabs.getByRole("link", { name: "Usuarios y roles" })).toHaveAttribute("aria-current", "page");
        await tabs.getByRole("link", { name: "Pasajeros" }).click();
        await expect(tabs.getByRole("link", { name: "Pasajeros" })).toHaveAttribute("aria-current", "page");
        await expect(crm).toHaveAttribute("aria-current", "page");
        await tabs.getByRole("link", { name: "Clientes" }).click();
      } else {
        await expect(tabs.getByRole("link")).toHaveCount(1);
      }
      await expect(tabs.getByRole("link", { name: "Clientes" })).toHaveAttribute("aria-current", "page");
      await page.getByRole("link", { name: "Nuevo cliente" }).click();
      await expect(page.getByLabel("Nombre en el panel")).toBeVisible();
    } finally {
      await db.user.delete({ where: { id: user.id } });
    }
  });
}
