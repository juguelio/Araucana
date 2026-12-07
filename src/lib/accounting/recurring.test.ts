import { describe, expect, it } from "vitest";
import { egresosRecurrentes, etiquetaDeMes, faltaCargarEsteMes, hojaRecurrentes, mesesDelRango } from "./recurring";
import type { AccountingExpenseRecord } from "./types";

const egreso = (over: Partial<AccountingExpenseRecord> & { amountCents: number; fecha: string }): AccountingExpenseRecord =>
  ({
    id: `e-${over.fecha}-${over.vendor ?? "x"}`,
    category: "INSURANCE",
    currency: "ARS",
    occurredAt: new Date(`${over.fecha}T12:00:00Z`),
    salaryPeriod: null,
    vendor: null,
    method: null,
    notes: null,
    vehicle: null,
    user: null,
    ...over
  } as AccountingExpenseRecord);

const MESES = mesesDelRango(new Date("2026-01-01T00:00:00Z"), new Date("2026-12-31T00:00:00Z"));

describe("egresos recurrentes", () => {
  it("el rango de meses va del más viejo al más nuevo", () => {
    expect(MESES).toHaveLength(12);
    expect(MESES[0]).toBe("2026-01");
    expect(MESES.at(-1)).toBe("2026-12");
    expect(etiquetaDeMes("2026-12")).toBe("dic 26");
  });

  it("agrupa por proveedor y sólo lo que aparece en dos meses o más", () => {
    const lista = egresosRecurrentes(
      [
        egreso({ fecha: "2026-10-10", amountCents: 80_000_00, vendor: "La Segunda" }),
        egreso({ fecha: "2026-11-10", amountCents: 87_000_00, vendor: "La Segunda" }),
        egreso({ fecha: "2026-12-10", amountCents: 90_000_00, vendor: "La Segunda" }),
        // Un arreglo suelto: no es recurrente, queda afuera.
        egreso({ fecha: "2026-12-05", amountCents: 121_000_00, vendor: "Taller Elordi", category: "REPAIR" })
      ],
      MESES,
      "2026-12"
    );

    expect(lista).toHaveLength(1);
    expect(lista[0].vendor).toBe("La Segunda");
    expect(lista[0].mesesConGasto).toBe(3);
    expect(lista[0].mesesDelRango).toBe(12);
  });

  it("el promedio se calcula sobre los meses con gasto, no sobre los doce", () => {
    const [grupo] = egresosRecurrentes(
      [
        egreso({ fecha: "2026-06-10", amountCents: 30_000_00, vendor: "Alquiler oficina", category: "RENT" }),
        egreso({ fecha: "2026-09-10", amountCents: 60_000_00, vendor: "Alquiler oficina", category: "RENT" })
      ],
      MESES,
      "2026-12"
    );
    // (30.000 + 60.000) / 2 meses con gasto = 45.000, no 7.500.
    expect(grupo.promedioCents).toBe(45_000_00);
    expect(grupo.totalCents).toBe(90_000_00);
    expect(grupo.ultimoCents).toBe(60_000_00);
    expect(grupo.ultimoMes).toBe("2026-09");
    expect(grupo.variacionPct).toBe(33); // 60.000 vs 45.000 → +33%
  });

  it("dice qué falta cargar del mes que se está mirando", () => {
    const lista = egresosRecurrentes(
      [
        egreso({ fecha: "2026-11-10", amountCents: 100_000_00, vendor: "La Segunda" }),
        egreso({ fecha: "2026-12-10", amountCents: 110_000_00, vendor: "La Segunda" }),
        egreso({ fecha: "2026-10-01", amountCents: 48_000_00, vendor: "Internet", category: "OTHER" }),
        egreso({ fecha: "2026-11-01", amountCents: 50_000_00, vendor: "Internet", category: "OTHER" })
      ],
      MESES,
      "2026-12"
    );

    const internet = lista.find((grupo) => grupo.vendor === "Internet");
    expect(internet?.mesActualCargado).toBe(false);
    expect(lista.find((grupo) => grupo.vendor === "La Segunda")?.mesActualCargado).toBe(true);

    // Lo que falta va primero: es la tarea del mes.
    expect(lista[0].vendor).toBe("Internet");
    // Internet: (48.000 + 50.000) / 2 = 49.000 por mes.
    expect(faltaCargarEsteMes(lista)).toEqual([{ currency: "ARS", cents: 49_000_00 }]);
  });

  it("suma dos cargas del mismo proveedor en el mismo mes", () => {
    const [grupo] = egresosRecurrentes(
      [
        egreso({ fecha: "2026-11-05", amountCents: 10_000_00, vendor: "YPF", category: "FUEL" }),
        egreso({ fecha: "2026-11-25", amountCents: 15_000_00, vendor: "YPF", category: "FUEL" }),
        egreso({ fecha: "2026-12-05", amountCents: 12_000_00, vendor: "YPF", category: "FUEL" })
      ],
      MESES,
      "2026-12"
    );
    expect(grupo.serie.find((mes) => mes.mes === "2026-11")).toMatchObject({ cents: 25_000_00, cargas: 2 });
  });

  it("la hoja del Excel trae una columna por mes y avisa que el promedio no divide por doce", () => {
    const lista = egresosRecurrentes(
      [
        egreso({ fecha: "2026-11-10", amountCents: 100_000_00, vendor: "La Segunda" }),
        egreso({ fecha: "2026-12-10", amountCents: 110_000_00, vendor: "La Segunda" })
      ],
      MESES,
      "2026-12"
    );
    const hoja = hojaRecurrentes(lista, MESES, "ene 26 – dic 26");

    expect(hoja.name).toBe("Recurrentes");
    expect(hoja.header).toContain("Variación vs promedio");
    // Sin IVA informativo: 9 columnas propias + una por mes (el IVA entra sólo si el modo está prendido).
    expect(hoja.header).toHaveLength(9 + MESES.length);
    const fila = hoja.rows[0];
    expect(fila[0].v).toBe("La Segunda");
    expect(fila[3].v).toBe("2/12");
    // Las doce columnas de meses: vacías donde no hubo carga (arrancan en la 10.ª columna, sin IVA).
    const mesesCeldas = fila.slice(9);
    expect(mesesCeldas).toHaveLength(12);
    expect(mesesCeldas[10].v).toBe(100000); // nov 26
    expect(mesesCeldas[11].v).toBe(110000); // dic 26
    expect(JSON.stringify(hoja.rows)).toContain("no se divide por doce");
  });
});

describe("lo que encontró la revisión del 7-dic", () => {
  it("dos cargas de $0 no producen NaN", () => {
    // El reporte de YPF guarda el importe ausente como cero: dos meses así pasaban el mínimo de dos
    // meses y la división por cero dejaba «$ NaN» en pantalla y en el Excel.
    const lista = egresosRecurrentes(
      [
        egreso({ fecha: "2026-05-10", amountCents: 0, vendor: "YPF", category: "FUEL" }),
        egreso({ fecha: "2026-06-10", amountCents: 0, vendor: "YPF", category: "FUEL" })
      ],
      MESES,
      "2026-12"
    );
    expect(lista).toHaveLength(0);
  });

  it("un mes con $0 no cuenta como mes de gasto", () => {
    const [grupo] = egresosRecurrentes(
      [
        egreso({ fecha: "2026-05-10", amountCents: 0, vendor: "La Segunda" }),
        egreso({ fecha: "2026-06-10", amountCents: 100_000_00, vendor: "La Segunda" })
      ],
      MESES,
      "2026-12"
    );
    expect(grupo.mesesConGasto).toBe(1);
    expect(grupo.promedioCents).toBe(100_000_00);
    expect(Number.isNaN(grupo.promedioCents)).toBe(false);
  });

  it("sin proveedor no hay fila: dos compras sueltas no son un proveedor", () => {
    const lista = egresosRecurrentes(
      [
        egreso({ fecha: "2026-10-10", amountCents: 250_00, vendor: null, category: "OTHER" }),
        egreso({ fecha: "2026-11-10", amountCents: 450_00, vendor: "   ", category: "OTHER" })
      ],
      MESES,
      "2026-12"
    );
    expect(lista).toHaveLength(0);
  });

  it("normaliza espacios: «  La   Segunda » es una sola fila", () => {
    const lista = egresosRecurrentes(
      [
        egreso({ fecha: "2026-10-10", amountCents: 100_00, vendor: "  La   Segunda " }),
        egreso({ fecha: "2026-11-10", amountCents: 100_00, vendor: "La Segunda" })
      ],
      MESES,
      "2026-12"
    );
    expect(lista).toHaveLength(1);
    expect(lista[0].vendor).toBe("La Segunda");
    expect(lista[0].mesesConGasto).toBe(2);
  });

  it("la hoja sigue al interruptor de IVA", () => {
    const lista = egresosRecurrentes(
      [
        egreso({ fecha: "2026-11-10", amountCents: 121_000_00, vendor: "La Segunda", ivaRate: "21", ivaCents: 21_000_00 }),
        egreso({ fecha: "2026-12-10", amountCents: 121_000_00, vendor: "La Segunda", ivaRate: "21", ivaCents: 21_000_00 })
      ],
      MESES,
      "2026-12"
    );

    const conIva = hojaRecurrentes(lista, MESES, "ene 26 – dic 26", { ivaActivo: true });
    const sinIva = hojaRecurrentes(lista, MESES, "ene 26 – dic 26");
    const encabezadoConIva = conIva.header ?? [];
    const encabezadoSinIva = sinIva.header ?? [];
    expect(encabezadoConIva).toContain("IVA promedio");
    expect(encabezadoSinIva).not.toContain("IVA promedio");
    expect(encabezadoConIva).toHaveLength(encabezadoSinIva.length + 1);
    // La fila sigue teniendo el mismo largo que su encabezado en los dos casos.
    expect(conIva.rows[0]).toHaveLength(encabezadoConIva.length);
    expect(sinIva.rows[0]).toHaveLength(encabezadoSinIva.length);
  });

  it("el pie dice que es una suma de promedios, no el promedio del rango", () => {
    const lista = egresosRecurrentes(
      [
        egreso({ fecha: "2026-11-10", amountCents: 100_000_00, vendor: "La Segunda" }),
        egreso({ fecha: "2026-12-10", amountCents: 100_000_00, vendor: "La Segunda" })
      ],
      MESES,
      "2026-12"
    );
    const hoja = hojaRecurrentes(lista, MESES, "ene 26 – dic 26", { ivaActivo: false });
    const textos = JSON.stringify(hoja.rows);
    expect(textos).toContain("Suma de promedios por proveedor");
    expect(textos).not.toContain("Promedio mensual del rango");
  });
});
