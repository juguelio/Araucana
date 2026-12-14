import { describe, expect, it, vi } from "vitest";
import { reintentarSiChoca } from "./online-checkout";

// `online-checkout` importa Prisma y la config del cobro; acá sólo se ejercita el reintento, que no los usa.
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

const choque = () => Object.assign(new Error("Transaction failed due to a write conflict"), { code: "P2034" });

describe("reintentarSiChoca", () => {
  it("reintenta cuando la transacción choca y devuelve el resultado", async () => {
    let llamadas = 0;
    const resultado = await reintentarSiChoca(async () => {
      llamadas += 1;
      if (llamadas < 3) throw choque();
      return "confirmado";
    });
    expect(resultado).toBe("confirmado");
    expect(llamadas).toBe(3);
  });

  it("no reintenta un error que no es de serialización", async () => {
    let llamadas = 0;
    await expect(reintentarSiChoca(async () => {
      llamadas += 1;
      throw Object.assign(new Error("connection refused"), { code: "P1001" });
    })).rejects.toThrow("connection refused");
    expect(llamadas).toBe(1);
  });

  it("se rinde después de los intentos pactados", async () => {
    let llamadas = 0;
    await expect(reintentarSiChoca(async () => {
      llamadas += 1;
      throw choque();
    }, 3)).rejects.toMatchObject({ code: "P2034" });
    expect(llamadas).toBe(3);
  });
});
