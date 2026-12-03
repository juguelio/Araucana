BEGIN;

-- La misma regla se aplica a las importaciones SQL y a los cambios desde Prisma.
CREATE OR REPLACE FUNCTION initialize_flight_pickup_start() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  departure_at timestamp := NEW."scheduledAt";
BEGIN
  -- El tablero FIDS usa 00:00 de Argentina cuando todavía no publicó una estima.
  IF NEW."estimatedAt" IS NOT NULL AND NOT (
    NEW.source = 'FIDS' AND to_char(NEW."estimatedAt" - interval '3 hours', 'HH24:MI') = '00:00'
  ) THEN
    departure_at := LEAST(departure_at, NEW."estimatedAt");
  END IF;

  -- Una demora conserva el horario comunicado. Un adelanto mantiene las 2 h 30 de margen.
  NEW."pickupStartInitialAt" := LEAST(NEW."pickupStartInitialAt", departure_at - interval '150 minutes');
  IF NEW."pickupStartOverrideAt" >= departure_at THEN
    NEW."pickupStartOverrideAt" := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER flight_initial_pickup_start ON "Flight";
CREATE TRIGGER flight_initial_pickup_start
BEFORE INSERT OR UPDATE OF "scheduledAt", "estimatedAt", direction, source, status, "pickupStartOverrideAt", "pickupStartInitialAt"
ON "Flight"
FOR EACH ROW WHEN (NEW.direction = 'DEPARTURE')
EXECUTE FUNCTION initialize_flight_pickup_start();

-- Pasar por la misma regla las partidas pendientes cargadas con el disparador anterior.
UPDATE "Flight" SET "pickupStartInitialAt" = "pickupStartInitialAt"
WHERE direction = 'DEPARTURE' AND status NOT IN ('LANDED', 'EN_ROUTE', 'CANCELLED', 'DIVERTED')
  AND GREATEST("scheduledAt", "estimatedAt") >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC');

COMMIT;
