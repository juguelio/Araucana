import { describe, expect, it } from "vitest";
import { codigoDePedido, esPedidoWeb, PREFIJO_PEDIDO_WEB, pedidoEspecialSchema, PedidoEspecialError, pedidosEspecialesHabilitados, viajeDelPedido, wherePedidoWebPendiente, type PedidoEspecial } from "./pedido-web";

const ahora = new Date("2026-12-08T15:00:00Z"); // 12:00 en Argentina
type Tramo = PedidoEspecial["legs"][number];
const ida: Tramo = {
  origin: "Calle de prueba 123, San Martín de los Andes", originPoint: [-40.157, -71.353],
  destination: "Bariloche", destinationPoint: null,
  departure: "2026-12-20T07:30", arrival: "", country: "AR", points: []
};
const base: PedidoEspecial = {
  creationId: "0b9f4c3e-6d2a-4c1b-9e8f-7a6b5c4d3e2f", legs: [ida], endDate: "",
  name: "Pasajera de Prueba", phone: "+54 9 2972 000000", email: "", passengers: 4, notes: "", website: ""
};
const conTramo = (cambio: Partial<Tramo>): PedidoEspecial => ({ ...base, legs: [{ ...ida, ...cambio }] });

describe("pedidosEspecialesHabilitados", () => {
  it("está apagado salvo que el interruptor diga exactamente true", () => {
    expect(pedidosEspecialesHabilitados({})).toBe(false);
    expect(pedidosEspecialesHabilitados({ PUBLIC_SPECIAL_REQUESTS_ENABLED: "1" })).toBe(false);
    expect(pedidosEspecialesHabilitados({ PUBLIC_SPECIAL_REQUESTS_ENABLED: "true" })).toBe(true);
  });
});

describe("pedidoEspecialSchema", () => {
  it("acepta un pedido completo", () => {
    expect(pedidoEspecialSchema.safeParse(base).success).toBe(true);
  });
  it.each([
    [{ phone: "123" }, "teléfono"],
    [{ passengers: 0 }, "pasajeros"],
    [{ email: "no-es-mail" }, "email"],
    [conTramo({ origin: "" }), "desde dónde"],
    [conTramo({ departure: "20/12/2026 07:30" }), "hora de salida"],
    [conTramo({ arrival: "mañana" }), "llegada"],
    [{ legs: [] }, "recorrido"],
    [{ creationId: "x" }, undefined]
  ])("rechaza %o", (cambio, mensaje) => {
    const resultado = pedidoEspecialSchema.safeParse({ ...base, ...cambio });
    expect(resultado.success).toBe(false);
    if (mensaje) expect(resultado.error?.issues[0]?.message.toLowerCase()).toContain(mensaje);
  });
  it("no acepta más de ocho puntos intermedios por tramo ni más de seis tramos", () => {
    const points = Array.from({ length: 9 }, (_, i) => ({ name: `Parada ${i + 1}`, point: null, date: "" }));
    expect(pedidoEspecialSchema.safeParse(conTramo({ points })).success).toBe(false);
    expect(pedidoEspecialSchema.safeParse({ ...base, legs: Array(7).fill(ida) }).success).toBe(false);
  });
  it("sigue aceptando el pedido de un solo tramo del formulario ya publicado", () => {
    const viejo = {
      creationId: base.creationId, origin: ida.origin, originPoint: ida.originPoint, destination: "Bariloche", destinationPoint: null,
      departure: "2026-12-20T07:30", endDate: "", points: [{ name: "Junín de los Andes", point: null, date: "" }],
      name: base.name, phone: base.phone, email: "", passengers: 4, notes: "", website: ""
    };
    const resultado = pedidoEspecialSchema.safeParse(viejo);
    expect(resultado.success).toBe(true);
    expect(resultado.data?.legs).toEqual([{ ...ida, points: [{ name: "Junín de los Andes", point: null, date: "" }] }]);
  });
});

describe("viajeDelPedido", () => {
  it("distingue la referencia del grupo de la persona a contactar", () => {
    const pedido = pedidoEspecialSchema.parse({ ...base, referenceName: "  Grupo Sur  ", name: "Sol" });
    expect(viajeDelPedido(pedido, ahora).data).toMatchObject({
      client: "Grupo Sur", contactName: "Sol", contactPhone: base.phone
    });
    expect(pedidoEspecialSchema.safeParse({ ...base, referenceName: "  " }).success).toBe(false);
  });
  it("arma un viaje especial pendiente, con importe por confirmar y sin naves ni cobros", () => {
    const { codigo, data } = viajeDelPedido({ ...base, email: "pasajera@prueba.test", notes: "Llevamos esquíes" }, ahora);
    expect(codigo).toBe("PED-4D3E2F");
    expect(data).toMatchObject({
      id: base.creationId, client: "Pasajera de Prueba", status: "PENDING", billingMode: "UNKNOWN", totalCents: null, payments: [],
      passengers: 4, contactPhone: "+54 9 2972 000000", contact: "pasajera@prueba.test", startMinutes: 7 * 60 + 30,
      destinationSearch: "Bariloche", endDate: null
    });
    expect(data.serviceDate.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(data.legs[0]).toMatchObject({ origin: ida.origin, originPoint: ida.originPoint, destination: "Bariloche", departure: "2026-12-20T07:30", country: "AR" });
    expect(data.notes.split("\n")[0]).toBe("Pedido web PED-4D3E2F · recibido 2026-12-08 12:00 · importe a cotizar.");
    expect(data.notes).toContain("Observaciones del pasajero: Llevamos esquíes");
    expect(esPedidoWeb(data)).toBe(true);
  });
  it("guarda ida y vuelta como dos tramos, con llegada y país, y el fin lo marca la vuelta", () => {
    const vuelta: Tramo = { origin: "Puerto Montt", originPoint: null, destination: ida.origin, destinationPoint: ida.originPoint,
      departure: "2026-12-23T09:00", arrival: "2026-12-23T16:00", country: "AR_CL", points: [{ name: "Paso Cardenal Samoré", point: null, date: "2026-12-23" }] };
    const { data } = viajeDelPedido({ ...base, legs: [{ ...ida, destination: "Puerto Montt", country: "AR_CL", arrival: "2026-12-20T15:00" }, vuelta] }, ahora);
    expect(data.legs).toHaveLength(2);
    expect(data.legs[1]).toMatchObject({ origin: "Puerto Montt", arrival: "2026-12-23T16:00", country: "AR_CL", points: [{ name: "Paso Cardenal Samoré", amount: "" }] });
    expect(data.endDate?.toISOString().slice(0, 10)).toBe("2026-12-23");
    expect(data.destinationSearch).toBe(`Puerto Montt\n${ida.origin}`);
  });
  it("guarda la fecha de fin que puso el pasajero", () => {
    expect(viajeDelPedido({ ...base, endDate: "2026-12-23" }, ahora).data.endDate?.toISOString().slice(0, 10)).toBe("2026-12-23");
  });
  it("no acepta una salida pasada, demasiado lejana ni una vuelta antes de la ida", () => {
    expect(() => viajeDelPedido(conTramo({ departure: "2026-12-08T11:00" }), ahora)).toThrow(PedidoEspecialError);
    expect(() => viajeDelPedido(conTramo({ departure: "2029-01-01T10:00" }), ahora)).toThrow("año");
    expect(() => viajeDelPedido({ ...base, endDate: "2026-12-19" }, ahora)).toThrow("antes");
    expect(() => viajeDelPedido(conTramo({ arrival: "2026-12-20T07:00" }), ahora)).toThrow("después de la salida");
  });
  it("los tramos tienen que ir en orden y la fecha de fin no puede quedar antes del último", () => {
    const vuelta: Tramo = { ...ida, origin: "Bariloche", destination: ida.origin, departure: "2026-12-19T10:00" };
    expect(() => viajeDelPedido({ ...base, legs: [ida, vuelta] }, ahora)).toThrow("El tramo 2 sale antes de que termine el tramo 1");
    const tarde = { ...vuelta, departure: "2026-12-24T10:00" };
    expect(() => viajeDelPedido({ ...base, legs: [ida, tarde], endDate: "2026-12-22" }, ahora)).toThrow("antes del último tramo");
  });
});

describe("codigoDePedido y esPedidoWeb", () => {
  it("el código sale de la clave del alta y lo reconoce el panel", () => {
    expect(codigoDePedido("00000000-0000-4000-8000-00000000abcd")).toBe("PED-00ABCD");
    expect(esPedidoWeb({ notes: "Pedido web PED-00ABCD · recibido …" })).toBe(true);
    expect(esPedidoWeb({ notes: "Pedido web de la escuela" })).toBe(false);
    expect(esPedidoWeb({ notes: null })).toBe(false);
  });
});

describe("wherePedidoWebPendiente", () => {
  it("pide sólo los pendientes con la marca de la web", () => {
    expect(wherePedidoWebPendiente()).toEqual({ status: "PENDING", notes: { startsWith: "Pedido web PED-" } });
  });
  it("el mismo prefijo sirve para el filtro del listado y para reconocer la fila", () => {
    expect(PREFIJO_PEDIDO_WEB).toBe("Pedido web PED-");
    expect(esPedidoWeb({ notes: `${PREFIJO_PEDIDO_WEB}4D3E2F · recibido 2026-12-08 12:00` })).toBe(true);
  });
});
