/**
 * Integración del paquete del contador contra un Postgres real (#572).
 *
 * No corre en la suite normal: necesita `DATABASE_URL_INTEGRACION` apuntando a una base descartable
 * (`createdb araucana_paquete && prisma migrate deploy`). El objetivo es probar **la consulta**, no el
 * mapeo: los viajes sin precio tienen que salir del período aunque tengan `endDate` o vengan en
 * estados distintos, y los anulados/cancelados tienen que quedar afuera.
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildPaqueteSheets } from "./package";

const URL_INTEGRACION = process.env.DATABASE_URL_INTEGRACION;
/**
 * El cliente se arma recién adentro de `beforeAll`, no al importar: con la suite corriendo sin
 * `DATABASE_URL_INTEGRACION` el constructor explotaba (`Invalid value undefined for datasource "db"`)
 * y el archivo contaba como **fallido** aunque `describe.skipIf` lo saltee. Un archivo que no corre no
 * tiene por qué romper la suite.
 */
let prisma: PrismaClient;

const PERIODO = {
  from: new Date("2026-11-01T00:00:00.000Z"),
  to: new Date("2026-12-01T00:00:00.000Z"),
  label: "Noviembre 2026"
};

async function viajesSinPrecioDelPeriodo() {
  return prisma.specialTrip.findMany({
    where: {
      serviceDate: { gte: PERIODO.from, lt: PERIODO.to },
      totalCents: null,
      NOT: { status: "CANCELLED" }
    },
    select: {
      serviceDate: true, endDate: true, client: true, destinationSearch: true,
      status: true, currency: true, totalCents: true
    },
    orderBy: [{ serviceDate: "asc" }, { client: "asc" }]
  });
}

const viajeBase = {
  status: "COMPLETED",
  billingMode: "UNKNOWN",
  currency: "ARS",
  destinationSearch: "San Martín de los Andes\nChapelco",
  legs: [],
  payments: []
};

describe.skipIf(!URL_INTEGRACION)("paquete del contador contra Postgres", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: URL_INTEGRACION as string } } });
    await prisma.specialTrip.deleteMany({
      where: { client: { in: ["Sin precio", "Con precio", "Cancelado", "Diciembre"] } }
    });
    await prisma.specialTrip.createMany({
      data: [
        // Lo que el paquete tiene que mostrar.
        { ...viajeBase, client: "Sin precio", serviceDate: new Date("2026-11-10T00:00:00.000Z") },
        // Con precio: no es un faltante.
        {
          ...viajeBase, client: "Con precio", serviceDate: new Date("2026-11-12T00:00:00.000Z"),
          totalCents: 25_000_000
        },
        // Cancelado: no se reclama plata de un viaje que no se hizo.
        {
          ...viajeBase, client: "Cancelado", status: "CANCELLED",
          serviceDate: new Date("2026-11-15T00:00:00.000Z")
        },
        // Otro mes: afuera del período.
        { ...viajeBase, client: "Diciembre", serviceDate: new Date("2026-12-03T00:00:00.000Z") }
      ]
    });
  });

  afterAll(async () => {
    await prisma.specialTrip.deleteMany({
      where: { client: { in: ["Sin precio", "Con precio", "Cancelado", "Diciembre"] } }
    });
    await prisma.$disconnect();
  });

  it("trae sólo el viaje del período, sin precio y no cancelado", async () => {
    const viajes = await viajesSinPrecioDelPeriodo();
    expect(viajes.map((v) => v.client)).toEqual(["Sin precio"]);
  });

  it("la hoja del paquete sale con ese viaje y el aviso de que no suma", () => {
    const viajes = [
      {
        serviceDate: new Date("2026-11-10T00:00:00.000Z"),
        endDate: null,
        client: "Sin precio",
        destinationSearch: "San Martín de los Andes\nChapelco",
        status: "COMPLETED",
        currency: "ARS",
        totalCents: null
      }
    ];
    const hoja = buildPaqueteSheets([], [], viajes).find((h) => h.name === "Viajes sin precio")!;
    expect(hoja.rows.map((fila) => fila.map((c) => c.v))).toEqual([
      [
        new Date("2026-11-10T00:00:00.000Z"), "", "Sin precio",
        "San Martín de los Andes · Chapelco", "COMPLETED", "ARS",
        "Falta el precio total: no suma en ingresos"
      ]
    ]);
  });
});
