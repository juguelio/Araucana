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
    const adminCookies = await page.context().cookies();

    await page.goto("/admin/usuarios");
    await page.getByRole("link", { name: "Empleados", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Empleados", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Personal", exact: true }).click();
    await expect(page.getByLabel("Nombre y apellido")).toHaveCount(0);
    await page.getByRole("link", { name: "Nuevo empleado" }).click();
    const newProfile = page.getByRole("dialog", { name: "Registrar empleado" });
    await newProfile.getByLabel("Nombre y apellido").fill(name);
    await newProfile.getByRole("button", { name: "Guardar empleado" }).click();
    await expect(page.getByText("Empleado registrado.")).toBeVisible();
    await expect(newProfile).toHaveCount(0);
    const employeeRow = page.getByRole("row").filter({ hasText: name });
    await expect(employeeRow).toContainText("Cuenta pendiente");
    const employee = await db.employee.findFirstOrThrow({ where: { name, userId: null } });

    const monthUrl = `${calendar}?mes=2040-09&empleado=${employee.id}`;
    await page.goto(monthUrl);
    const month = page.getByRole("region", { name: "Calendario de Septiembre 2040" });
    const dateCell = month.locator('[data-date="2040-09-10"]');
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Estado de la jornada")).toHaveCount(0);
    const addDay = page.getByRole("button", { name: "Agregar jornada", exact: true });
    await expect(addDay).toHaveCount(1);
    await addDay.click();
    const create = page.getByRole("dialog", { name: "Agregar jornada", exact: true });
    await expect(create).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(create).toHaveCount(0);
    await expect(page).toHaveURL(monthUrl);
    await dateCell.getByRole("link", { name: /Ver el día completo/ }).click();
    const day = page.getByRole("region", { name: "Jornadas del día" });
    await expect(day).toContainText("No hay jornadas registradas para esta fecha.");
    await expect(page.getByLabel("Estado de la jornada")).toHaveCount(0);
    await expect(page.getByRole("dialog").getByText("Agregar jornada", { exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Volver al calendario" }).click();
    await addDay.click();
    await create.getByLabel("Desde", { exact: true }).fill("10/09/2040");
    await expect(create.locator('input[name="from"]')).toHaveValue("2040-09-10");
    await create.locator('[data-temporal-kind="date"] button').first().click();
    await expect(page.getByRole("dialog", { name: "Desde", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(create).toBeVisible();
    await create.getByLabel("Estado de la jornada").selectOption("OFF");
    await create.getByLabel("Observación (opcional)").fill("Franco coordinado");
    await create.getByRole("button", { name: "Guardar jornada" }).click();
    await expect(page.getByText("Jornada guardada.")).toBeVisible();
    await expect(day.getByRole("listitem")).toContainText("Franco coordinado");
    await page.getByRole("link", { name: "Volver al calendario" }).click();
    await expect(page).toHaveURL(monthUrl);

    await page.getByRole("link", { name: "Personal", exact: true }).click();
    await employeeRow.getByRole("link", { name: `Editar ficha de ${name}` }).click();
    const profile = page.getByRole("dialog", { name: "Editar ficha" });
    await profile.getByLabel("Cuenta de la app (opcional)").selectOption(worker.id);
    await profile.getByRole("button", { name: "Guardar empleado" }).click();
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

    await page.goto(monthUrl);
    await expect(page.locator('select[name="empleado"] option:checked')).toHaveText(`${name} · Secretaria`);
    await dateCell.getByRole("link", { name: `${name} · Franco`, exact: false }).click();
    const detail = page.getByRole("dialog", { name, exact: true });
    await expect(detail.getByText("Franco coordinado")).toBeVisible();
    await expect(page.getByLabel("Estado de la jornada")).toHaveCount(0);
    await detail.getByRole("link", { name: "Editar jornada" }).click();
    const edit = page.getByRole("dialog", { name: "Editar jornada" });
    await expect(edit.getByLabel("Observación (opcional)")).toHaveValue("Franco coordinado");
    await edit.getByLabel("Estado de la jornada").selectOption("UNSET");
    await edit.getByRole("button", { name: "Guardar jornada" }).click();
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
    await page.context().addCookies(adminCookies);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${calendar}?mes=2026-01&dia=2026-01-04&empleado=${employee.id}`);
    await expect(day.getByRole("listitem")).toContainText("Atención y reservas");
    await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).click();
    await expect(day).toHaveCount(0);
    const mobileMonth = page.getByRole("region", { name: "Calendario de Enero 2026" });
    expect(await mobileMonth.evaluate(calendar => calendar.scrollWidth <= calendar.clientWidth)).toBe(true);
    const mobileAgenda = page.getByRole("region", { name: "Agenda del mes" });
    await mobileAgenda.getByRole("link", { name: `${name} · Trabajo`, exact: false }).click();
    await expect(detail.getByText("Atención y reservas")).toBeVisible();
    await detail.getByRole("link", { name: "Editar jornada" }).click();
    const form = edit.locator("form");
    await expect(form).toBeVisible();
    expect(await form.evaluate(form => form.querySelector('input[role="combobox"]')!.clientWidth >= form.clientWidth - 2)).toBe(true);
  } finally {
    await db.employee.deleteMany({ where: { name } });
    await db.user.deleteMany({ where: { id: { in: [admin.id, worker.id] } } });
  }
});

test("agrega jornadas solo en los días elegidos y conserva las que ya existen", async ({ page }) => {
  const token = randomUUID();
  const email = `jornadas-${token}@example.test`;
  const name = `Lucía Taller ${token}`;
  const admin = await db.user.create({
    data: { email, passwordHash: await bcrypt.hash(token, 4), role: "ADMIN", isActive: true }
  });
  const employee = await db.employee.create({ data: { name } });
  try {
    await db.employeeDay.create({ data: {
      employeeId: employee.id, date: new Date("2040-09-28"), status: "VACATION", note: "Vacaciones confirmadas"
    } });
    const login = await page.request.post("/api/v1/auth/login", { data: { email, password: token } });
    expect(login.status()).toBe(200);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${calendar}?mes=2040-09`);
    await page.getByRole("button", { name: "Agregar jornada", exact: true }).click();
    const form = page.getByRole("dialog", { name: "Agregar jornada", exact: true });
    const employeeSearch = form.getByRole("combobox", { name: "Empleado de la jornada" });
    await employeeSearch.fill("taller lucia " + token);
    await expect(form.getByRole("option", { name: new RegExp(name) })).toBeVisible();
    await employeeSearch.press("ArrowDown");
    await employeeSearch.press("Enter");
    await expect(form.locator('input[name="employeeId"]')).toHaveValue(employee.id);
    const week = form.getByRole("group", { name: "Calendario semanal" });
    await expect(week.getByRole("checkbox")).toHaveCount(7);
    await week.getByRole("checkbox", { name: "Lunes" }).check();
    await week.getByRole("checkbox", { name: "Viernes" }).check();
    const until = form.getByLabel("Hasta", { exact: true });
    await expect(until).toHaveAttribute("required", "");
    await form.getByLabel("Desde", { exact: true }).fill("28/09/2040");
    await until.fill("05/10/2040");
    await form.getByText("Ver 3 fechas previstas", { exact: true }).click();
    const preview = form.getByRole("region", { name: "Fechas previstas por mes" });
    await expect(preview.getByRole("table")).toHaveCount(2);
    await expect(preview.locator("[data-scheduled] time")).toHaveText(["28", "1", "5"]);
    await form.getByRole("button", { name: "Guardar jornada" }).click();
    await expect(page.getByText("2 jornadas guardadas. Se conservó 1 registro existente.")).toBeVisible();

    const days = await db.employeeDay.findMany({
      where: { employeeId: employee.id }, orderBy: { date: "asc" }, select: { date: true, status: true, note: true }
    });
    expect(days).toEqual([
      { date: new Date("2040-09-28"), status: "VACATION", note: "Vacaciones confirmadas" },
      { date: new Date("2040-10-01"), status: "WORK", note: null },
      { date: new Date("2040-10-05"), status: "WORK", note: null }
    ]);
    await page.getByRole("link", { name: "Volver al calendario" }).click();
    await page.getByRole("link", { name: "Mes siguiente" }).click();
    await expect(page.getByRole("region", { name: "Agenda del mes" }).getByRole("link", { name: new RegExp(`${name} · Trabajo`) })).toHaveCount(2);
  } finally {
    await db.employee.delete({ where: { id: employee.id } });
    await db.user.delete({ where: { id: admin.id } });
  }
});
