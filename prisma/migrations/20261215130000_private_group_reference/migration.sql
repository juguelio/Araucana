ALTER TABLE "AirportReservationDetails" ADD COLUMN "referenceName" TEXT;

-- Mantener el titular como cliente de los privados históricos sin referencia.
CREATE OR REPLACE VIEW "SpecialAgenda" AS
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
  coalesce(a."referenceName", nullif(trim(concat_ws(' ', p."firstName", p."lastName")), ''), 'Traslado privado'),
  NULL, CASE WHEN a."referenceName" IS NOT NULL THEN trim(concat_ws(' ', p."firstName", p."lastName")) END, p.phone, t.passengers,
  CASE WHEN cancelled THEN 'CANCELLED' WHEN pending THEN 'PENDING' ELSE 'CONFIRMED' END,
  NULL, NULL, t.legs, 'Privado de aeropuerto · ' || t.route, 'AIRPORT', NULL::int, t.updated
FROM private t JOIN "Passenger" p ON p.id = t.passenger
JOIN "Reservation" r ON r.code = t.code
JOIN "AirportReservationDetails" a ON a."reservationId" = r.id;
