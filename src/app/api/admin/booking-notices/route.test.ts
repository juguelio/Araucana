import { beforeEach, describe, expect, it, vi } from "vitest";
import { avisosDeTerceros } from "@/lib/booking/notices";
import { GET, POST } from "./route";

const { findMany, count, createMany, update, requireReservationsUser } = vi.hoisted(() => ({
  findMany: vi.fn(),
  count: vi.fn(),
  createMany: vi.fn(),
  update: vi.fn(),
  requireReservationsUser: vi.fn()
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    bookingNotice: { findMany, count, update, findFirst: vi.fn() },
    feedbackTicket: { count: vi.fn().mockResolvedValue(0) },
    bookingNoticeRead: { createMany },
    $transaction: (operaciones: Promise<unknown>[]) => Promise.all(operaciones)
  }
}));
vi.mock("@/lib/auth/service", () => ({ requireReservationsUser }));
vi.mock("@/lib/api/responses", () => ({
  handleApiError: (error: { status?: number }) => Response.json({ error: "denegado" }, { status: error.status ?? 500 }),
  jsonError: (code: string, message: string, status: number) => Response.json({ error: code, message }, { status })
}));

const pedido = (body: unknown) => new Request("http://localhost/api/admin/booking-notices", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
});

beforeEach(() => {
  vi.clearAllMocks();
  findMany.mockResolvedValue([]);
  count.mockResolvedValue(0);
  createMany.mockResolvedValue({ count: 0 });
  update.mockResolvedValue({ id: "n-1" });
  requireReservationsUser.mockResolvedValue({ id: "u1", role: "SECRETARY" });
});

const secretary = { OR: [{ feedbackTicketId: null }, { recipientId: "u1", feedbackTicket: { is: { authorId: "u1" } } }] };
const available = { createdAt: { lte: expect.any(Date) } };

describe("GET avisos del panel", () => {
  it("deja de lado las reservas cargadas por la oficina en pendientes, vistos y el contador", async () => {
    const response = await GET(new Request("http://localhost/api/admin/booking-notices"));

    expect(response.status).toBe(200);
    const filtro = avisosDeTerceros();
    const pendientes = { AND: [secretary, filtro, available], reads: { none: { userId: "u1" } } };
    expect(findMany.mock.calls[0][0].where).toEqual(pendientes);
    expect(findMany.mock.calls[1][0].where).toEqual({ AND: [secretary, filtro, available], reads: { some: { userId: "u1" } } });
    expect(count).toHaveBeenCalledWith({ where: pendientes });
  });

  it("el superadministrador ve también los tickets de mejora", async () => {
    requireReservationsUser.mockResolvedValue({ id: "s1", role: "SUPERADMIN" });
    await GET(new Request("http://localhost/api/admin/booking-notices"));

    expect(findMany.mock.calls[0][0].where).toEqual({ AND: [
      { OR: [{ feedbackTicketId: null }, { recipientId: "s1", feedbackTicket: { is: {} } }, { recipientId: null }] },
      avisosDeTerceros(), available
    ], reads: { none: { userId: "s1" } } });
  });

  it("propaga los fallos de lectura al manejador de errores", async () => {
    findMany.mockRejectedValueOnce(new Error("db"));
    expect((await GET(new Request("http://localhost/api/admin/booking-notices"))).status).toBe(500);
  });
});

describe("POST avisos del panel", () => {
  it("marca como visto un aviso suelto", async () => {
    const response = await POST(pedido({ noticeId: "n-1" }));

    expect(response.status).toBe(204);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "n-1", AND: [secretary, avisosDeTerceros(), available] }
    }));
    expect(createMany).not.toHaveBeenCalled();
  });

  it("marca todo como leído sólo sobre los pendientes visibles para ese usuario", async () => {
    findMany.mockResolvedValue([{ id: "n-web" }, { id: "n-consulta" }]);
    const response = await POST(pedido({ all: true }));

    expect(response.status).toBe(204);
    expect(findMany).toHaveBeenCalledWith({
      where: { AND: [secretary, avisosDeTerceros(), available], reads: { none: { userId: "u1" } } },
      select: { id: true }
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [{ noticeId: "n-web", userId: "u1" }, { noticeId: "n-consulta", userId: "u1" }],
      skipDuplicates: true
    });
  });

  it("sin pendientes no escribe nada y contesta igual", async () => {
    const response = await POST(pedido({ all: true }));

    expect(response.status).toBe(204);
    expect(createMany).not.toHaveBeenCalled();
  });

  it("rechaza un aviso inválido", async () => {
    const response = await POST(pedido({}));

    expect(response.status).toBe(422);
    expect(createMany).not.toHaveBeenCalled();
  });
});
