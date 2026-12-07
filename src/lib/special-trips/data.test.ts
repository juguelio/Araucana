import { describe, expect, it } from "vitest";
import { emptyLeg, legSchema, normalizarImporteDeCobro, sePuedeCobrar, sinElPago, topeDeCobro, tripPaymentTotals, ventanaDelRecorrido } from "./data";

/**
 * #459: el cliente cargó coordenadas del mapa (`mapPoints`) directo en el JSON de los tramos, un
 * campo que la app no conoce. zod descarta las claves desconocidas al parsear, así que guardar el
 * viaje desde el panel borraba los puntos sin avisar.
 */
const mapPoints = [
  { location: { lat: -40.1573, lng: -71.3528 }, label: "Salida" },
  { location: { lat: -40.2201, lng: -71.4102 }, label: "Estancia" }
];

const tramo = {
  ...emptyLeg,
  origin: "San Martín de los Andes",
  destination: "Estancia Las Flores",
  included: true,
  description: "Traslado de pasajeros",
  // Lo que cargó el cliente y la app todavía no muestra en pantalla.
  mapPoints
};

describe("el tramo conserva los datos que la app no conoce", () => {
  it("mapPoints sobrevive al parseo de un tramo", () => {
    const parsed = legSchema.parse(tramo) as typeof tramo;
    expect(parsed.mapPoints).toEqual(mapPoints);
  });

  it("sobrevive al ida y vuelta del guardado (JSON → zod → JSON)", () => {
    // Lo que hace la action: JSON.parse del formulario, z.array(legSchema), y eso mismo a la base.
    const delFormulario = JSON.parse(JSON.stringify([tramo]));
    const guardado = JSON.parse(JSON.stringify([legSchema.parse(delFormulario[0])])) as typeof tramo[];
    expect(guardado[0].mapPoints).toHaveLength(2);
    expect(guardado[0].mapPoints[1].location).toEqual({ lat: -40.2201, lng: -71.4102 });
  });

  it("los campos conocidos se siguen validando igual", () => {
    expect(legSchema.safeParse({ ...tramo, country: "XX" }).success).toBe(false);
    expect(legSchema.safeParse({ ...tramo, description: "x".repeat(4001) }).success).toBe(false);
    expect(legSchema.safeParse({ ...tramo, origin: "x".repeat(501) }).success).toBe(false);
  });

  it("conserva también claves que todavía no existen en el código", () => {
    const futuro = { ...tramo, otroCampoDelCliente: { cualquier: "cosa" } } as Record<string, unknown>;
    expect(legSchema.parse(futuro)).toMatchObject({ otroCampoDelCliente: { cualquier: "cosa" } });
  });
});

/** El selector de nave de un especial sin naves arranca con la franja de su recorrido (Panel, 1-dic). */
describe("ventanaDelRecorrido", () => {
  const leg = (departure: string, arrival: string, extra = {}) => ({ ...emptyLeg, origin: "San Martín", destination: "Neuquén",
    included: true, zone: "America/Argentina/Salta", departure, arrival, ...extra });

  it("va de la salida del primer tramo a la llegada del último, aunque sean varios días", () => {
    expect(ventanaDelRecorrido([leg("2026-12-01T08:00", "2026-12-01T14:45"), leg("2026-12-03T09:00", "2026-12-03T16:00")]))
      .toEqual({ start: Date.parse("2026-12-01T08:00:00-03:00"), end: Date.parse("2026-12-03T16:00:00-03:00") });
  });

  it("sin tramos, sin llegada o con la llegada antes de la salida no hay franja (el selector usa 8 a 18)", () => {
    expect(ventanaDelRecorrido([])).toBeNull();
    expect(ventanaDelRecorrido(null)).toBeNull();
    expect(ventanaDelRecorrido([leg("2026-12-01T08:00", "")])).toBeNull();
    expect(ventanaDelRecorrido([leg("", "2026-12-01T14:00")])).toBeNull();
    expect(ventanaDelRecorrido([leg("2026-12-01T14:00", "2026-12-01T08:00")])).toBeNull();
  });
});

describe("cobros del viaje especial", () => {
  const pago = (id: string, amount: string) => ({ id, date: "2026-12-03", amount, note: "", kind: "PAYMENT" as const });

  it("elimina un cobro por su id y deja el resto en el mismo orden", () => {
    const pagos = [pago("a", "50000.00"), pago("b", "25000.00"), pago("c", "15000.00")];

    expect(sinElPago(pagos, "b").map((p) => p.id)).toEqual(["a", "c"]);
    // Un id que no está devuelve la misma lista: el server action lo detecta por el largo.
    expect(sinElPago(pagos, "z")).toHaveLength(3);
  });

  it("el saldo vuelve a subir cuando se saca un cobro mal cargado", () => {
    const pagos = [pago("a", "50000.00"), pago("b", "20000.00")];

    // Los importes del JSON se guardan en pesos con decimales; los totales se comparan en centavos.
    expect(tripPaymentTotals(10_000_000, pagos)).toEqual({ paid: 7_000_000, balance: 3_000_000 });
    expect(tripPaymentTotals(10_000_000, sinElPago(pagos, "b"))).toEqual({ paid: 5_000_000, balance: 5_000_000 });
  });
});

describe("cobrar un viaje especial (7-dic)", () => {
  const pago = (id: string, amount: string) => ({ id, date: "2026-12-06", amount, note: "", kind: "PAYMENT" as const });

  it("un viaje con precio por confirmar se puede cobrar: el 26/12 tenía saldo 0 y no mostraba el alta", () => {
    expect(sePuedeCobrar({ status: "PENDING", billingMode: "UNKNOWN", payments: [] })).toBe(true);
    expect(sePuedeCobrar({ status: "CONFIRMED", billingMode: "MANUAL", payments: [] })).toBe(true);
  });

  it("un viaje cancelado o incluido en otro servicio no se cobra", () => {
    expect(sePuedeCobrar({ status: "CANCELLED", billingMode: "MANUAL", payments: [] })).toBe(false);
    expect(sePuedeCobrar({ status: "CONFIRMED", billingMode: "INCLUDED", payments: [] })).toBe(false);
  });

  it("sin precio acordado no hay tope; con precio, el tope es lo que falta", () => {
    expect(topeDeCobro(null, [])).toBeNull();
    expect(topeDeCobro(0, [])).toBeNull();
    expect(topeDeCobro(10_000_000, [pago("a", "40000.00")])).toBe(6_000_000);
  });

  it("al editar un cobro, su propio importe no cuenta contra el tope", () => {
    const pagos = [pago("a", "40000.00"), pago("b", "30000.00")];
    expect(topeDeCobro(10_000_000, pagos, "a")).toBe(7_000_000);
  });
});

describe("importe del cobro escrito como se escribe acá", () => {
  it("los puntos son miles y la coma es decimal", () => {
    expect(normalizarImporteDeCobro("100.000")).toBe("100000");
    expect(normalizarImporteDeCobro("1.234.567")).toBe("1234567");
    expect(normalizarImporteDeCobro("100.000,50")).toBe("100000,50");
  });

  it("lo que no es un importe con miles queda igual y lo rechaza el parser", () => {
    expect(normalizarImporteDeCobro("100000")).toBe("100000");
    expect(normalizarImporteDeCobro("  ")).toBe("");
    expect(normalizarImporteDeCobro("100.00")).toBe("100.00");
  });
});
