-- Proyección de lectura. Las reservas, pagos y asignaciones de los privados
-- siguen siendo los mismos que administra Aeropuerto, incluso para ventas previas.
-- Mismos márgenes que pickup-start.ts y service-window.ts. Los timestamps
-- operativos están guardados en UTC y el calendario usa el día argentino.
CREATE VIEW "PrivateAirportLeg" AS
WITH flights AS (
  SELECT 'airport:' || coalesce(r."roundTripId", r.id) AS "tripId",
    r.id, r.code, r."shortCode", r.status, r."passengerId", r."passengerCount",
    greatest(r."updatedAt", a."updatedAt", f."updatedAt") AS "updatedAt",
    a.direction, f."scheduledAt", a."flightNumber", a."pickupAddress", a."privateItinerary",
    coalesce(CASE WHEN f.source = 'FIDS' AND date_trunc('minute', f."estimatedAt")::time = '03:00' THEN NULL ELSE f."estimatedAt" END,
             f."scheduledAt", a."serviceDate") AS flight_time,
    coalesce(f."pickupStartOverrideAt",
      to_timestamp(round(extract(epoch FROM coalesce(f."pickupStartInitialAt", f."scheduledAt" - interval '150 minutes')) / 900) * 900) AT TIME ZONE 'UTC') AS pickup
  FROM "AirportReservationDetails" a JOIN "Reservation" r ON r.id = a."reservationId"
  LEFT JOIN "Flight" f ON f.id = a."flightId"
  WHERE a."isPrivate"
)
SELECT *, CASE WHEN direction = 'DEPARTURE' THEN coalesce(pickup, flight_time) ELSE flight_time END AS departure
FROM flights;

CREATE VIEW "SpecialAgenda" AS
WITH ranked AS (
  SELECT l.*, bool_and(status = 'CANCELLED') OVER (PARTITION BY "tripId") AS cancelled
  FROM "PrivateAirportLeg" l
), legs AS (
  SELECT r.*, x.n, x.leg,
    CASE WHEN x.n = 0 THEN (departure - interval '3 hours')::date
         ELSE coalesce(x.leg->>'departureDate', left(x.leg->>'departure', 10))::date END AS day
  FROM ranked r
  CROSS JOIN LATERAL (
    SELECT 0 AS n, jsonb_build_object(
      'legKind','transfer', 'departure',to_char(departure - interval '3 hours','YYYY-MM-DD"T"HH24:MI'),
      'origin', CASE WHEN direction = 'ARRIVAL' THEN 'Aeropuerto Chapelco' ELSE coalesce("pickupAddress",'') END,
      'destination', CASE WHEN direction = 'DEPARTURE' THEN 'Aeropuerto Chapelco' ELSE coalesce("pickupAddress",'') END
    ) AS leg
    UNION ALL
    SELECT CASE WHEN value->>'beforeFlight' = 'true' THEN ordinality - 1 - jsonb_array_length(r."privateItinerary") ELSE ordinality END, value
    FROM jsonb_array_elements(r."privateItinerary") WITH ORDINALITY
  ) x
  WHERE cancelled OR status <> 'CANCELLED'
), private AS (
  SELECT "tripId", (array_agg(code ORDER BY flight_time, id))[1] AS code,
    (array_agg("passengerId" ORDER BY flight_time, id))[1] AS passenger,
    min(day) AS start_day, max(day) AS end_day, (array_agg(nullif(leg->>'departure','')::timestamp ORDER BY flight_time, id, n))[1] AS start_time,
    max("passengerCount") AS passengers, bool_and(cancelled) AS cancelled,
    bool_or(status = 'PENDING_PAYMENT') AS pending,
    jsonb_agg(jsonb_build_object('country','AR','zone','America/Argentina/Salta','arrival','','stops','','included',false,'description','')
      || leg ORDER BY flight_time, id, n) AS legs,
    string_agg(CASE WHEN n = 0 THEN concat_ws(' · ', 'CPC', "flightNumber", "shortCode", leg->>'origin' || ' → ' || (leg->>'destination'))
      ELSE concat_ws(' · ', CASE WHEN leg->>'legKind' = 'outing' THEN 'Paseo' END, (leg->>'origin') || ' → ' || (leg->>'destination')) END, E'\n' ORDER BY flight_time, id, n) AS route,
    max("updatedAt") AS updated
  FROM legs GROUP BY "tripId"
)
SELECT id, NULL::text AS "reservationCode", "serviceDate", "endDate", "startMinutes", client, contact, "contactName", "contactPhone",
  passengers, status, "cancellationReason", notes, legs, "destinationSearch", "billingMode", "totalCents", "updatedAt"
FROM "SpecialTrip"
UNION ALL
SELECT t."tripId", t.code, start_day, nullif(end_day, start_day),
  (extract(hour FROM start_time)*60 + extract(minute FROM start_time))::int,
  coalesce(nullif(trim(concat_ws(' ', p."firstName", p."lastName")), ''), 'Traslado privado'),
  NULL, NULL, p.phone, t.passengers,
  CASE WHEN cancelled THEN 'CANCELLED' WHEN pending THEN 'PENDING' ELSE 'CONFIRMED' END,
  NULL, NULL, t.legs, 'Privado de aeropuerto · ' || t.route, 'AIRPORT', NULL::int, t.updated
FROM private t JOIN "Passenger" p ON p.id = t.passenger;

CREATE VIEW "SpecialAgendaAssignment" AS
SELECT id, "tripId", "vehicleId", "driverId", "coDriverId", "startsAt", "endsAt"
FROM "SpecialTripAssignment"
UNION ALL
SELECT 'airport:' || a.id, l."tripId", a."vehicleId", a."driverId", NULL,
  CASE WHEN l.direction = 'ARRIVAL' THEN l.flight_time - interval '30 minutes' ELSE l.departure END,
  CASE WHEN l.direction = 'ARRIVAL' THEN l.flight_time + interval '120 minutes'
       WHEN l.flight_time > l.departure THEN l.flight_time
       WHEN l."scheduledAt" > l.departure THEN l."scheduledAt"
       ELSE l.departure + interval '150 minutes' END
FROM "AirportVehicleAssignment" a JOIN "PrivateAirportLeg" l ON l.id = a."privateReservationId"
WHERE l.status <> 'CANCELLED';
