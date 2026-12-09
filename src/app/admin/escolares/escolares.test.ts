import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import SchoolsPage from "./page";
import SchoolDetail from "./[id]/page";
import { SchoolEditPage } from "./edit-page";
import WeekPage from "./semana/page";
import MonthPage from "./mes/page";
import { paginateDays } from "./agenda-data";
import { schoolFilters, schoolHref } from "./view";

const fixture = vi.hoisted(() => ({
  id: "esc-7", serviceDate: new Date("2026-11-24T00:00:00Z"), kind: "escuela", routeName: "Primaria Quila Quina", shift: "Mañana",
  extraUnits: [], driverId: "ch-5", driver: { name: "Ana", email: "ana@example.test" }, vehicleId: "n-1", vehicle: { name: "153" },
  companion: "Luz", notes: "Entrada norte", review: "Confirmar horario", revision: 2, source: { sheet: "241126", row: 8 }
}));
vi.mock("@/lib/auth/admin", () => ({ getCurrentAdminOrRedirect: async () => ({ role: "ADMIN" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), redirect: (href: string) => { throw Error(href); }, usePathname: () => "/admin/escolares", useSearchParams: () => new URLSearchParams(), notFound: () => { throw Error("404"); } }));
vi.mock("./actions", () => ({ saveSchoolRun: vi.fn(), assignSchoolRunResources: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {
  schoolRun: { findMany: async () => [fixture], findUnique: async () => fixture, groupBy: async () => [{ serviceDate: fixture.serviceDate, _count: { _all: 1 } }] },
  user: { findMany: async () => [{ id: "ch-5", ...fixture.driver }] },
  vehicle: { findMany: async () => [{ id: "n-1", name: "153", licensePlate: "ABC123", internalNumber: "153" }] }
} }));

it("abre la ficha desde el listado y la edición desde la ficha", async () => {
  const list = renderToStaticMarkup(await SchoolsPage({ searchParams: Promise.resolve({ fecha: "2026-11-24" }) }));
  expect(list).toContain('href="/admin/escolares/esc-7"');
  expect(list).toContain('href="/admin/escolares/esc-7/editar"');
  expect(list).toContain("Primaria Quila Quina");
  expect(list).not.toContain('name="driverId"');
  expect(list).toContain("Mañana");
  expect(list).toContain("Confirmar horario");
  expect(list).toContain("Entrada norte");
  expect(list).toContain('id="servicio-esc-7"');
  expect(list).toContain('<p class="eyebrow">Servicios</p>');
  expect(list).toContain('aria-label="Ver todas las fechas"');
  expect(list).toContain('aria-label="Importar"');
  expect(list).toContain('>Listado</a>');
  expect(list).toContain('>Mes</a>');
  expect(list).not.toMatch(/>(Semana|Día)<\/a>/);
  expect(list).not.toContain("Calendario de la semana");
  const detail = renderToStaticMarkup(await SchoolDetail({ params: Promise.resolve({ id: fixture.id }), searchParams: Promise.resolve({}) }));
  expect(detail).toContain('href="/admin/escolares/esc-7/editar"');
  expect(detail).toContain("Entrada norte");
  expect(detail).not.toContain("<textarea");
});

it("la entrada muestra el listado agrupado por día, sin limitarse a la semana", async () => {
  const list = renderToStaticMarkup(await SchoolsPage({ searchParams: Promise.resolve({}) }));
  expect(list).toContain('aria-label="Listado de Concesiones"');
  expect(list).toMatch(/aria-current="page"[^>]*>Por día</);
  expect(list).toContain('data-date="2026-11-24"');
  expect(list).toContain('href="/admin/escolares?fecha=2026-11-24#listado-del-dia"');
  expect(list).not.toContain("/admin/escolares/semana");
});

it("la antigua semana conserva el tipo, los filtros y la agrupación al abrir el listado completo", async () => {
  const params = { semana: "2026-11-23", vista: "chofer", tipo: "escuela", q: "Quila" };
  await expect(WeekPage({ searchParams: Promise.resolve(params) })).rejects.toThrow(
    "/admin/escolares?tipo=escuela&agrupar=chofer&q=Quila&referencia=2026-11-23"
  );
});

it("el historial conserva filtros y agrupación al paginar, sin limitar el calendario mensual", () => {
  const filters = schoolFilters({ vista: "pasados", tipo: "escuela", q: "Quila", filtro: "revisar", agrupar: "chofer" });
  expect(schoolHref(filters, { pagina: 2 })).toBe("/admin/escolares?vista=pasados&tipo=escuela&agrupar=chofer&q=Quila&filtro=revisar&pagina=2");
  expect(schoolHref(filters, {}, "2026-11")).toBe("/admin/escolares/mes?tipo=escuela&agrupar=chofer&q=Quila&filtro=revisar&mes=2026-11");
  expect(schoolFilters({ vista: "chofer" })).toMatchObject({ vista: "todos", agrupar: "chofer" });
});

it("el mes permite filtrar y ver recorridos por día o por chofer", async () => {
  const params = { mes: "2026-11", tipo: "escuela" };
  const month = renderToStaticMarkup(await MonthPage({ searchParams: Promise.resolve(params) }));
  expect(month).toContain("Calendario de Noviembre 2026");
  expect(month).toContain("Mañana · Primaria Quila Quina");
  expect(month).toContain('href="/admin/escolares?fecha=2026-11-24&amp;tipo=escuela#listado-del-dia"');
  expect(month).toContain('data-status="revisar"');
  expect(month.match(/data-date="/g)).toHaveLength(30);
  const driver = renderToStaticMarkup(await MonthPage({ searchParams: Promise.resolve({ ...params, agrupar: "chofer" }) }));
  expect(driver).toContain("Mes por chofer · Noviembre 2026");
  expect(driver).toContain("Ana");
  expect(driver).toContain("Primaria Quila Quina");
});

it("pagina por jornadas enteras sin recortar un día muy cargado", () => {
  const counts = [{ date: "a", count: 30 }, { date: "b", count: 20 }, { date: "c", count: 60 }, { date: "d", count: 1 }];
  expect(paginateDays(counts, 1)).toMatchObject({ dates: ["a", "b"], size: 50, total: 111, totalPages: 3 });
  expect(paginateDays(counts, 2)).toMatchObject({ dates: ["c"], offset: 50, size: 60 });
  expect(paginateDays(counts, 3)).toMatchObject({ dates: ["d"], offset: 110, size: 1 });
});

it("precarga la asignación importada y todos los campos operativos", async () => {
  const edit = renderToStaticMarkup(await SchoolEditPage({ id: fixture.id }));
  for (const field of ["date", "kind", "shift", "routeName", "driverId", "vehicleId", "companion", "review", "notes"]) {
    expect(edit).toContain(`name="${field}"`);
  }
  for (const value of ["Mañana", "Primaria Quila Quina", "Luz", "Entrada norte", "Confirmar horario", "Ana", "153"]) {
    expect(edit).toContain(value);
  }
  expect(edit).toContain('name="driverId" value="ch-5"');
  expect(edit).toContain('name="vehicleId" value="n-1"');
});
