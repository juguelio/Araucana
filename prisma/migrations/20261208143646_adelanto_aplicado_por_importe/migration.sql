-- Cuánto de cada adelanto se aplicó a un pago de sueldo (issue #607).
-- Aditivo: los adelantos existentes quedan con 0 aplicado, que es lo que hoy son (pendientes).
-- (Prisma había agregado un DROP INDEX de AccountingEntry que no tiene nada que ver con este cambio.)
ALTER TABLE "DriverAdvance" ADD COLUMN "appliedCents" INTEGER NOT NULL DEFAULT 0;
