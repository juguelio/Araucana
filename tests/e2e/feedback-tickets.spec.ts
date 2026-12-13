import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import sharp from "sharp";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se requiere una base de pruebas aislada.");
const db = new PrismaClient({ datasourceUrl: url });
const base = "/admin/mejoras";

test.afterAll(() => db.$disconnect());

test("las mejoras conservan conversación e historial y respetan los permisos por ticket", async ({ page }) => {
  test.skip(Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL), "La prueba de adjuntos usa solo almacenamiento local.");
  test.setTimeout(90_000);
  const suffix = randomUUID();
  const password = randomUUID();
  const passwordHash = await bcrypt.hash(password, 4);
  const users = {
    author: { name: "Ana Secretaría", role: "SECRETARY" },
    colleague: { name: "Lucía Secretaría", role: "SECRETARY" },
    admin: { name: "Martín Administración", role: "ADMIN" },
    superadmin: { name: "Sofía Superadministración", role: "SUPERADMIN" },
    accountant: { name: "Contabilidad", role: "ACCOUNTANT" }
  } as const;
  type Account = keyof typeof users;
  const emailFor = (account: Account) => `mejoras-${account}-${suffix}@example.test`;
  const accounts = Object.keys(users) as Account[];
  const login = async (account: Account) => {
    await page.context().clearCookies();
    const response = await page.request.post("/api/v1/auth/login", { data: { email: emailFor(account), password } });
    expect(response.status()).toBe(200);
  };
  const title = `Agregar filtro de reservas ${suffix}`;
  const updatedTitle = "Filtrar reservas por chofer";
  let ticketId: string | undefined;

  try {
    const loginKeys = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].flatMap((ip) => [`acceso-corta:${ip}`, `acceso-hora:${ip}`]);
    await db.rateLimitHit.deleteMany({ where: { key: { in: loginKeys } } });
    await db.user.createMany({
      data: accounts.map((account) => ({ ...users[account], email: emailFor(account), passwordHash, isActive: true }))
    });
    await login("author");
    const sourcePath = "/admin/reservas?estado=CONFIRMED#listado";
    await page.goto(sourcePath);
    const currentUrl = page.url();
    const navigation = page.getByRole("navigation", { name: "Administración" });
    const entry = navigation.getByRole("button", { name: "Ayudanos a mejorar!" });
    const modal = page.getByRole("dialog", { name: "Nuevo ticket" });
    await entry.click();
    await expect(modal).toBeVisible();
    await expect(page).toHaveURL(currentUrl);
    await expect(modal.getByText(currentUrl, { exact: true })).toBeVisible();
    await expect(modal.getByRole("textbox", { name: "Título" })).toBeFocused();
    await modal.getByRole("textbox", { name: "Título" }).fill(title);
    await modal.getByRole("textbox", { name: "Descripción" }).fill("Necesitamos filtrar la agenda.");
    await modal.getByRole("button", { name: "Crear ticket" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(modal).toBeHidden();
    const ticketPath = new URL(page.url()).pathname;
    ticketId = ticketPath.split("/").at(-1)!;
    await expect(page.getByRole("region", { name: "Estado" })).toContainText("Nuevo");
    await expect(page.getByRole("link", { name: sourcePath })).toHaveAttribute("href", sourcePath);
    await expect(page.getByLabel("Cambiar estado")).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/perfil#datos");
    await entry.click();
    await expect(modal.getByText(page.url(), { exact: true })).toBeVisible();
    expect((await modal.boundingBox())?.width).toBeLessThan(390);
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
    await expect(entry).toBeFocused();
    await entry.click();
    await modal.getByRole("link", { name: "Ver tickets creados" }).click();
    await expect(page.getByRole("heading", { name: "Mis tickets" })).toBeVisible();
    await expect(modal).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole("link", { name: title }).click();
    await page.getByRole("link", { name: "Editar ticket" }).click();
    await expect(page.getByRole("heading", { name: "Editar ticket" })).toBeVisible();
    await page.getByRole("textbox", { name: "Descripción" }).fill("Necesitamos filtrar la agenda por chofer.");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByRole("region", { name: "Descripción" })).toContainText("por chofer.");

    await page.getByRole("textbox", { name: "Comentario", exact: true }).fill("Adjunto el ejemplo.");
    await page.getByLabel("Enlaces").fill("https://example.test/reservas");
    await page.getByLabel("Imágenes").setInputFiles({
      name: "captura.png", mimeType: "image/png",
      buffer: await sharp({ create: { width: 32, height: 20, channels: 3, background: "#1f5b4f" } }).png().toBuffer()
    });
    await page.getByRole("button", { name: "Publicar comentario" }).click();
    await expect(page.getByText("Comentario publicado.")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Comentario", exact: true })).toHaveValue("");
    await expect(page.getByRole("link", { name: "https://example.test/reservas" })).toHaveAttribute("href", "https://example.test/reservas");
    const image = page.getByRole("img", { name: "captura.webp" });
    await expect(image).toHaveJSProperty("naturalWidth", 32);
    const imagePath = (await image.getAttribute("src"))!;
    const ownImage = await page.request.get(imagePath);
    expect(ownImage.ok()).toBe(true);
    expect(ownImage.headers()["cache-control"]).toBe("private, no-store");

    await login("colleague");
    await page.goto(base);
    await expect(page.getByRole("link", { name: title })).toHaveCount(0);
    expect((await page.request.get(ticketPath)).status()).toBe(404);
    expect((await page.request.get(`${ticketPath}/editar`)).status()).toBe(404);
    expect((await page.request.get(imagePath)).status()).toBe(404);

    await login("accountant");
    const accountantPage = await page.goto(base);
    expect(new URL(accountantPage!.url()).pathname).toBe("/admin/contabilidad");
    await expect(page.getByRole("button", { name: "Ayudanos a mejorar!" })).toHaveCount(0);
    expect((await page.request.get(imagePath)).status()).toBe(403);

    await login("admin");
    await page.goto(base);
    await expect(page.getByRole("heading", { name: "Todos los tickets" })).toBeVisible();
    await page.getByRole("link", { name: title }).click();
    expect((await page.request.get(imagePath)).ok()).toBe(true);
    await page.getByRole("link", { name: "Editar ticket" }).click();
    await expect(page.getByRole("heading", { name: "Editar ticket" })).toBeVisible();
    await page.getByLabel("Título").fill(updatedTitle);
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByRole("heading", { name: updatedTitle })).toBeVisible();
    await page.getByLabel("Cambiar estado").selectOption("IN_REVIEW");
    await page.getByRole("button", { name: "Guardar estado" }).click();
    await expect(page.getByText("Cambios guardados.")).toBeVisible();

    await login("superadmin");
    await page.goto(base);
    await page.getByRole("link", { name: updatedTitle }).click();
    await expect(page).toHaveURL(new RegExp(`${ticketPath}$`));
    await page.getByRole("textbox", { name: "Comentario", exact: true }).fill("El pedido queda aprobado.");
    await page.getByRole("button", { name: "Publicar comentario" }).click();
    await expect(page.getByText("El pedido queda aprobado.", { exact: true })).toBeVisible();
    await page.getByLabel("Cambiar estado").selectOption("APPROVED");
    await page.getByRole("button", { name: "Guardar estado" }).click();
    await expect(page.getByText("Cambios guardados.")).toBeVisible();

    await login("author");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base);
    await expect(page.getByText("Aprobado", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: updatedTitle }).click();
    await expect(page.getByText("El pedido queda aprobado.")).toBeVisible();
    await expect(page.getByRole("link", { name: sourcePath })).toHaveAttribute("href", sourcePath);
    const history = page.getByRole("region", { name: "Historial" });
    await expect(history.getByText("Creó el ticket.")).toBeVisible();
    await expect(history.getByText("Cambió el estado.")).toHaveCount(2);
    const edit = history.getByRole("listitem").filter({ hasText: "Martín Administración" }).filter({ hasText: "Editó el ticket." });
    await edit.getByText("Ver cambios").click();
    await expect(edit.getByText(title, { exact: true })).toBeVisible();
    await expect(edit.getByText(updatedTitle, { exact: true })).toBeVisible();
    expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);

    await page.context().clearCookies();
    expect((await page.request.get(imagePath)).status()).toBe(401);
  } finally {
    const tickets = await db.feedbackTicket.findMany({
      where: { OR: [{ id: ticketId ?? "" }, { title }] }, select: { id: true }
    });
    const ids = tickets.map((ticket) => ticket.id);
    const images = await db.feedbackImage.findMany({ where: { comment: { ticketId: { in: ids } } } });
    await db.feedbackTicket.deleteMany({ where: { id: { in: ids } } });
    await db.auditLog.deleteMany({ where: { OR: [
      { entity: "FEEDBACK_TICKET", entityId: { in: ids } },
      { actorEmail: { in: accounts.map(emailFor) } }
    ] } });
    await db.user.deleteMany({ where: { email: { in: accounts.map(emailFor) } } });
    await Promise.allSettled(images.filter((image) => image.storageKey.startsWith(".local-receipts/feedback/"))
      .map((image) => unlink(join(process.cwd(), image.storageKey))));
  }
});
