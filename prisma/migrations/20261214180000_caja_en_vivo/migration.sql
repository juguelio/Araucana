CREATE TABLE "CashEditor" (
  id text PRIMARY KEY,
  "userId" text NOT NULL,
  day text NOT NULL,
  kind text NOT NULL,
  "expiresAt" timestamp(3) NOT NULL
);
CREATE INDEX "CashEditor_expiresAt_idx" ON "CashEditor" ("expiresAt");

CREATE FUNCTION avisar_caja() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('panel_avisos', TG_ARGV[0]);
  RETURN NULL;
END;
$$;

CREATE TRIGGER cargas_caja AFTER INSERT OR DELETE ON "CashEditor"
FOR EACH ROW EXECUTE FUNCTION avisar_caja('cargas');
CREATE TRIGGER movimientos_caja AFTER INSERT OR UPDATE OR DELETE ON "CashMovement"
FOR EACH ROW EXECUTE FUNCTION avisar_caja('movimiento');

-- PostgreSQL agrupa los avisos idénticos de una misma transacción.
DO $$
DECLARE tabla text;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['CashHandover','AccountingEntry','FuelLoad','Payment','Reservation','ExcursionBooking','SchoolRun']
  LOOP
    EXECUTE format('CREATE TRIGGER actualizar_caja AFTER INSERT OR UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION avisar_caja(''caja'')', tabla);
  END LOOP;
END;
$$;
