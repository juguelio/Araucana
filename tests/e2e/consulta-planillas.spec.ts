import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import * as X from "xlsx";
const url = process.env.E2E_DATABASE_URL;
if (
  !url ||
  process.env.E2E_ISOLATED_DATABASE !== "1" ||
  !["localhost", "127.0.0.1"].includes(new URL(url).hostname)
)
  throw Error("Se requiere base aislada local.");
const db = new PrismaClient({ datasourceUrl: url }),
  id = randomUUID(),
  email = id + "@example.test",
  month = "2042-04",
  key = "salary-reference:v1:" + month;
function book(rows: unknown[][], xls = false) {
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), "Datos");
  return {
    name: xls ? "archivo.xls" : "referencia.xlsx",
    mimeType: "application/octet-stream",
    buffer: X.write(wb, {
      type: "buffer",
      bookType: xls ? "biff8" : "xlsx",
      compression: true,
    }) as Buffer,
  };
}
test.afterAll(async () => {
  await db.accountingPeriodClose.deleteMany({
    where: { period: month, closedById: id },
  });
  await db.appSetting.deleteMany({
    where: {
      updatedBy: id,
      OR: [
        { key: { in: [key, "salary-working:v1:" + month] } },
        { key: { startsWith: "salary-working-history:v1:" + month + ":" } },
      ],
    },
  });
  await db.auditLog.deleteMany({ where: { actorId: id } });
  await db.user.deleteMany({ where: { id } });
  await db.$disconnect();
});
test("administración simula y confirma referencias sin registrar pagos", async ({
  page,
}) => {
  expect(await db.appSetting.count({ where: { key } })).toBe(0);
  const counts = () =>
    Promise.all([
      db.accountingEntry.count(),
      db.payrollSettlement.count(),
      db.payrollBankBatch.count(),
    ]);
  const before = await counts();
  await db.user.create({
    data: {
      id,
      email,
      role: "ADMIN",
      isActive: true,
      passwordHash: await bcrypt.hash(id, 4),
    },
  });
  expect(
    (
      await page.request.post("/api/v1/auth/login", {
        data: { email, password: id },
      })
    ).status(),
  ).toBe(200);
  await page.goto("/admin/contabilidad/referencias?month=" + month);
  await page
    .getByText("Importar tres planillas de referencia", { exact: true })
    .click();
  await page
    .locator("[name=novedades]")
    .setInputFiles(
      book([
        [
          Math.round(
            (Date.UTC(2042, 3, 1) - Date.UTC(1899, 11, 30)) / 86400000,
          ),
        ],
        [],
        ["Personal"],
        ["Persona sintética", "8 horas"],
      ]),
    );
  await page
    .locator("[name=distribucion]")
    .setInputFiles(
      book([
        ["Sueldos abril 2042"],
        [],
        ["Nombre", "Sueldo", "Descuento", "A depositar"],
        ["BPN"],
        ["Persona sintética", 12, null, 12],
      ]),
    );
  await page.locator("[name=bpn]").setInputFiles(
    book(
      [
        [
          "CBU destino",
          "CUIT destino",
          "Nombre destino",
          "Importe",
          "Moneda",
          "Referencia",
          "Fecha",
        ],
        [
          "dato sintético",
          "dato sintético",
          "Persona sintética",
          11,
          "ARS",
          "abril2042",
          52000,
        ],
      ],
      true,
    ),
  );
  await page.getByRole("button", { name: "Simular importación" }).click();
  await expect(
    page.getByRole("heading", { name: "Simulación · " + month }),
  ).toBeVisible();
  expect(await db.appSetting.count({ where: { key } })).toBe(0);
  await page.getByRole("checkbox", { name: /Confirmo importar/ }).check();
  await page.getByRole("button", { name: "Confirmar importación" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Período importado y verificado" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Simular importación" }).click();
  await expect(page.getByText(/Sin cambios: las tres fuentes/)).toBeVisible();
  await page.getByRole("link", { name: "Abrir mes importado" }).click();
  const navegar = (nombre: string) => page.getByRole("navigation", { name: "Vistas de la planilla" }).getByRole("link", { name: nombre }).click();
  await navegar("Fuentes originales");
  await expect(
    page.getByRole("rowheader", { name: /Persona sintética/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Editar copia" }).first().click();
  const original = (await db.appSetting.findUniqueOrThrow({ where: { key } }))
    .value;
  for (const [label, value] of [
    ["Horas extra (h)", "1,25"],
    ["Vacaciones (días)", "3"],
    ["Enfermedad (días)", "0"],
    ["Paternidad (días)", "2"],
    ["Adelantos (ARS)", "7"],
    ["Viáticos (ARS)", "8"],
    ["Efectivo (ARS)", "10"],
    ["BPN (ARS)", "25,75"],
  ])
    await page.getByRole("textbox", { name: label, exact: true }).fill(value);
  await page.getByRole("button", { name: "Guardar persona" }).click();
  await expect(page.getByText("Copia guardada.")).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "Horas extra (h)" }),
  ).toHaveValue("1,25");
  await expect(
    page.getByRole("textbox", { name: "Enfermedad (días)" }),
  ).toHaveValue("0,00");
  const stale = await page.context().newPage();
  await stale.goto(page.url());
  await page.getByLabel("Persona del período").selectOption("alta");
  await page.getByLabel("Nombre de la persona").fill("Otra sintética");
  await page
    .getByRole("textbox", { name: "BPN (ARS)", exact: true })
    .fill("14,25");
  await page.getByRole("button", { name: "Guardar persona" }).click();
  await expect(page.getByLabel("Nombre de la persona")).toHaveValue(
    "Otra sintética",
  );
  await page.getByRole("searchbox", { name: "Buscar persona" }).fill("sintetica");
  await expect(page.getByLabel("Nombre de la persona")).toHaveValue("Otra sintética");
  await expect(page.getByText("2 coincidencias")).toBeVisible();
  await page.getByRole("searchbox", { name: "Buscar persona" }).fill("inexistente");
  await expect(page.getByText("Sin coincidencias")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await navegar("Control y nómina BPN");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByText(/2 filas positivas/)).toContainText("40,00");
  await stale
    .getByRole("textbox", { name: "BPN (ARS)", exact: true })
    .fill("99");
  await stale.getByRole("button", { name: "Guardar persona" }).click();
  await expect(stale.locator("#operacion [role=alert]")).toContainText(
    "La copia cambió",
  );
  await stale.close();
  await page.getByText("Ver filas del PDF", { exact: true }).click();
  const shown = (
    await page
      .locator("details")
      .filter({ has: page.getByText("Ver filas del PDF", { exact: true }) })
      .locator("li")
      .allTextContents()
  )
    .join(" ")
    .replace(/\s+/g, " ");
  expect(shown).toContain("Persona sintética · $ 25,75");
  const dl = page.waitForEvent("download");
  await page.getByRole("link", { name: "Descargar nómina BPN (PDF)" }).click();
  const download = await dl;
  expect(download.suggestedFilename()).toContain(month);
  const bytes = await readFile((await download.path())!);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  }).promise;
  const text = (await (await doc.getPage(1)).getTextContent()).items
    .map((x) => ("str" in x ? x.str : ""))
    .join(" ")
    .replace(/\s+/g, " ");
  expect(text).toContain(month);
  expect(text).toMatch(/Persona sintética \$ 25,75/);
  expect(text).toMatch(/Otra sintética \$ 14,25/);
  expect(text).toMatch(/Total BPN \$ 40,00/);
  expect(text).toContain("No acredita pagos");
  await doc.cleanup();
  await navegar("Planilla de trabajo");
  expect(
    await db.auditLog.count({ where: { actorId: id, action: "EXPORT" } }),
  ).toBe(1);
  await page.getByLabel("Persona del período").selectOption("alta");
  await page.getByLabel("Nombre de la persona").fill("Destino pendiente");
  await page.getByLabel("Destino BPN previsto", { exact: false }).check();
  await page.getByRole("button", { name: "Guardar persona" }).click();
  await page.getByRole("navigation", { name: "Vistas de la planilla" }).getByRole("link", { name: /Control y nómina BPN.*1 sin importe/ }).click();
  await expect(page.getByText(/2 filas positivas/)).toContainText(
    "1 destino sin importe",
  );
  const partialDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "Descargar nómina BPN (PDF)" }).click();
  const partial = await getDocument({
    data: new Uint8Array(
      await readFile((await (await partialDownload).path())!),
    ),
    useSystemFonts: true,
  }).promise;
  const partialText = (await (await partial.getPage(1)).getTextContent()).items
    .map((x) => ("str" in x ? x.str : ""))
    .join(" ")
    .replace(/\s+/g, " ");
  expect(partialText).toContain("INCOMPLETA");
  expect(partialText).toContain("Destino pendiente Sin importe");
  expect(partialText).toContain("Total BPN parcial (informado) $ 40,00");
  await partial.cleanup();
  await page.getByRole("link", { name: /Completar importe: Destino pendiente/ }).click();
  await db.accountingPeriodClose.create({
    data: { period: month, closedAt: new Date(), closedById: id },
  });
  await page.getByRole("textbox", { name: "Viáticos (ARS)" }).fill("123");
  await page.getByRole("button", { name: "Guardar persona" }).click();
  await expect(page.locator("#operacion").getByRole("alert")).toContainText(
    "Mes cerrado",
  );
  expect(
    await db.appSetting.count({
      where: {
        key: { startsWith: "salary-working-history:v1:" + month + ":" },
        updatedBy: id,
      },
    }),
  ).toBe(3);
  expect(
    (await db.appSetting.findUniqueOrThrow({ where: { key } })).value,
  ).toEqual(original);
  expect(await counts()).toEqual(before);
});
