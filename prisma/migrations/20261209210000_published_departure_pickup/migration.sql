BEGIN;

CREATE OR REPLACE FUNCTION initialize_flight_pickup_start() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  now_utc timestamp := CURRENT_TIMESTAMP AT TIME ZONE 'UTC';
  departure_at timestamp := NEW."scheduledAt";
  pickup_at timestamp;
BEGIN
  -- El tablero FIDS usa 00:00 de Argentina cuando todavía no publicó una estima.
  IF NEW."estimatedAt" IS NOT NULL AND NOT (
    NEW.source = 'FIDS' AND to_char(NEW."estimatedAt" - interval '3 hours', 'HH24:MI') = '00:00'
  ) THEN
    departure_at := LEAST(departure_at, NEW."estimatedAt");
  END IF;
  pickup_at := departure_at - interval '150 minutes';

  -- La grilla futura reemplaza la proyección en la misma fila. El inicio automático
  -- sigue el nuevo horario publicado en ambos sentidos, incluso si hay una coordinación.
  IF TG_OP = 'UPDATE' AND (NEW."scheduledAt" <> OLD."scheduledAt" OR NEW.source <> OLD.source)
    AND NEW.source IN ('ITINERARIO', 'JA_OFICIAL', 'AR_OFICIAL')
    AND NEW.status = 'SCHEDULED' AND NEW."estimatedAt" IS NULL AND NEW."actualAt" IS NULL
    AND (NEW."scheduledAt" - interval '3 hours')::date > (now_utc - interval '3 hours')::date
    AND COALESCE(OLD."pickupStartOverrideAt", OLD."pickupStartInitialAt") > now_utc
  THEN
    NEW."pickupStartInitialAt" := pickup_at;
  ELSE
    -- En operación, una demora conserva el inicio comunicado y un adelanto mantiene el margen.
    NEW."pickupStartInitialAt" := LEAST(NEW."pickupStartInitialAt", pickup_at);
  END IF;
  IF NEW."pickupStartOverrideAt" >= departure_at THEN
    NEW."pickupStartOverrideAt" := NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- Corregir sólo las estimaciones antiguas de la grilla futura. Conservar la hora
-- coordinada y el grupo, y excluir recorridas nocturnas que ya arrancaron.
UPDATE "Flight" SET "pickupStartInitialAt" = "scheduledAt" - interval '150 minutes'
WHERE direction = 'DEPARTURE' AND source IN ('ITINERARIO', 'JA_OFICIAL', 'AR_OFICIAL')
  AND status = 'SCHEDULED' AND "estimatedAt" IS NULL AND "actualAt" IS NULL
  AND ("scheduledAt" - interval '3 hours')::date > (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Salta')::date
  AND COALESCE("pickupStartOverrideAt", "pickupStartInitialAt") > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
  AND "pickupStartInitialAt" < "scheduledAt" - interval '150 minutes'
  AND ("pickupStartOverrideAt" IS NULL OR "pickupStartOverrideAt" < "scheduledAt");

COMMIT;
