import { describe, expect, it } from "vitest";
import { centavosDeImporte, fechaDelExtracto, leerCsv, leerExtracto, leerOfx, referenciaEnElDetalle } from "./statement";

describe("centavosDeImporte", () => {
  it("lee el formato del OFX", () => {
    expect(centavosDeImporte("45000.00")).toBe(4500000);
    expect(centavosDeImporte("-1234.56")).toBe(-123456);
    expect(centavosDeImporte("0.00")).toBe(0);
  });

  it("lee el formato argentino y el de en-US", () => {
    expect(centavosDeImporte("45.000,00")).toBe(4500000);
    expect(centavosDeImporte("1,234.56")).toBe(123456);
    expect(centavosDeImporte("$ 45.000,50")).toBe(4500050);
  });

  it("decide por la cantidad de dígitos cuando hay un solo separador", () => {
    expect(centavosDeImporte("1.500")).toBe(150000);
    expect(centavosDeImporte("45,50")).toBe(4550);
    expect(centavosDeImporte("45.50")).toBe(4550);
    expect(centavosDeImporte("45000")).toBe(4500000);
  });
});

describe("fechaDelExtracto", () => {
  it("acepta el formato del OFX con y sin hora", () => {
    expect(fechaDelExtracto("20261105")?.getDate()).toBe(5);
    expect(fechaDelExtracto("20261105")?.getMonth()).toBe(10);
    const conHora = fechaDelExtracto("20261105143000");
    expect(conHora?.getHours()).toBe(14);
    expect(conHora?.getMinutes()).toBe(30);
  });

  it("acepta dd/mm/aaaa y aaaa-mm-dd", () => {
    expect(fechaDelExtracto("05/11/2026")?.toISOString().slice(0, 10)).toBe("2026-11-05");
    expect(fechaDelExtracto("2026-11-05")?.getDate()).toBe(5);
  });

  it("devuelve null cuando no hay fecha", () => {
    expect(fechaDelExtracto("sin fecha")).toBeNull();
  });
});

describe("referenciaEnElDetalle", () => {
  it("encuentra el código largo de la reserva", () => {
    expect(referenciaEnElDetalle("TRANSF ARC-2612-AAAA0001 ANA")).toBe("ARC-2612-AAAA0001");
  });

  it("encuentra el código corto cuando no está el largo", () => {
    expect(referenciaEnElDetalle("TRANSF AAAA01 ANA PRUEBA")).toBe("AAAA01");
  });

  it("no inventa referencias", () => {
    expect(referenciaEnElDetalle("PAGO SERVICIOS")).toBeNull();
    expect(referenciaEnElDetalle("CUOTA 20261105")).toBeNull();
  });
});

const OFX = `OFXHEADER:100
DATA:OFXSGML
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>ARS
<BANKACCTFROM>
<BANKID>007
<ACCTID>000123456789
</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261105120000
<TRNAMT>45000.00
<FITID>2026110500001
<NAME>ANA PRUEBA
<MEMO>TRANSF ARC-2612-AAAA0001
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261106
<TRNAMT>-12500.50
<FITID>2026110600002
<NAME>ESTACION DE SERVICIO
<MEMO>COMBUSTIBLE
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;

describe("leerOfx", () => {
  const extracto = leerOfx(OFX);

  it("lee los dos movimientos con signo y fecha", () => {
    expect(extracto.format).toBe("OFX");
    expect(extracto.movements).toHaveLength(2);
    expect(extracto.movements[0]).toMatchObject({
      amountCents: 4500000,
      currency: "ARS",
      reference: "ARC-2612-AAAA0001",
      counterparty: "ANA PRUEBA"
    });
    expect(extracto.movements[0].postedAt.getDate()).toBe(5);
    expect(extracto.movements[1].amountCents).toBe(-1250050);
    expect(extracto.movements[1].reference).toBeNull();
  });

  it("usa la cuenta del extracto como etiqueta", () => {
    expect(extracto.accountLabel).toBe("000123456789");
  });

  it("arma un externalId estable a partir del FITID", () => {
    expect(extracto.movements[0].externalId).toBe("ofx:2026110500001");
    expect(leerOfx(OFX).movements[0].externalId).toBe(extracto.movements[0].externalId);
  });

  it("sin FITID el id sale del contenido y también es estable", () => {
    const sinFitid = OFX.replace("<FITID>2026110500001", "");
    const a = leerOfx(sinFitid).movements[0];
    const b = leerOfx(sinFitid).movements[0];
    expect(a.externalId).toBe(b.externalId);
    expect(a.externalId.startsWith("ofx:")).toBe(true);
  });
});

describe("leerCsv", () => {
  it("lee un CSV argentino con punto y coma y coma decimal", () => {
    const texto = [
      "Fecha;Importe;Detalle",
      "05/11/2026;45.000,00;TRANSF AAAA01 ANA PRUEBA",
      "06/11/2026;-12.500,50;COMBUSTIBLE YPF"
    ].join("\n");
    const extracto = leerCsv(texto);
    expect(extracto.movements).toHaveLength(2);
    expect(extracto.movements[0].amountCents).toBe(4500000);
    expect(extracto.movements[0].reference).toBe("AAAA01");
    expect(extracto.movements[1].amountCents).toBe(-1250050);
  });

  it("acepta débito y crédito en columnas separadas", () => {
    const texto = [
      "fecha,debito,credito,concepto",
      "2026-11-05,,45000.00,TRANSF ARC-2611-BBBB0003",
      "2026-11-06,12500.50,,SEGURO"
    ].join("\n");
    const extracto = leerCsv(texto);
    expect(extracto.movements[0].amountCents).toBe(4500000);
    expect(extracto.movements[1].amountCents).toBe(-1250050);
    expect(extracto.movements[0].reference).toBe("ARC-2611-BBBB0003");
  });

  it("respeta las comillas con separadores adentro", () => {
    const texto = ['Fecha,Importe,Detalle', '2026-11-05,45000.00,"TRANSF, AAAA01, ANA"'].join("\n");
    expect(leerCsv(texto).movements[0].description).toBe("TRANSF, AAAA01, ANA");
  });

  it("salta filas sin fecha o sin importe", () => {
    const texto = ["Fecha,Importe,Detalle", "sin fecha,100,x", "2026-11-05,0,x", "2026-11-06,100,y"].join("\n");
    expect(leerCsv(texto).movements).toHaveLength(1);
  });

  it("avisa cuando no encuentra las columnas", () => {
    expect(() => leerCsv("a,b,c\n1,2,3")).toThrow(/columnas de fecha e importe/);
  });
});

describe("leerExtracto", () => {
  it("elige el lector por el contenido del archivo", () => {
    expect(leerExtracto(OFX).format).toBe("OFX");
    expect(leerExtracto("Fecha,Importe\n2026-11-05,100").format).toBe("CSV");
  });

  it("rechaza un archivo vacío", () => {
    expect(() => leerExtracto("   ")).toThrow(/vacío/);
  });
});
