import { beforeEach, expect, it, vi } from "vitest";
import { saveLodgingPoint } from "./lodging-action";
import { POST } from "@/app/api/v1/airport/address/route";
import { catalogueLodgings, municipalLodgingSuggestion } from "@/lib/airport/lodging-catalogue";
import type { PickupPoint } from "@/lib/airport/pickup-zone";

const mocks = vi.hoisted(() => ({
  audit: vi.fn(), row: vi.fn(), insert: vi.fn(), update: vi.fn(), list: vi.fn(), admin: vi.fn()
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/admin", () => ({ getCurrentAdminOrRedirect: mocks.admin }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    auditLog: { create: mocks.audit },
    appSetting: { findUnique: mocks.row, createMany: mocks.insert, updateMany: mocks.update, findMany: mocks.list },
    $transaction(run: (tx: unknown) => Promise<unknown>) { return run(this); }
  }
}));

const id = "108";
const previous = municipalLodgingSuggestion(catalogueLodgings.find(item => item.id === id)!).point;
const point: PickupPoint = [-40.157311, -71.360048];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.admin.mockResolvedValue({ id: "admin", role: "ADMIN" });
  mocks.insert.mockResolvedValue({ count: 1 });
});

it("guarda la entrada y su auditoría y devuelve el punto al elegir la ficha en reservas", async () => {
  expect(await saveLodgingPoint(id, previous, point)).toEqual({ error: null });
  expect(mocks.admin).toHaveBeenCalledOnce();
  expect(mocks.audit.mock.calls[0][0].data.changes.punto).toEqual({ before: previous?.join(", "), after: point.join(", ") });
  const row = mocks.insert.mock.calls[0][0].data[0];
  mocks.list.mockResolvedValue([row]);
  for (const body of [{ kind: "lodging", id }, { kind: "suggestions", address: "Rincón de los Andes" }]) {
    const response = await POST(new Request("https://example.org", { method: "POST", body: JSON.stringify(body) }));
    const data = await response.json();
    expect(data.match ?? data.matches[0]).toMatchObject({ lodgingId: id, point, approximate: false, precision: "exact" });
  }
  mocks.row.mockResolvedValue(row);
  expect((await saveLodgingPoint(id, previous, [-40, -71])).error).toContain("otra sesión");
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.audit).toHaveBeenCalledOnce();
});

it("rechaza coordenadas inválidas, fichas desconocidas y ediciones concurrentes", async () => {
  expect((await saveLodgingPoint(id, previous, [95, -71])).error).toBeTruthy();
  expect((await saveLodgingPoint("inexistente", null, point)).error).toBeTruthy();
  expect(mocks.insert).not.toHaveBeenCalled();
  mocks.insert.mockResolvedValue({ count: 0 });
  expect((await saveLodgingPoint(id, previous, point)).error).toContain("otra sesión");
  expect(mocks.audit).not.toHaveBeenCalled();
});
