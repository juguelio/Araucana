-- NOTIFY se entrega al confirmar la transacción y agrupa los avisos iguales.
CREATE FUNCTION avisar_cambio_orden() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('orden_aeropuerto', COALESCE(NEW."reservationId", OLD."reservationId"));
  RETURN NULL;
END;
$$;

CREATE TRIGGER aviso_pago_orden AFTER INSERT OR UPDATE OR DELETE ON "Payment"
FOR EACH ROW EXECUTE FUNCTION avisar_cambio_orden();

CREATE TRIGGER aviso_detalle_orden AFTER UPDATE OR DELETE ON "AirportReservationDetails"
FOR EACH ROW EXECUTE FUNCTION avisar_cambio_orden();
