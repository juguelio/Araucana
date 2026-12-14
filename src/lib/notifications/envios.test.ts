import { beforeEach, describe, expect, it, vi } from "vitest";

type Fila = { id: string; key: string; status: string; attempts: number; recipient: string | null; error: string | null; providerId?: string | null };
const filas = new Map<string, Fila>();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    notificationDelivery: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) => filas.get(where.key) ?? null),
      create: vi.fn(async ({ data }: { data: Fila }) => {
        if (filas.has(data.key)) throw new Error("P2002 unique");
        const fila = { ...data, id: `fila-${filas.size + 1}`, attempts: 1 };
        filas.set(data.key, fila);
        return fila;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Fila> & { attempts?: { increment: number } } }) => {
        const fila = [...filas.values()].find((f) => f.id === where.id)!;
        const { attempts, ...resto } = data;
        Object.assign(fila, resto, attempts ? { attempts: fila.attempts + attempts.increment } : {});
        return fila;
      })
    }
  }
}));

vi.mock("@/lib/booking/repository", () => ({
  getReservationByCode: vi.fn(async () => ({
    id: "res-1", code: "ARC-PRUEBA1", shortCode: "AR7K2", currency: "ARS", totalCents: 4_500_000, passengerCount: 2, bookingMode: "SHARED",
    passenger: { firstName: "Lucía", email: "lucia@ejemplo.test", phone: "+54 9 2972 000000" },
    route: { from: "San Martín de los Andes", to: "Bariloche" }, boardingStop: null, dropoffStop: null,
    schedule: { departureAt: new Date("2026-12-10T17:30:00Z") }, airportDetails: null
  }))
}));

const { avisarReservaConfirmada, claveDelAviso, configEmail, configWhatsApp } = await import("./envios");

const env = {
  EMAIL_ENABLED: "true", RESEND_API_KEY: "re_prueba", EMAIL_FROM: "Araucana <reservas@ejemplo.test>",
  WHATSAPP_ENABLED: "true", WHATSAPP_TEMPLATE_APPROVED: "true", WHATSAPP_PHONE_NUMBER_ID: "111", WHATSAPP_TOKEN: "tok", WHATSAPP_TEMPLATE_CONFIRMADA: "reserva_confirmada"
};

describe("configuración de los canales", () => {
  it("todo apagado por defecto", () => {
    expect(configEmail({})).toBeNull();
    expect(configWhatsApp({})).toBeNull();
  });

  it("WhatsApp no se intenta sin la plantilla aprobada", () => {
    expect(configWhatsApp({ ...env, WHATSAPP_TEMPLATE_APPROVED: "false" })).toBeNull();
    expect(configWhatsApp(env)).toMatchObject({ idioma: "es_AR", version: "v22.0" });
  });

  it("la copia a la oficina sólo acepta emails válidos", () => {
    expect(configEmail({ ...env, EMAIL_OPERATOR_BCC: "oficina@ejemplo.test, nada" })?.bcc).toEqual(["oficina@ejemplo.test"]);
  });
});

describe("avisarReservaConfirmada", () => {
  beforeEach(() => filas.clear());

  it("con los canales apagados anota SKIPPED y no llama a nadie", async () => {
    const fetcher = vi.fn();
    const resultados = await avisarReservaConfirmada("ARC-PRUEBA1", "https://ejemplo.test", { env: {}, fetcher: fetcher as unknown as typeof fetch });
    expect(resultados.map((r) => r.estado)).toEqual(["SKIPPED", "SKIPPED"]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("manda una sola vez por canal aunque lo llamen dos veces", async () => {
    const fetcher = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("resend") ? { id: "em_1" } : { messages: [{ id: "wamid.1" }] }), { status: 200 }));
    const primera = await avisarReservaConfirmada("ARC-PRUEBA1", "https://ejemplo.test", { env, fetcher: fetcher as unknown as typeof fetch });
    const segunda = await avisarReservaConfirmada("ARC-PRUEBA1", "https://ejemplo.test", { env, fetcher: fetcher as unknown as typeof fetch, reintentar: true });
    expect(primera.map((r) => r.estado)).toEqual(["SENT", "SENT"]);
    expect(segunda.map((r) => r.estado)).toEqual(["YA_ESTABA", "YA_ESTABA"]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe(claveDelAviso("EMAIL", "RESERVA_CONFIRMADA", "res-1"));
    const cuerpoWa = JSON.parse(String((fetcher.mock.calls[1] as unknown as [string, RequestInit])[1].body));
    expect(cuerpoWa.to).toMatch(/^\d+$/);
    expect(cuerpoWa.template.components[0].parameters).toHaveLength(6);
  });

  it("un fallo queda anotado y «reintentar» lo vuelve a probar", async () => {
    const falla = vi.fn(async () => new Response(JSON.stringify({ message: "dominio sin verificar" }), { status: 403 }));
    const soloEmail = { ...env, WHATSAPP_ENABLED: "false" };
    const primera = await avisarReservaConfirmada("ARC-PRUEBA1", "https://ejemplo.test", { env: soloEmail, fetcher: falla as unknown as typeof fetch });
    expect(primera[0]).toMatchObject({ canal: "EMAIL", estado: "FAILED" });
    expect(filas.get(claveDelAviso("EMAIL", "RESERVA_CONFIRMADA", "res-1"))?.error).toContain("dominio sin verificar");
    const sinReintentar = await avisarReservaConfirmada("ARC-PRUEBA1", "https://ejemplo.test", { env: soloEmail, fetcher: falla as unknown as typeof fetch });
    expect(sinReintentar[0].estado).toBe("YA_ESTABA");
    const anda = vi.fn(async () => new Response(JSON.stringify({ id: "em_2" }), { status: 200 }));
    const reintento = await avisarReservaConfirmada("ARC-PRUEBA1", "https://ejemplo.test", { env: soloEmail, fetcher: anda as unknown as typeof fetch, reintentar: true });
    expect(reintento[0].estado).toBe("SENT");
    expect(filas.get(claveDelAviso("EMAIL", "RESERVA_CONFIRMADA", "res-1"))?.attempts).toBe(2);
  });
});
