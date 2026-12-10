import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se requiere una base de pruebas aislada.");
const db = new PrismaClient({ datasourceUrl: url });
const calendar = "/admin/usuarios/calendario";
test.afterAll(() => db.$disconnect());

test("CRM conserva las jornadas al vincular una cuenta, cambiar su rol y reimportar la planilla", async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  const token = randomUUID();
  const admin = await db.user.create({
    data: { email: `empleados-${token}@example.test`, passwordHash: await bcrypt.hash(token, 4), role: "ADMIN", isActive: true }
  });
  const name = `Mecánico Prueba ${token}`;
  const worker = await db.user.create({ data: { name, email: `taller-${token}@example.test`, role: "DRIVER" } });
  const date = new Date("2040-09-10");
  const secondDate = new Date("2040-09-11");
  const workDate = new Date("2040-09-12");
  try {
    const login = await page.request.post("/api/v1/auth/login", { data: { email: admin.email, password: token } });
    expect(login.status()).toBe(200);

    await page.goto("/admin/usuarios");
    await page.getByRole("link", { name: "Empleados", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Empleados", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Personal", exact: true }).click();
    await page.getByRole("link", { name: "Nuevo empleado" }).click();
    await page.getByLabel("Nombre y apellido").fill(name);
    await page.getByRole("button", { name: "Guardar empleado" }).click();
    await expect(page.getByText("Empleado registrado.")).toBeVisible();
    const employeeRow = page.getByRole("row").filter({ hasText: name });
    await expect(employeeRow).toContainText("Cuenta pendiente");
    const employee = await db.employee.findFirstOrThrow({ where: { name, userId: null } });

    await page.goto(`${calendar}?mes=2040-09&dia=2040-09-10&empleado=${employee.id}`);
    await page.getByLabel("Estado de la jornada").selectOption("OFF");
    await page.getByLabel("Observación (opcional)").fill("Franco coordinado");
    await page.getByRole("button", { name: "Guardar jornada" }).click();
    await expect(page.getByText("Jornada guardada.")).toBeVisible();
    const day = page.getByRole("region", { name: "Jornadas del día" });
    await expect(day.getByRole("listitem")).toContainText("Franco coordinado");

    await page.getByRole("link", { name: "Personal", exact: true }).click();
    await employeeRow.getByRole("link", { name: `Editar ficha de ${name}` }).click();
    await page.getByLabel("Cuenta de la app (opcional)").selectOption(worker.id);
    await page.getByRole("button", { name: "Guardar empleado" }).click();
    await expect(employeeRow).toContainText("Chofer");
    await employeeRow.getByRole("link", { name: worker.email }).click();
    await expect(page.getByRole("heading", { name: "Editar cuenta" })).toBeVisible();
    await page.locator('select[name="role"]').selectOption("SECRETARY");
    await page.getByRole("button", { name: "Guardar cuenta" }).click();
    await expect(page.getByText("Cuenta actualizada.")).toBeVisible();
    await page.getByRole("link", { name: "Personal", exact: true }).click();
    await page.getByLabel("Rol en la app").selectOption("SECRETARY");
    await page.getByRole("button", { name: "Buscar" }).click();
    await expect(page).toHaveURL(/rol=SECRETARY/);
    await expect(employeeRow).toContainText("Secretaria");

    await page.goto(`${calendar}?mes=2040-09&dia=2040-09-10&empleado=${employee.id}`);
    await expect(page.locator('select[name="empleado"] option:checked')).toHaveText(`${name} · Secretaria`);
    await expect(day.getByRole("listitem")).toContainText("Franco coordinado");
    await page.getByRole("link", { name: `Editar jornada de ${name}` }).click();
    await page.getByLabel("Estado de la jornada").selectOption("UNSET");
    await page.getByRole("button", { name: "Guardar jornada" }).click();
    await expect(page.getByText("No hay jornadas registradas para esta fecha.")).toBeVisible();

    await db.employeeDay.create({ data: { employeeId: employee.id, date: workDate, status: "WORK", note: "Observación del CRM" } });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Septiembre 2040");
    sheet.addRows([
      [name + " Septiembre 2040"], ["Fecha", "Viaje", null, "Vehículo"],
      [date, "Taller", null, 17], [secondDate, "Vacaciones"], [workDate, "Traslado de personal", null, "14 y 153"]
    ]);
    const file = { name: "jornadas.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await workbook.xlsx.writeBuffer()) };

    for (const expected of [1, 0]) {
      await page.getByRole("link", { name: "Importar planilla" }).click();
      await page.getByLabel("Archivo de jornadas").setInputFiles(file);
      await page.getByRole("button", { name: "Revisar planilla" }).click();
      await expect(page.getByRole("heading", { name: "Vista previa" })).toBeVisible();
      await expect(page.getByLabel(`Ficha para ${name}`)).toHaveValue(employee.id);
      await expect(page.getByLabel(`Ficha para ${name}`).locator("option:checked")).toContainText("Secretaria");
      await page.getByRole("button", { name: "Importar jornadas" }).click();
      await expect(page.getByText(new RegExp(`Jornadas importadas: ${expected}\\.`))).toBeVisible();
    }

    expect(await db.employeeDay.findMany({
      where: { employeeId: employee.id }, orderBy: { date: "asc" },
      select: { date: true, status: true, note: true, sourceActivity: true, sourceVehicle: true }
    })).toEqual([
      { date, status: "UNSET", note: null, sourceActivity: null, sourceVehicle: null },
      { date: secondDate, status: "VACATION", note: null, sourceActivity: null, sourceVehicle: null },
      { date: workDate, status: "WORK", note: "Observación del CRM", sourceActivity: "Traslado de personal", sourceVehicle: "14 y 153" }
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${calendar}?mes=2040-09&empleado=${employee.id}`);
    await page.getByRole("link", { name: /11 de septiembre de 2040, Vacaciones/ }).click();
    await expect(day.getByRole("listitem")).toContainText("Vacaciones");
    await page.getByRole("link", { name: /12 de septiembre de 2040, Trabajo/ }).click();
    await expect(day.getByRole("listitem")).toContainText("Nave del servicio según planilla · 14 y 153");
    expect(await page.locator(".employee-month").evaluate((calendar) => calendar.scrollWidth <= calendar.clientWidth)).toBe(true);
  } finally {
    await db.employee.deleteMany({ where: { name } });
    await db.user.deleteMany({ where: { id: { in: [admin.id, worker.id] } } });
  }
});
