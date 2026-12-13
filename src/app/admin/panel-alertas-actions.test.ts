import { beforeEach, describe, expect, it, vi } from "vitest";

const updateMany = vi.fn();
const revalidatePath = vi.fn();

vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
vi.mock("@/lib/auth/admin", () => ({ getCurrentAdminOrRedirect: async () => ({ id: "admin-1", role: "ADMIN" }) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { panelAlert: { updateMany: (...args: unknown[]) => updateMany(...args) } } }));
import { resolverAlertas } from "./panel-alertas-actions";

const a = "6f2e1d3c-1111-4a2b-9c8d-000000000001";
const b = "6f2e1d3c-2222-4a2b-9c8d-000000000002";

beforeEach(() => {
  vi.clearAllMocks();
  updateMany.mockResolvedValue({ count: 2 });
});

describe("resolverAlertas", () => {
  it("resuelve en un solo update las pendientes del filtro y firma quién lo hizo", async () => {
    await expect(resolverAlertas([a, b])).resolves.toBe(2);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: [a, b] }, resolvedAt: null },
      data: { resolvedAt: expect.any(Date), resolvedById: "admin-1" }
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin");
  });

  it("no toca nada si algún id no es un uuid", async () => {
    await expect(resolverAlertas([a, "no-es-uuid"])).resolves.toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("no acepta listas vacías ni gigantes", async () => {
    await expect(resolverAlertas([])).resolves.toBe(0);
    const muchos = Array.from({ length: 201 }, (_, i) => `6f2e1d3c-1111-4a2b-9c8d-${String(i).padStart(12, "0")}`);
    await expect(resolverAlertas(muchos)).resolves.toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
