-- Una orden vacía todavía no conoce los ids de las reservas que van a entrar.
-- PostgreSQL agrupa los avisos idénticos y los entrega después del commit.
CREATE FUNCTION avisar_vuelo_aeropuerto(vuelo text, fecha timestamp DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF vuelo IS NOT NULL THEN
    PERFORM pg_notify('orden_aeropuerto', 'vuelo:' || vuelo);
  END IF;
  IF fecha IS NOT NULL THEN
    PERFORM pg_notify('orden_aeropuerto', 'dia:' || to_char(fecha - interval '3 hours', 'YYYY-MM-DD'));
  END IF;
END;
$$;

CREATE FUNCTION avisar_movimiento_aeropuerto() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM avisar_vuelo_aeropuerto(OLD."flightId", OLD."serviceDate");
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM avisar_vuelo_aeropuerto(NEW."flightId", NEW."serviceDate");
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER movimiento_aeropuerto AFTER INSERT OR UPDATE OR DELETE ON "AirportReservationDetails"
FOR EACH ROW EXECUTE FUNCTION avisar_movimiento_aeropuerto();

-- Incluye reactivaciones y reservas de otra nave que alteran el reparto del vuelo.
CREATE FUNCTION avisar_cupo_reserva() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM avisar_vuelo_aeropuerto("flightId", "serviceDate")
  FROM "AirportReservationDetails" WHERE "reservationId" = NEW.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER cupo_reserva AFTER UPDATE OF status, "passengerCount" ON "Reservation"
FOR EACH ROW WHEN (NEW."bookingMode" = 'AIRPORT') EXECUTE FUNCTION avisar_cupo_reserva();

CREATE FUNCTION avisar_asignacion_aeropuerto() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM avisar_vuelo_aeropuerto(id, "scheduledAt") FROM "Flight"
  WHERE id IN (OLD."flightId", NEW."flightId");
  RETURN NULL;
END;
$$;
CREATE TRIGGER asignacion_aeropuerto AFTER INSERT OR UPDATE OR DELETE ON "AirportVehicleAssignment"
FOR EACH ROW EXECUTE FUNCTION avisar_asignacion_aeropuerto();

CREATE FUNCTION avisar_butacas_aeropuerto() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM avisar_vuelo_aeropuerto(a."flightId") FROM "AirportVehicleAssignment" a
  WHERE a."vehicleId" IN (OLD."vehicleId", NEW."vehicleId");
  RETURN NULL;
END;
$$;
CREATE TRIGGER butacas_aeropuerto AFTER INSERT OR DELETE OR UPDATE OF "vehicleId" ON "Seat"
FOR EACH ROW EXECUTE FUNCTION avisar_butacas_aeropuerto();

CREATE FUNCTION avisar_recorrida_aeropuerto() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM avisar_vuelo_aeropuerto(OLD.id, OLD."scheduledAt");
  PERFORM avisar_vuelo_aeropuerto(NEW.id, NEW."scheduledAt");
  PERFORM avisar_vuelo_aeropuerto(id) FROM "Flight"
  WHERE "pickupGroupId" IN (OLD."pickupGroupId", NEW."pickupGroupId");
  RETURN NULL;
END;
$$;
CREATE TRIGGER recorrida_aeropuerto AFTER INSERT OR DELETE OR UPDATE OF "pickupGroupId", "scheduledAt" ON "Flight"
FOR EACH ROW EXECUTE FUNCTION avisar_recorrida_aeropuerto();
