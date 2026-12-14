import { describe, expect, it, vi } from "vitest";
import { leerCuotas, pagoOnlineConfig } from "./online-config";
import { crearLinkDePago, cuerpoDelCheckout, idDePagoDelAviso, leerPago, PAYWAY_ENDPOINTS, veredictoDelPago, type PedidoDeCheckout } from "./payway";

const pedido: PedidoDeCheckout = {
  referencia: "AR7K2-M1A2B3", totalCents: 4_500_050, moneda: "ars", descripcion: "Reserva AR7K2 · Traslado al Aeropuerto Chapelco",
  urlExito: "https://ejemplo.test/reservas/ARC-1?pago=volvio", urlCancelacion: "https://ejemplo.test/reservas/ARC-1?pago=cancelado",
  urlAviso: "https://ejemplo.test/api/v1/payments/online/aviso?ref=AR7K2-M1A2B3", siteId: "00000000", publicKey: "pub-prueba",
  cuotas: [1, 3], templateId: null, minutosDelLink: 30
};

describe("pagoOnlineConfig", () => {
  it("está apagado sin proveedor o con datos incompletos", () => {
    expect(pagoOnlineConfig({})).toBeNull();
    expect(pagoOnlineConfig({ ONLINE_PAYMENT_PROVIDER: "PAYWAY", PAYWAY_ENV: "sandbox", PAYWAY_PUBLIC_KEY: "a", PAYWAY_PRIVATE_KEY: "b" })).toBeNull();
    expect(pagoOnlineConfig({ ONLINE_PAYMENT_PROVIDER: "PAYWAY", PAYWAY_ENV: "otro", PAYWAY_PUBLIC_KEY: "a", PAYWAY_PRIVATE_KEY: "b", PAYWAY_SITE_ID: "1" })).toBeNull();
  });

  it("arma Payway completo, con cuotas y minutos saneados", () => {
    const config = pagoOnlineConfig({
      ONLINE_PAYMENT_PROVIDER: "payway", PAYWAY_ENV: "sandbox", PAYWAY_PUBLIC_KEY: "a", PAYWAY_PRIVATE_KEY: "b", PAYWAY_SITE_ID: "1",
      PAYWAY_INSTALLMENTS: "6, 1, x, 3, 1", ONLINE_PAYMENT_LINK_MINUTES: "2", PUBLIC_SITE_URL: "https://araucana.test/"
    });
    expect(config).toMatchObject({ proveedor: "PAYWAY", ambiente: "sandbox", cuotas: [1, 3, 6], minutosDelLink: 30, origenPublico: "https://araucana.test", templateId: null });
  });

  it("el Payway de prueba nunca se prende en el deploy de producción", () => {
    expect(pagoOnlineConfig({ ONLINE_PAYMENT_PROVIDER: "PRUEBA" })).toMatchObject({ proveedor: "PRUEBA" });
    expect(pagoOnlineConfig({ ONLINE_PAYMENT_PROVIDER: "PRUEBA", VERCEL_ENV: "production" })).toBeNull();
  });

  it("leerCuotas cae a un pago sin dato", () => {
    expect(leerCuotas(undefined)).toEqual([1]);
    expect(leerCuotas("0,99")).toEqual([1]);
  });
});

describe("cuerpoDelCheckout", () => {
  it("manda el total en pesos, nuestra referencia como id y el link con vencimiento en segundos", () => {
    const cuerpo = cuerpoDelCheckout(pedido);
    expect(cuerpo).toMatchObject({ id: "AR7K2-M1A2B3", total_price: 45000.5, currency: "ARS", site: "00000000", life_time: "1800", installments: [1, 3], public_apikey: "pub-prueba" });
    expect(cuerpo.products).toEqual([{ id: 1, value: 45000.5, description: pedido.descripcion, quantity: 1 }]);
    expect(cuerpo).not.toHaveProperty("template_id");
    expect(cuerpoDelCheckout({ ...pedido, templateId: 7 })).toHaveProperty("template_id", 7);
  });

  it("crearLinkDePago usa la clave privada en el header y exige un link https", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ id: 99, payment_link: "https://pago.test/abc" }), { status: 200 }));
    await expect(crearLinkDePago("sandbox", "priv", pedido, fetcher as unknown as typeof fetch)).resolves.toEqual({ url: "https://pago.test/abc", id: "99" });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${PAYWAY_ENDPOINTS.sandbox.checkout}/link`);
    expect((init.headers as Record<string, string>).apikey).toBe("priv");
    const malo = vi.fn(async () => new Response(JSON.stringify({ payment_link: "javascript:alert(1)" }), { status: 200 }));
    await expect(crearLinkDePago("sandbox", "priv", pedido, malo as unknown as typeof fetch)).rejects.toThrow(/link de pago/);
  });
});

describe("leerPago e idDePagoDelAviso", () => {
  it("lee el pago consultado", () => {
    expect(leerPago({ id: 123, site_transaction_id: "AR7K2-M1A2B3", status: "APPROVED", amount: 4500050, currency: "ars" }))
      .toEqual({ id: "123", referencia: "AR7K2-M1A2B3", estado: "approved", importeCents: 4500050, moneda: "ARS" });
    expect(leerPago({ status: "approved" })).toBeNull();
    expect(leerPago("nada")).toBeNull();
  });

  it("del aviso sólo saca un id con forma de id", () => {
    expect(idDePagoDelAviso({ payment_id: 555 }, new URLSearchParams())).toBe("555");
    expect(idDePagoDelAviso({ data: { id: "op-9" } }, new URLSearchParams())).toBe("op-9");
    expect(idDePagoDelAviso(null, new URLSearchParams("payment_id=77"))).toBe("77");
    expect(idDePagoDelAviso({ id: "1; DROP TABLE" }, new URLSearchParams())).toBeNull();
  });
});

describe("veredictoDelPago", () => {
  const esperado = { referencia: "AR7K2-M1A2B3", importeCents: 4_500_050, moneda: "ARS" };
  const base = { id: "123", referencia: "AR7K2-M1A2B3", estado: "approved", importeCents: 4_500_050, moneda: "ARS" };

  it("aprueba sólo si todo coincide", () => {
    expect(veredictoDelPago(base, esperado)).toEqual({ tipo: "APROBADO", pagoId: "123" });
  });

  it("deja para revisar un pago aprobado que no coincide", () => {
    expect(veredictoDelPago({ ...base, referencia: null }, esperado).tipo).toBe("REVISAR");
    expect(veredictoDelPago({ ...base, referencia: "OTRA" }, esperado).tipo).toBe("REVISAR");
    expect(veredictoDelPago({ ...base, importeCents: 4_500_000 }, esperado).tipo).toBe("REVISAR");
    expect(veredictoDelPago({ ...base, moneda: "USD" }, esperado).tipo).toBe("REVISAR");
    expect(veredictoDelPago({ ...base, moneda: null }, esperado).tipo).toBe("REVISAR");
  });

  it("rechazado y pendiente no confirman", () => {
    expect(veredictoDelPago({ ...base, estado: "rejected" }, esperado).tipo).toBe("RECHAZADO");
    expect(veredictoDelPago({ ...base, estado: "pre_approved" }, esperado).tipo).toBe("PENDIENTE");
  });
});
