-- Reabrir un mes con vencimiento (7-dic): la excepción deja de ser permanente.
-- Aditivo: las filas reabiertas antes de este cambio quedan con NULL y siguen funcionando como antes.
ALTER TABLE "AccountingPeriodClose" ADD COLUMN "reopenedUntil" TIMESTAMP(3);
