-- El listado necesita también las altas y bajas que cambian los filtros y contadores.
CREATE FUNCTION avisar_cambio_reserva() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('orden_aeropuerto', COALESCE(NEW.id, OLD.id));
  RETURN NULL;
END;
$$;

CREATE TRIGGER aviso_reserva AFTER INSERT OR UPDATE OR DELETE ON "Reservation"
FOR EACH ROW EXECUTE FUNCTION avisar_cambio_reserva();

CREATE TRIGGER aviso_alta_aeropuerto AFTER INSERT ON "AirportReservationDetails"
FOR EACH ROW EXECUTE FUNCTION avisar_cambio_orden();

CREATE TRIGGER aviso_chapelco AFTER INSERT OR UPDATE OR DELETE ON "ChapelcoReservationDetails"
FOR EACH ROW EXECUTE FUNCTION avisar_cambio_orden();

CREATE FUNCTION avisar_cambio_pasajero() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('orden_aeropuerto', id) FROM "Reservation" WHERE "passengerId" = NEW.id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER aviso_pasajero AFTER UPDATE OF "firstName", "lastName", email, phone, "documentId", "documentType" ON "Passenger"
FOR EACH ROW EXECUTE FUNCTION avisar_cambio_pasajero();
