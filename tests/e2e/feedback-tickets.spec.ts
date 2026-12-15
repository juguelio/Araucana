import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";
import sharp from "sharp";
import type { BookingNoticeFeed } from "../../src/lib/booking/notices";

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
    otherSuperadmin: { name: "Pedro Superadministración", role: "SUPERADMIN" },
    accountant: { name: "Contabilidad", role: "ACCOUNTANT" }
  } as const;
  type Account = keyof typeof users;
  const emailFor = (account: Account) => `mejoras-${account.toLowerCase()}-${suffix}@example.test`;
  const accounts = Object.keys(users) as Account[];
  const login = async (account: Account) => {
    await page.context().clearCookies();
    const response = await page.request.post("/api/v1/auth/login", { data: { email: emailFor(account), password } });
    expect(response.status()).toBe(200);
  };
  const title = `Agregar filtro de reservas ${suffix}`;
  const updatedTitle = "Filtrar reservas por chofer";
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Reservas").addRow(["Fecha", "Chofer"]);
  const spreadsheet = Buffer.from(await workbook.xlsx.writeBuffer());
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n%%EOF\n");
  const noticesPath = "/api/admin/booking-notices";
  const inquiryId = randomUUID();
  let ticketId: string | undefined;
  const readNotices = async (): Promise<BookingNoticeFeed> => {
    const response = await page.request.get(noticesPath);
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const markSeen = (noticeId: string) => page.request.post(noticesPath, { data: { noticeId } });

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
    const attachments = modal.getByLabel("Archivos adjuntos");
    await attachments.setInputFiles({ name: "planilla.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from("Este archivo no es una planilla.") });
    await modal.getByRole("button", { name: "Crear ticket" }).click();
    await expect(modal.getByText("No pudimos reconocer una de las planillas. Elegí un archivo de Excel válido.")).toBeVisible();
    await expect(modal.getByRole("textbox", { name: "Título" })).toHaveValue(title);

    await attachments.setInputFiles([
      {
        name: "ejemplo.png", mimeType: "image/png",
        buffer: await sharp({ create: { width: 48, height: 30, channels: 3, background: "#1f5b4f" } }).png().toBuffer()
      },
      { name: "planilla.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: spreadsheet },
      { name: "informe.pdf", mimeType: "application/pdf", buffer: pdf }
    ]);
    await modal.getByRole("button", { name: "Crear ticket" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(modal).toBeHidden();
    const ticketPath = new URL(page.url()).pathname;
    ticketId = ticketPath.split("/").at(-1)!;
    const notice = await db.bookingNotice.findFirstOrThrow({
      where: { feedbackTicketId: ticketId }, select: { id: true }
    });
    expect((await readNotices()).pending.some((item) => item.id === notice.id)).toBe(false);
    expect((await markSeen(notice.id)).status()).toBe(404);
    await expect(page.getByRole("region", { name: "Estado" })).toContainText("Nuevo");
    await expect(page.getByRole("link", { name: sourcePath })).toHaveAttribute("href", sourcePath);
    const ticketImage = page.getByRole("img", { name: "ejemplo.webp" });
    await expect(ticketImage).toHaveJSProperty("naturalWidth", 48);
    const spreadsheetPath = (await page.getByRole("link", { name: "planilla.xlsx" }).getAttribute("href"))!;
    const spreadsheetResponse = await page.request.get(spreadsheetPath);
    expect(spreadsheetResponse.headers()["content-type"]).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(spreadsheetResponse.headers()["cache-control"]).toBe("private, no-store");
    expect(await spreadsheetResponse.body()).toEqual(spreadsheet);
    const pdfLink = page.getByRole("link", { name: "informe.pdf" });
    const pdfPath = (await pdfLink.getAttribute("href"))!;
    const [download] = await Promise.all([page.waitForEvent("download"), pdfLink.click()]);
    expect(download.suggestedFilename()).toBe("informe.pdf");
    const pdfResponse = await page.request.get(pdfPath);
    expect(pdfResponse.headers()["content-disposition"]).toMatch(/^attachment;/);
    expect(await pdfResponse.body()).toEqual(pdf);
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
    expect((await page.request.get(spreadsheetPath)).status()).toBe(404);
    expect((await page.request.get(pdfPath)).status()).toBe(404);

    await login("accountant");
    const accountantPage = await page.goto(base);
    expect(new URL(accountantPage!.url()).pathname).toBe("/admin/contabilidad");
    await expect(page.getByRole("button", { name: "Ayudanos a mejorar!" })).toHaveCount(0);
    expect((await page.request.get(imagePath)).status()).toBe(403);

    await login("admin");
    await db.bookingNotice.create({
      data: { id: inquiryId, name: "Consulta de prueba", email: "consulta@example.test", message: "Consulta para el panel." }
    });
    const adminFeed = await readNotices();
    expect(adminFeed.pending).toEqual(expect.arrayContaining([expect.objectContaining({ id: inquiryId, kind: "inquiry" })]));
    expect(adminFeed.pending.some((item) => item.id === notice.id)).toBe(false);
    expect((await markSeen(notice.id)).status()).toBe(404);
    await db.bookingNotice.delete({ where: { id: inquiryId } });
    await page.goto(base);
    await expect(page.getByRole("heading", { name: "Todos los tickets" })).toBeVisible();
    await page.getByRole("link", { name: title }).click();
    expect((await page.request.get(imagePath)).ok()).toBe(true);
    expect((await page.request.get(spreadsheetPath)).ok()).toBe(true);
    await page.getByRole("link", { name: "Editar ticket" }).click();
    await expect(page.getByRole("heading", { name: "Editar ticket" })).toBeVisible();
    await page.getByLabel("Título").fill(updatedTitle);
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByRole("heading", { name: updatedTitle })).toBeVisible();
    await page.getByRole("button", { name: "Asignarme" }).click();
    await expect(page.locator(".feedback-status").filter({ hasText: "En desarrollo" })).toBeVisible();
    expect((await readNotices()).feedbackCount).toBe(1);
    await page.goto(base + "?tab=mine");
    await page.getByRole("searchbox", { name: "Buscar tickets" }).fill("Filtrar reservas");
    await page.getByLabel("Módulo", { exact: true }).selectOption("reservas");
    await page.getByRole("button", { name: "Filtrar", exact: true }).click();
    await expect(page).toHaveURL(/module=reservas/);
    await page.getByRole("link", { name: "Ver Kanban" }).click();
    await expect(page.locator(".feedback-board").getByRole("link", { name: updatedTitle, exact: true })).toBeVisible();

    await login("superadmin");
    await page.goto(base);
    const banner = page.getByRole("complementary", { name: "Aviso del panel" });
    await expect(banner.getByRole("link", { name: `Ver ticket: ${updatedTitle}` })).toHaveAttribute("href", ticketPath);
    await page.getByRole("button", { name: /^Notificaciones/ }).click();
    const inbox = page.getByRole("dialog", { name: "Notificaciones" });
    const ticketNotice = inbox.getByRole("article").filter({ hasText: updatedTitle }).filter({ hasText: "Nuevo ticket de mejora" });
    await expect(ticketNotice.getByText("Nuevo ticket de mejora")).toBeVisible();
    await expect(ticketNotice.getByText("Creado por Ana Secretaría")).toBeVisible();
    await ticketNotice.getByRole("button", { name: "Marcar como visto" }).click();
    await expect(ticketNotice).toHaveCount(0);
    expect((await markSeen(notice.id)).status()).toBe(204);
    await inbox.getByRole("button", { name: "Vistos recientemente" }).click();
    await ticketNotice.getByRole("link", { name: "Ver ticket" }).click();
    await expect(inbox).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${ticketPath}$`));
    await page.getByRole("textbox", { name: "Comentario", exact: true }).fill("El pedido queda aprobado.");
    await page.getByRole("button", { name: "Publicar comentario" }).click();
    await expect(page.getByText("El pedido queda aprobado.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Asignarme" }).click();
    const resolve = async () => {
      await page.getByRole("button", { name: "Marcar como resuelto" }).click();
      const dialog = page.getByRole("dialog", { name: "Marcar como resuelto" });
      await dialog.getByRole("textbox").fill("Probá el filtro.");
      await dialog.getByRole("button", { name: "Marcar como resuelto" }).click();
      await expect(page.locator(".feedback-status").filter({ hasText: "Por validar" }).first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Aprobar y cerrar" })).toHaveCount(0);
    };
    await resolve();

    await login("otherSuperadmin");
    const otherFeed = await readNotices();
    expect(otherFeed.pending).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: notice.id, kind: "feedback", ticketId })
    ]));
    expect(otherFeed.recent.some((item) => item.id === notice.id)).toBe(false);

    await login("author");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base);
    await expect(page.locator(".feedback-list").getByText("Por validar", { exact: true })).toBeVisible();
    expect(await page.locator("body").evaluate(body => body.scrollWidth)).toBeLessThanOrEqual(390);
    const scheduled = await db.bookingNotice.findFirstOrThrow({ where: { feedbackTicketId: ticketId, createdAt: { gt: new Date() } } });
    expect(scheduled.createdAt.getTime() - Date.now()).toBeGreaterThan(47 * 3600000);
    expect((await markSeen(scheduled.id)).status()).toBe(404);
    await db.bookingNotice.update({ where: { id: scheduled.id }, data: { createdAt: new Date(Date.now() - 1000) } });
    expect((await readNotices()).pending).toContainEqual(expect.objectContaining({ id: scheduled.id }));
    expect((await readNotices()).pending).toContainEqual(expect.objectContaining({ event: "Tenés una solución para validar" }));
    await page.getByRole("link", { name: updatedTitle, exact: true }).click();
    await expect(page.getByText("El pedido queda aprobado.")).toBeVisible();
    await expect(page.getByRole("link", { name: sourcePath })).toHaveAttribute("href", sourcePath);
    await page.getByRole("button", { name: "Solicitar cambios" }).click();
    const changes = page.getByRole("dialog", { name: "Solicitar cambios" });
    await changes.getByRole("textbox").fill("Faltan choferes.");
    await changes.getByRole("button", { name: "Solicitar cambios" }).click();
    await expect(page.locator(".feedback-status").filter({ hasText: "Reabierto" })).toBeVisible();
    await login("superadmin");
    await page.goto(ticketPath);
    expect((await readNotices()).pending).toContainEqual(expect.objectContaining({ event: "Te solicitaron cambios" }));
    await resolve();
    await login("author");
    await page.goto(ticketPath);
    await page.getByRole("button", { name: "Aprobar y cerrar" }).click();
    await expect(page.locator(".feedback-status").filter({ hasText: "Cerrado" })).toBeVisible();
    expect(await db.bookingNotice.count({ where: { feedbackTicketId: ticketId, createdAt: { gt: new Date() } } })).toBe(0);
    const history = page.getByRole("region", { name: "Actividad e historial" });
    await expect(history.getByText("Creó el ticket.")).toBeVisible();
    await expect(history.getByText(/Envió la solución/)).toHaveCount(2);
    const edit = history.getByRole("listitem").filter({ hasText: "Martín Administración" }).filter({ hasText: "Editó el ticket." });
    await edit.getByText("Ver cambios").click();
    await expect(edit.getByText(title, { exact: true })).toBeVisible();
    await expect(edit.getByText(updatedTitle, { exact: true })).toBeVisible();
    expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);

    await page.context().clearCookies();
    expect((await page.request.get(imagePath)).status()).toBe(401);
    expect((await page.request.get(pdfPath)).status()).toBe(401);
  } finally {
    const tickets = await db.feedbackTicket.findMany({
      where: { OR: [{ id: ticketId ?? "" }, { title }] }, select: { id: true }
    });
    const ids = tickets.map((ticket) => ticket.id);
    const images = await db.feedbackImage.findMany({ where: { comment: { ticketId: { in: ids } } } });
    const attachments = await db.feedbackAttachment.findMany({ where: { ticketId: { in: ids } } });
    await db.feedbackTicket.deleteMany({ where: { id: { in: ids } } });
    await db.bookingNotice.deleteMany({ where: { id: inquiryId } });
    await db.auditLog.deleteMany({ where: { OR: [
      { entity: "FEEDBACK_TICKET", entityId: { in: ids } },
      { actorEmail: { in: accounts.map(emailFor) } }
    ] } });
    await db.user.deleteMany({ where: { email: { in: accounts.map(emailFor) } } });
    await Promise.allSettled([...images, ...attachments].filter((file) => file.storageKey.startsWith(".local-receipts/feedback/"))
      .map((file) => unlink(join(process.cwd(), file.storageKey))));
  }
});
