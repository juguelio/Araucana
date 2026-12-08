import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saldoSalarial } from "./saldo-salarial";
import { prisma } from "@/lib/db/prisma";
import { createDriverAdvance, registrarPagoDeSueldo } from "./service";

/**
 * Integración real (Postgres) del pago de sueldo con adelantos (#607). No corre en CI: sólo con
 * `DATABASE_URL_INTEGRACION=1` y una base descartable, porque escribe filas.
 *
 *   createdb araucana_x && DATABASE_URL=... prisma migrate deploy
 *   DATABASE_URL_INTEGRACION=1 npx vitest run src/lib/accounting/adelantos-integracion.manual.test.ts
 */
const activo = process.env.DATABASE_URL_INTEGRACION === "1";
const sufijo = `607-${Date.now()}`;

const pagoDeSueldo = (userId: string, salaryPeriod: string, amountCents: number) => ({
  category: "DRIVER_SALARY" as const,
  amountCents,
  currency: "ARS",
  occurredAt: new Date(Date.UTC(Number(salaryPeriod.slice(0, 4)), Number(salaryPeriod.slice(5, 7)), 5, 12)),
  userId,
  salaryPeriod
});

describe.skipIf(!activo)("pago de sueldo y adelantos (#607)", () => {
  let choferId = "";

  beforeAll(async () => {
    const chofer = await prisma.user.create({
      data: {
        email: `chofer-${sufijo}@prueba.test`,
        name: `Chofer ${sufijo}`,
        role: "DRIVER",
        isActive: true,
        monthlySalaryCents: 100_000_00
      }
    });
    choferId = chofer.id;
  });

  afterAll(async () => {
    await prisma.driverAdvance.deleteMany({ where: { driverId: choferId } });
    await prisma.accountingEntry.deleteMany({ where: { userId: choferId } });
    await prisma.user.deleteMany({ where: { id: choferId } });
    await prisma.$disconnect();
  });

  it("aplica el adelanto en pesos y deja intacto el de dólares", async () => {
    await createDriverAdvance({
      driverId: choferId,
      amountCents: 20_000_00,
      currency: "ARS",
      occurredAt: new Date(Date.UTC(2026, 10, 10, 12)),
      method: null,
      notes: null
    });
    const enDolares = await createDriverAdvance({
      driverId: choferId,
      amountCents: 50_00,
      currency: "USD",
      occurredAt: new Date(Date.UTC(2026, 10, 12, 12)),
      method: null,
      notes: null
    });

    const { adelantos, aplicadoCents } = await registrarPagoDeSueldo(pagoDeSueldo(choferId, "2026-11", 100_000_00));

    expect(aplicadoCents).toBe(20_000_00);
    expect(adelantos).toBe(1);

    const [enPesos, enDolaresDespues] = await Promise.all([
      prisma.driverAdvance.findFirst({ where: { driverId: choferId, currency: "ARS" } }),
      prisma.driverAdvance.findUnique({ where: { id: enDolares.advance.id } })
    ]);

    expect(enPesos).toMatchObject({ appliedCents: 20_000_00, settledPeriod: "2026-11" });
    expect(enPesos?.settledAt).toBeInstanceOf(Date);
    // El de dólares no se toca: antes quedaba «descontado» al pagar en pesos.
    expect(enDolaresDespues).toMatchObject({ appliedCents: 0, settledAt: null, settledPeriod: null });
  });

  it("un pago menor deja saldo pendiente: no da el adelanto por descontado", async () => {
    const adelanto = await createDriverAdvance({
      driverId: choferId,
      amountCents: 50_000_00,
      currency: "ARS",
      occurredAt: new Date(Date.UTC(2026, 11, 3, 12)),
      method: null,
      notes: null
    });

    const { aplicadoCents } = await registrarPagoDeSueldo(pagoDeSueldo(choferId, "2026-12", 10_000_00));

    expect(aplicadoCents).toBe(10_000_00);
    const despues = await prisma.driverAdvance.findUnique({ where: { id: adelanto.advance.id } });
    expect(despues).toMatchObject({ appliedCents: 10_000_00, settledAt: null, settledPeriod: null });

    // El mes siguiente aplica el resto y recién ahí lo cierra.
    const segundo = await registrarPagoDeSueldo(pagoDeSueldo(choferId, "2026-12", 40_000_00));
    expect(segundo.aplicadoCents).toBe(40_000_00);
    const cerrado = await prisma.driverAdvance.findUnique({ where: { id: adelanto.advance.id } });
    expect(cerrado?.appliedCents).toBe(50_000_00);
    expect(cerrado?.settledAt).toBeInstanceOf(Date);
  });

  it("dos pagos seguidos no vuelven a descontar lo ya aplicado", async () => {
    const adelanto = await createDriverAdvance({
      driverId: choferId,
      amountCents: 30_000_00,
      currency: "ARS",
      occurredAt: new Date(Date.UTC(2026, 9, 8, 12)),
      method: null,
      notes: null
    });

    await registrarPagoDeSueldo(pagoDeSueldo(choferId, "2026-10", 30_000_00));
    const segundo = await registrarPagoDeSueldo(pagoDeSueldo(choferId, "2026-10", 30_000_00));

    expect(segundo.aplicadoCents).toBe(0);
    const despues = await prisma.driverAdvance.findUnique({ where: { id: adelanto.advance.id } });
    expect(despues?.appliedCents).toBe(30_000_00);
  });
  it("dos operadores con el mismo saldo sólo pueden confirmar una vez", async () => {
    const mes = "2026-06";
    const saldo = await saldoSalarial(choferId, mes);
    const revision = { version: saldo.version, aceptaExcedente: false };
    const pago = { ...pagoDeSueldo(choferId, mes, 1500), method: "TRANSFER" as const };
    const resultados = await Promise.allSettled([
      registrarPagoDeSueldo(pago, null, revision), registrarPagoDeSueldo(pago, null, revision)
    ]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await saldoSalarial(choferId, mes)).toMatchObject({ pagado: 1500, pendiente: saldo.sueldo! - 1500 });
    await expect(registrarPagoDeSueldo(pago, null, revision)).rejects.toThrow("El saldo cambió");
  });

});
