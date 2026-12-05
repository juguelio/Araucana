import { describe, expect, it } from "vitest";
import { clientesSoloEnViajes, clientFiscalText, cuitCheckDigitIsValid, matchClientByName, normalizeCuit, validateClientInput } from "./referral-clients";

describe("clientes con datos fiscales (#474)", () => {
  it("normaliza el CUIT con guiones y valida el dígito verificador", () => {
    expect(normalizeCuit("30709591955")).toBe("30-70959195-5");
    expect(normalizeCuit("30-70959195-5")).toBe("30-70959195-5");
    expect(normalizeCuit("")).toBeNull();
    expect(() => normalizeCuit("30-70959195-4")).toThrow(/dígito verificador/i);
    expect(cuitCheckDigitIsValid("30-70959195-5")).toBe(true);
    expect(cuitCheckDigitIsValid("30-70959195-4")).toBe(false);
  });

  it("exige nombre y email válido, y deja vacíos los campos opcionales", () => {
    expect(validateClientInput({ name: " " }).ok).toBe(false);
    expect(validateClientInput({ name: "ATEN", email: "no-es-mail" }).ok).toBe(false);

    const parsed = validateClientInput({
      name: "  ATEN  ",
      legalName: "  Asociación de Trabajadores de la Educación  ",
      cuit: "30-70959195-5",
      taxCondition: "Exento",
      email: "  administracion@aten.local  "
    });
    expect(parsed).toMatchObject({
      ok: true,
      value: {
        name: "ATEN",
        legalName: "Asociación de Trabajadores de la Educación",
        cuit: "30-70959195-5",
        email: "administracion@aten.local",
        fiscalAddress: null,
        phone: null
      }
    });
  });

  it("arma el texto fiscal que se copia para facturar", () => {
    expect(clientFiscalText({
      name: "Secretaría de Turismo",
      legalName: "Municipalidad de San Martín de los Andes",
      cuit: "30-70959195-5",
      taxCondition: "Exento",
      fiscalAddress: "M. Moreno 829",
      email: "turismo@example.com",
      phone: "+54 297 420-285",
      contactName: "Marina"
    })).toBe([
      "Razón social: Municipalidad de San Martín de los Andes",
      "CUIT: 30-70959195-5",
      "Condición fiscal: Exento",
      "Domicilio fiscal: M. Moreno 829",
      "Email: turismo@example.com",
      "Teléfono: +54 297 420-285",
      "Contacto: Marina"
    ].join("\n"));
  });

  it("matchea el cliente de un viaje por nombre, sin importar mayúsculas ni espacios (#476)", () => {
    const clients = [
      { name: "ATEN", legalName: "Asociación de Trabajadores de la Educación", cuit: "30-70959195-5", contactName: "Marina", phone: "299 555 0101" },
      { name: "Cumbres", legalName: "Cumbres del Sur S.A.", cuit: "30-71234567-1", contactName: null, phone: null }
    ];
    expect(matchClientByName(clients, "  aten ")?.contactName).toBe("Marina");
    expect(matchClientByName(clients, "CUMBRES")?.name).toBe("Cumbres");
    expect(matchClientByName(clients, "Grupo nuevo")).toBeUndefined();
    expect(matchClientByName(clients, "   ")).toBeUndefined();
  });
});

describe("clientes que sólo están en viajes especiales (5-dic)", () => {
  const prismaFalso = (grupos: Array<{ client: string; _count: { _all: number }; _max: { serviceDate: Date | null } }>) =>
    ({ specialTrip: { groupBy: async () => grupos } }) as never;

  it("trae los que no tienen ficha, del que más viajes tiene al que menos", async () => {
    const grupos = [
      { client: "TRASLADO DE PRUEBA", _count: { _all: 3 }, _max: { serviceDate: new Date("2026-03-10") } },
      { client: "ATEN ARGENTINA", _count: { _all: 9 }, _max: { serviceDate: new Date("2026-11-02") } },
      { client: "Minera Ejemplo SA", _count: { _all: 1 }, _max: { serviceDate: new Date("2026-05-01") } }
    ];
    const filas = await clientesSoloEnViajes(prismaFalso(grupos), ["Minera Ejemplo SA"]);
    expect(filas.map((f) => f.nombre)).toEqual(["ATEN ARGENTINA", "TRASLADO DE PRUEBA"]);
    expect(filas[0]).toMatchObject({ viajes: 9 });
  });

  it("no compara mayúsculas ni espacios de más: «aten argentina» ya tiene ficha", async () => {
    const filas = await clientesSoloEnViajes(prismaFalso([
      { client: "ATEN ARGENTINA", _count: { _all: 2 }, _max: { serviceDate: null } }
    ]), ["  aten argentina  "]);
    expect(filas).toHaveLength(0);
  });

  it("busca por nombre y no rompe si el viaje no tiene cliente", async () => {
    const grupos = [
      { client: "", _count: { _all: 4 }, _max: { serviceDate: null } },
      { client: "Ruca Che", _count: { _all: 2 }, _max: { serviceDate: new Date("2026-01-09") } }
    ];
    const filas = await clientesSoloEnViajes(prismaFalso(grupos), [], "ruca");
    expect(filas).toHaveLength(1);
    expect(filas[0].nombre).toBe("Ruca Che");
    expect((await clientesSoloEnViajes(prismaFalso(grupos), [], "zzz"))).toHaveLength(0);
  });
});
