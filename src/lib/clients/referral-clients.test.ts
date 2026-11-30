import { describe, expect, it } from "vitest";
import { clientFiscalText, cuitCheckDigitIsValid, matchClientByName, normalizeCuit, validateClientInput } from "./referral-clients";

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
