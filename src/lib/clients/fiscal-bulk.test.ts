import { describe, expect, it } from "vitest";
import { normalizarCondicion, normalizarCuit, parsearDatosFiscales } from "./fiscal-bulk";

describe("CUIT", () => {
  it("acepta las formas en que viene en el Excel", () => {
    for (const crudo of ["30714721069", "30-71472106-9", "30 71472106 9", " 30.71472106.9 "]) {
      expect(normalizarCuit(crudo)).toBe("30-71472106-9");
    }
  });

  it("rechaza lo que no tiene 11 dígitos: un CUIT mal copiado rompe la factura", () => {
    expect(normalizarCuit("3071472106")).toBeNull();
    expect(normalizarCuit("307147210690")).toBeNull();
    expect(normalizarCuit("")).toBeNull();
  });
});

describe("condición frente al IVA", () => {
  it("reconoce la condición sin importar mayúsculas ni acentos", () => {
    expect(normalizarCondicion("responsable inscripto")).toBe("Responsable Inscripto");
    expect(normalizarCondicion("MONOTRIBUTO ")).toBe("Monotributo");
    expect(normalizarCondicion("Exento")).toBe("Exento");
  });

  it("no inventa una condición que no existe", () => {
    expect(normalizarCondicion("inscripto")).toBeNull();
    expect(normalizarCondicion("")).toBeNull();
  });
});

describe("parseo del bloque pegado desde Excel", () => {
  it("lee tabulaciones (lo que copia Excel) y punto y coma", () => {
    const texto = [
      "Agencia\tCUIT\tRazón social\tCondición IVA",
      "DESTINO ANDINO\t30-71234567-8\tDestino Andino S.R.L.\tResponsable Inscripto",
      "Alquimia;30712345678;Alquimia Viajes S.A.;Monotributo"
    ].join("\n");

    const { filas, errores } = parsearDatosFiscales(texto);
    // El encabezado no se toma como fila.
    expect(errores).toHaveLength(0);
    expect(filas).toEqual([
      { agencia: "DESTINO ANDINO", cuit: "30-71234567-8", legalName: "Destino Andino S.R.L.", taxCondition: "Responsable Inscripto" },
      { agencia: "Alquimia", cuit: "30-71234567-8", legalName: "Alquimia Viajes S.A.", taxCondition: "Monotributo" }
    ]);
  });

  it("acepta una fila con sólo el CUIT", () => {
    const { filas } = parsearDatosFiscales("EL CRUCE\t30-70999999-1");
    expect(filas).toEqual([{ agencia: "EL CRUCE", cuit: "30-70999999-1", legalName: null, taxCondition: null }]);
  });

  it("descarta la línea con CUIT corto y dice por qué", () => {
    const { filas, errores } = parsearDatosFiscales("EL CLARO\t3071472106\tEl Claro SRL\tResponsable Inscripto");
    expect(filas).toHaveLength(0);
    expect(errores[0].motivo).toContain("11 dígitos");
    expect(errores[0].linea).toBe(1);
  });

  it("descarta una condición inventada en lugar de guardarla", () => {
    const { filas, errores } = parsearDatosFiscales("BIG BANG\t30-71234567-8\tBig Bang SA\tInscripto en algo");
    expect(filas).toHaveLength(0);
    expect(errores[0].motivo).toContain("no es una condición válida");
  });

  it("avisa si la misma agencia viene dos veces", () => {
    const { filas, errores } = parsearDatosFiscales(["ALQUIMIA\t30-71234567-8", "alquimia\t30-71234567-8"].join("\n"));
    expect(filas).toHaveLength(1);
    expect(errores[0].motivo).toContain("dos veces");
  });

  it("una línea vacía o sin nombre no rompe el resto", () => {
    const { filas, errores } = parsearDatosFiscales(["\n", ";30-71234567-8;Sin Nombre", "COPIP\t30-71234567-8"].join("\n"));
    expect(filas.map((f) => f.agencia)).toEqual(["COPIP"]);
    expect(errores[0].motivo).toContain("Falta el nombre");
  });

  it("una fila sin ningún dato fiscal se rechaza", () => {
    const { filas, errores } = parsearDatosFiscales("FREEDOM\t\t\t");
    expect(filas).toHaveLength(0);
    expect(errores[0].motivo).toContain("ni condición");
  });
});
