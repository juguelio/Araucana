import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
vi.mock("@/lib/auth/admin", () => ({ getCurrentReservationsUserOrRedirect: vi.fn() }));
import { afterEach, expect, it, vi } from "vitest";
import { escucharOrden, firmaDeAvisos } from "@/lib/airport/order-events";
import { POST } from "./route";

vi.mock("@/lib/airport/order-events", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/airport/order-events")>(),
  escucharOrden: vi.fn()
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

function pedido(ids: string[], vence = Date.now() + 60_000) {
  vi.stubEnv("AUTH_JWT_SECRET", "clave-de-pruebas-para-avisos-de-orden");
  const firma = firmaDeAvisos(["a"], vence);
  return new Request("http://localhost/api/orden/cambios", {
    method: "POST", body: JSON.stringify({ ids, vence, firma })
  });
}

it("rechaza suscripciones vencidas o con reservas ajenas", async () => {
  expect((await POST(pedido(["a", "b"]))).status).toBe(403);
  expect((await POST(pedido(["a"], Date.now() - 1))).status).toBe(403);
  expect(escucharOrden).not.toHaveBeenCalled();
});

it("sólo avisa por las reservas de la pantalla y desconecta al cerrar", async () => {
  const salir = vi.fn();
  vi.mocked(escucharOrden).mockResolvedValue(salir);
  const respuesta = await POST(pedido(["a"]));
  const lector = respuesta.body!.getReader();
  const recibir = vi.mocked(escucharOrden).mock.calls[0][0];
  expect(new TextDecoder().decode((await lector.read()).value)).toBe("listo\n");
  recibir("b");
  recibir("a");
  expect(new TextDecoder().decode((await lector.read()).value)).toBe("cambio\n");
  const siguiente = lector.read();
  await lector.cancel();
  expect((await siguiente).done).toBe(true);
  expect(salir).toHaveBeenCalledOnce();
});

function listado() {
  return new Request("http://localhost/api/orden/cambios", {
    method: "POST", body: JSON.stringify({ listado: true })
  });
}

it("exige acceso al panel para escuchar todas las reservas", async () => {
  vi.mocked(getCurrentReservationsUserOrRedirect).mockRejectedValueOnce(new Error("Sin acceso"));
  await expect(POST(listado())).rejects.toThrow("Sin acceso");
  expect(escucharOrden).not.toHaveBeenCalled();
});

it("avisa al listado de altas y cambios aunque la reserva no estuviera visible", async () => {
  const salir = vi.fn();
  vi.mocked(escucharOrden).mockResolvedValue(salir);
  const respuesta = await POST(listado());
  expect(getCurrentReservationsUserOrRedirect).toHaveBeenCalledOnce();
  const lector = respuesta.body!.getReader();
  const recibir = vi.mocked(escucharOrden).mock.calls[0][0];
  await lector.read();
  for (const id of ["nueva", "otra"]) {
    recibir(id);
    expect(new TextDecoder().decode((await lector.read()).value)).toBe("cambio\n");
  }
  await lector.cancel();
  expect(salir).toHaveBeenCalledOnce();
});
