-- Reporte de consumos de YPF Ruta, cargado por unidad (3-dic).
-- Idempotente a propósito: la tabla se creó a mano para poder importar el reporte antes del deploy,
-- y el deploy tiene que poder correr esta misma migración sin romperse.
CREATE TABLE IF NOT EXISTS "FuelLoad" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT,
    "plate" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "station" TEXT,
    "locality" TEXT,
    "product" TEXT,
    "liters" DECIMAL(10,2) NOT NULL,
    "amountArs" DECIMAL(12,2) NOT NULL,
    "odometerKm" INTEGER,
    "driverName" TEXT,
    "driverDoc" TEXT,
    "invoice" TEXT,
    "cardNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FuelLoad_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "FuelLoad_vehicleId_occurredAt_idx" ON "FuelLoad"("vehicleId", "occurredAt");
CREATE INDEX IF NOT EXISTS "FuelLoad_plate_idx" ON "FuelLoad"("plate");

-- La columna guarda el instante, no la hora de pared: sin zona horaria, la misma carga se leía con
-- 3 horas de diferencia y el importador la volvía a crear como si fuera otra.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'FuelLoad' AND column_name = 'occurredAt' AND data_type = 'timestamp without time zone') THEN
    ALTER TABLE "FuelLoad" ALTER COLUMN "occurredAt" TYPE TIMESTAMPTZ(3) USING "occurredAt" AT TIME ZONE 'America/Argentina/Buenos_Aires';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FuelLoad_vehicleId_fkey') THEN
    ALTER TABLE "FuelLoad" ADD CONSTRAINT "FuelLoad_vehicleId_fkey"
      FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
