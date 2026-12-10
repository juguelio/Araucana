import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const url = process.env.E2E_DATABASE_URL;
if (!url || process.env.E2E_ISOLATED_DATABASE !== "1") throw new Error("Se requiere una base de pruebas aislada.");
const db = new PrismaClient({ datasourceUrl: url });
const calendar = "/admin/usuarios/calendario";
test.afterAll(() => db.$disconnect());

test("CRM conserva las jornadas y el empleado vinculado registra sus días desde la app", async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  const token = randomUUID();
  const admin = await db.user.create({
    data: { email: `empleados-${token}@example.test`, passwordHash: await bcrypt.hash(token, 4), role: "ADMIN", isActive: true }
  });
  const name = `Mecánico Prueba ${token}`;
  const worker = await db.user.create({
    data: { name, email: `taller-${token}@example.test`, role: "DRIVER", isActive: true, passwordHash: await bcrypt.hash(token, 4) }
  });
  const date = new Date("2040-09-10");
  const editableDate = new Date("2026-01-04");
  const protectedDate = new Date("2026-01-05");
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

    await expect(page.getByRole("link", { name: "Importar planilla" })).toHaveCount(0);
    await db.employeeDay.create({ data: { employeeId: employee.id, date: protectedDate, status: "VACATION" } });
    expect((await page.request.post("/api/v1/auth/login", { data: { email: worker.email, password: token } })).ok()).toBe(true);
    await page.goto("/perfil");
    await expect(page.getByRole("link", { name: "Mis jornadas" })).toBeVisible();
    await page.goto("/perfil/jornadas?fecha=2026-01-04");
    await page.getByLabel("Actividad realizada").fill("Atención en oficina");
    await page.getByRole("button", { name: "Guardar jornada" }).click();
    await expect(page.getByText("Tu jornada quedó guardada.")).toBeVisible();
    await page.getByLabel("Actividad realizada").fill("Atención y reservas");
    await page.getByRole("button", { name: "Guardar jornada" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Atención y reservas" })).toBeVisible();
    await page.goto("/perfil/jornadas?fecha=2026-01-05");
    await page.getByLabel("Actividad realizada").fill("Intento sobre un día aprobado");
    await page.getByRole("button", { name: "Guardar jornada" }).click();
    await expect(page.getByText("Esa fecha ya tiene una jornada registrada por administración.")).toBeVisible();

    expect(await db.employeeDay.findMany({
      where: { employeeId: employee.id }, orderBy: { date: "asc" },
      select: { date: true, status: true, activity: true, reportedByEmployee: true }
    })).toEqual([
      { date: editableDate, status: "WORK", activity: "Atención y reservas", reportedByEmployee: true },
      { date: protectedDate, status: "VACATION", activity: null, reportedByEmployee: false },
      { date, status: "UNSET", activity: null, reportedByEmployee: false }
    ]);
    expect((await page.request.post("/api/v1/auth/login", { data: { email: admin.email, password: token } })).ok()).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${calendar}?mes=2026-01&dia=2026-01-04&empleado=${employee.id}`);
    await expect(day.getByRole("listitem")).toContainText("Atención y reservas");
    expect(await page.locator(".employee-month").evaluate((calendar) => calendar.scrollWidth <= calendar.clientWidth)).toBe(true);
  } finally {
    await db.employee.deleteMany({ where: { name } });
    await db.user.deleteMany({ where: { id: { in: [admin.id, worker.id] } } });
  }
});
