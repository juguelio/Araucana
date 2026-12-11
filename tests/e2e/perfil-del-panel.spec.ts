import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import sharp from "sharp";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se requiere una base de pruebas aislada.");
const db = new PrismaClient({ datasourceUrl: url });
test.afterAll(() => db.$disconnect());

test("la cuenta del panel permite editar el perfil, cambiar la contraseña y cerrar sesión", async ({ page }) => {
  test.setTimeout(120_000);
  const password = randomUUID();
  const newPassword = randomUUID();
  const user = await db.user.create({
    data: {
      email: `perfil-${randomUUID()}@example.test`, name: "Ana Quiroga",
      passwordHash: await bcrypt.hash(password, 4), role: "SECRETARY", isActive: true
    }
  });
  const login = (password: string) => page.request.post("/api/v1/auth/login", { data: { email: user.email, password } });
  const sidebar = page.locator(".admin-sidebar");
  const profile = sidebar.getByRole("link", { name: /Mi perfil/ });
  const photoForm = page.getByRole("form", { name: "Foto de perfil" });
  const photo = photoForm.getByLabel("Elegir foto de perfil");
  const avatar = profile.locator("img");

  try {
    expect((await page.request.get("/perfil/foto")).status()).toBe(401);
    expect((await login(password)).ok()).toBe(true);
    await page.goto("/admin/reservas");
    await expect(profile).toHaveAccessibleName("Ana Quiroga Mi perfil");
    await expect(profile).toContainText("AQ");
    await profile.click();
    await expect(page.getByRole("heading", { name: "Mi perfil", exact: true })).toBeVisible();
    await expect(profile).toHaveAttribute("aria-current", "page");

    await page.getByLabel("Nombre y apellido").fill("Ana Pérez");
    await page.getByRole("button", { name: "Guardar nombre" }).click();
    await expect(page.getByText("Nombre actualizado.")).toBeVisible();
    await expect(profile).toHaveAccessibleName("Ana Pérez Mi perfil");

    await photo.setInputFiles({ name: "invalida.png", mimeType: "image/png", buffer: Buffer.from("sin imagen") });
    await page.getByRole("button", { name: "Guardar foto" }).click();
    await expect(photoForm.getByRole("alert")).toHaveText("No pudimos abrir la foto. Probá con otra imagen.");
    await expect(avatar).toHaveCount(0);

    const buffer = await sharp({ create: { width: 80, height: 60, channels: 3, background: "#16594f" } }).png().toBuffer();
    await photo.setInputFiles({ name: "perfil.png", mimeType: "image/png", buffer });
    await page.getByRole("button", { name: "Guardar foto" }).click();
    await expect(page.getByText("Foto actualizada.")).toBeVisible();
    await expect(avatar).toHaveJSProperty("naturalWidth", 160);
    const image = await page.request.get("/perfil/foto");
    expect(image.headers()["cache-control"]).toBe("private, no-store");
    expect(image.headers()["content-type"]).toBe("image/webp");

    await page.getByRole("link", { name: "Ir al panel" }).click();
    await expect(page).toHaveURL(/\/admin\/reservas$/);
    await expect(profile).toHaveAccessibleName("Ana Pérez Mi perfil");
    await expect(avatar).toHaveJSProperty("naturalWidth", 160);
    await page.setViewportSize({ width: 320, height: 740 });
    await expect(profile).toBeInViewport();
    expect(await sidebar.evaluate((element) => element.scrollWidth === element.clientWidth)).toBe(true);
    await profile.click();

    await page.getByRole("button", { name: "Quitar foto" }).click();
    await expect(page.getByText("Foto eliminada.")).toBeVisible();
    await expect(profile).toContainText("AP");
    expect((await page.request.get("/perfil/foto")).status()).toBe(404);

    await page.getByLabel("Contraseña actual", { exact: true }).fill(password);
    await page.getByLabel("Nueva contraseña", { exact: true }).fill(newPassword);
    await page.getByLabel("Repetir nueva contraseña", { exact: true }).fill(newPassword);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page.getByText("Contraseña actualizada. Se cerraron las demás sesiones.")).toBeVisible();
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL("/");
    expect((await page.request.get("/perfil/foto")).status()).toBe(401);
    expect((await login(password)).status()).toBe(401);
    expect((await login(newPassword)).ok()).toBe(true);
  } finally {
    await db.user.delete({ where: { id: user.id } });
  }
});
