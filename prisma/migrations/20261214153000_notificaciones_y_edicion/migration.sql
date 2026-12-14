CREATE TABLE "ReservationEditor" (
  id text PRIMARY KEY,
  "reservationId" text NOT NULL,
  "userId" text NOT NULL,
  "expiresAt" timestamp(3) NOT NULL
);
CREATE INDEX "ReservationEditor_reservationId_idx" ON "ReservationEditor" ("reservationId");
CREATE INDEX "ReservationEditor_expiresAt_idx" ON "ReservationEditor" ("expiresAt");

CREATE FUNCTION avisar_panel() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE tema text;
BEGIN
  IF TG_TABLE_NAME = 'BookingNoticeRead' THEN
    tema := 'leido:' || COALESCE(NEW."userId", OLD."userId");
  ELSIF TG_TABLE_NAME = 'ReservationEditor' THEN
    tema := 'edicion:' || COALESCE(NEW."reservationId", OLD."reservationId");
  ELSIF COALESCE(NEW."feedbackTicketId", OLD."feedbackTicketId") IS NOT NULL THEN
    tema := 'mejoras';
  ELSE
    tema := 'avisos';
  END IF;
  PERFORM pg_notify('panel_avisos', tema);
  RETURN NULL;
END;
$$;

CREATE TRIGGER avisos_panel AFTER INSERT OR DELETE OR UPDATE ON "BookingNotice"
FOR EACH ROW EXECUTE FUNCTION avisar_panel();
CREATE TRIGGER lecturas_panel AFTER INSERT OR DELETE ON "BookingNoticeRead"
FOR EACH ROW EXECUTE FUNCTION avisar_panel();
CREATE TRIGGER editores_panel AFTER INSERT OR DELETE ON "ReservationEditor"
FOR EACH ROW EXECUTE FUNCTION avisar_panel();

-- La nacionalidad también se puede modificar desde la ficha.
CREATE TRIGGER aviso_nacionalidad AFTER UPDATE OF nationality ON "Passenger"
FOR EACH ROW EXECUTE FUNCTION avisar_cambio_pasajero();
