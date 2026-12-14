import { describe, expect, it, vi } from "vitest";
import { responsableCaja } from "./responsable";

const cierre = (datos: { senderName: string; recipientName: string; receivedAt?: Date; cancelledAt?: Date }) => ({
  senderName: datos.senderName, recipientName: datos.recipientName,
  receivedAt: datos.receivedAt ?? null, cancelledAt: datos.cancelledAt ?? null
});

function cliente(cerrada: ReturnType<typeof cierre> | null, apertura: { actorName: string | null; actorEmail: string | null } | null = null) {
  const findFirst = vi.fn().mockResolvedValueOnce(cerrada).mockResolvedValueOnce(apertura);
  return { db: { cashHandover: { findFirst }, auditLog: { findFirst } } as never, findFirst };
}

describe("responsableCaja", () => {
  it("sin entrega ni apertura no atribuye la caja a nadie", async () => {
    await expect(responsableCaja(cliente(null).db)).resolves.toEqual({ nombre: null, pendiente: false });
  });

  it("cuenta la entrega pendiente a quien la recibe", async () => {
    const { db, findFirst } = cliente(cierre({ senderName: "Vale", recipientName: "Iván" }));
    await expect(responsableCaja(db)).resolves.toEqual({ nombre: "Iván", pendiente: true });
    // La primera consulta es el último cierre completo en pesos.
    expect(findFirst.mock.calls[0][0]).toMatchObject({ where: { closingId: { not: null }, currency: "ARS" } });
  });

  it("una vez recibida, la caja sigue en manos de quien la recibió", async () => {
    const { db } = cliente(cierre({ senderName: "Vale", recipientName: "Iván", receivedAt: new Date() }));
    await expect(responsableCaja(db)).resolves.toEqual({ nombre: "Iván", pendiente: false });
  });

  it("si se cancela, vuelve a quien la entregó", async () => {
    const { db } = cliente(cierre({ senderName: "Vale", recipientName: "Iván", cancelledAt: new Date() }));
    await expect(responsableCaja(db)).resolves.toEqual({ nombre: "Vale", pendiente: false });
  });

  it("mirando un día anterior al cierre muestra el estado de ese momento", async () => {
    const recibida = new Date("2026-12-13T22:00:00Z");
    const { db } = cliente(cierre({ senderName: "Vale", recipientName: "Iván", receivedAt: recibida }));
    await expect(responsableCaja(db, new Date("2026-12-13T20:00:00Z"))).resolves.toEqual({ nombre: "Iván", pendiente: true });
  });

  it("antes de la primera entrega, la caja es de quien la tomó", async () => {
    const { db, findFirst } = cliente(null, { actorName: "Vale", actorEmail: "vale@example.test" });
    await expect(responsableCaja(db)).resolves.toEqual({ nombre: "Vale", pendiente: false });
    // Con varias tomas gana la última, no la que el motor devuelva primero.
    expect(findFirst.mock.calls[1][0]).toMatchObject({ orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  });

  it("si nadie dejó nombre, cae al correo de quien tomó la caja", async () => {
    const { db } = cliente(null, { actorName: null, actorEmail: "vale@example.test" });
    await expect(responsableCaja(db)).resolves.toEqual({ nombre: "vale@example.test", pendiente: false });
  });
});
