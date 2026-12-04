import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { ReporteInvalido, fechaDelReporte, leerReporteYpf } from "./reporte-ypf";

/** Un archivo igual al de YPF Ruta: encabezado en la fila 1 y las columnas en su orden habitual. */
async function reporte(filas: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const hoja = wb.addWorksheet("ReporteConsumos");
  hoja.addRow(["FECHA", "CONTRATO", "SUBCUENTA", "CENTRO COSTO", "ESTABLECIMIENTO", "DOMICILIO", "LOCALIDAD", "PROVINCIA",
    "TARJETA", "CONDUCTOR", "TIPO IDENTIFICACION CONDUCTOR", "NRO IDENTIFICACION CONDUCTOR", "TIPO IDENTIFICACION TARJETA",
    "IDENTIFICACION TARJETA", "ODOMETRO", "ORIGEN DE TRANSACCION", "TRX FACTURABLE", "REMITO", "PRODUCTO", "LITROS UNIDADES",
    "PRECIO PVP ESTABLECIMIENTO", "IMP TOT PVP ESTABLECIMIENTO", "PRECIO YER", "IMP TOT YER", "DIVISA", "IVA", "IMP CO2",
    "TASA VIAL", "IMP COMB LIQ", "FACTURA", "EXTRACTO"]);
  for (const f of filas) hoja.addRow(f);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const fila = (fecha: string, patente: string, litros: number, odometro = 100000) => [
  fecha, "CRE - LA ARAUCANA", null, null, "01925 - OPESSA SAN M", "AV KOESSLER", "SAN MARTIN DE LOS ANDES", "NEUQUEN",
  "70841411267002009", "VERGARA, RENE RAMON", "DNI", "17396384", "PATENTE", patente, odometro, "POSNET", "SI",
  "3631-1", "INFINIA DIESEL", litros, 2769, 111978.36, 2741.3, 110858.17, "PESOS", 17886.75, 1355.71, 0, 6440.72,
  "F1420A00437002", "0000112670-1"
];

describe("reporte de YPF Ruta", () => {
  it("lee las cargas y normaliza la patente", async () => {
    const filas = await leerReporteYpf(await reporte([fila("30/11/2026 19:15:37", "AA 724 ZR", 40.44), fila("30/11/2026 7:52:37", "AD-895-BJ", 30)]));
    expect(filas).toHaveLength(2);
    expect(filas[0]).toMatchObject({ plate: "AA724ZR", liters: 40.44, odometerKm: 100000, product: "INFINIA DIESEL" });
    expect(filas[1].plate).toBe("AD895BJ");
  });

  it("acepta la hora con un solo dígito y la interpreta como hora argentina", async () => {
    expect(fechaDelReporte("30/11/2026 7:52:37")?.toISOString()).toBe("2026-11-30T10:52:37.000Z");
    expect(fechaDelReporte("basura")).toBeNull();
  });

  it("avisa qué columna falta en vez de importar cualquier cosa", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("x").addRow(["FECHA", "IDENTIFICACION TARJETA"]);
    await expect(leerReporteYpf(Buffer.from(await wb.xlsx.writeBuffer()))).rejects.toBeInstanceOf(ReporteInvalido);
  });

  it("saltea las filas de relleno sin fecha o sin litros", async () => {
    const filas = await leerReporteYpf(await reporte([fila("30/11/2026 19:15:37", "AA 724 ZR", 40), [null, "TOTAL", null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]]));
    expect(filas).toHaveLength(1);
  });
});

/** El formato real de YPF: celdas SIN `r` y con `t="str"`. Así rompía ExcelJS. */
async function reporteDeYpf(filas: string[][]) {
  const zip = new JSZip();
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const fila = (valores: string[]) => `<row>${valores.map((v) => `<c t="str"><v>${esc(v)}</v></c>`).join("")}</row>`;
  const encabezado = ["FECHA", "CONTRATO", "ESTABLECIMIENTO", "LOCALIDAD", "TARJETA", "CONDUCTOR", "NRO IDENTIFICACION CONDUCTOR", "IDENTIFICACION TARJETA", "ODOMETRO", "PRODUCTO", "LITROS UNIDADES", "IMP TOT PVP ESTABLECIMIENTO"];
  zip.file("xl/worksheets/sheet1.xml", `<?xml version="1.0"?><worksheet><sheetData>${[encabezado, ...filas].map(fila).join("")}</sheetData></worksheet>`);
  zip.file("xl/workbook.xml", "<?xml version=\"1.0\"?><workbook/>");
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}

describe("reporte de YPF con su formato real", () => {
  it("lee el archivo tal como lo exporta YPF (celdas sin referencia)", async () => {
    const archivo = await reporteDeYpf([
      ["30/11/2026 19:15:37", "CRE - LA ARAUCANA", "02013 - BIANCUCCI", "VILLA L.ANGOSTURA", "70841411267001407", "CUSICHE, GUSTAVO", "28339561", "AA 724 ZR", "1234", "INFINIA DIESEL", "40,44", "111.978,36"],
      ["30/11/2026 7:52:37", "CRE - LA ARAUCANA", "01925 - OPESSA", "SAN MARTIN", "70841411267002009", "VERGARA, RENE", "17396384", "AD-895-BJ", "0", "INFINIA DIESEL", "30", "80.000"]
    ]);
    const filas = await leerReporteYpf(archivo);
    expect(filas).toHaveLength(2);
    expect(filas[0]).toMatchObject({ plate: "AA724ZR", liters: 40.44, amountArs: 111978.36, odometerKm: 1234, driverDoc: "28339561" });
    expect(filas[1]).toMatchObject({ plate: "AD895BJ", odometerKm: null, amountArs: 80000 });
  });
});
