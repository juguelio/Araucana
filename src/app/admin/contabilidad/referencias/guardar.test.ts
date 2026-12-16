import { expect, it, vi } from "vitest";
const guard = vi.hoisted(() =>
  vi.fn(async () => {
    throw Error("Acceso denegado");
  }),
);
vi.mock("@/lib/auth/admin", () => ({ getCurrentAdminOrRedirect: guard }));
vi.mock("@/lib/accounting/referencias/working-store", () => ({
  readWorking: vi.fn(),
}));
import { guardarCopia } from "./guardar";
import { GET } from "./nomina/route";
import { initialAdminFormState } from "../../form-state";
it("protege edición y PDF antes de leer la fuente o escribir", async () => {
  await expect(
    guardarCopia(initialAdminFormState, new FormData()),
  ).rejects.toThrow("Acceso denegado");
  await expect(
    GET(new Request("https://example.test/?month=2042-04")),
  ).rejects.toThrow("Acceso denegado");
  expect(guard).toHaveBeenCalledTimes(2);
});
