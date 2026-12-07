-- Los cobros que entraron desde la planilla no tienen id, así que no se pueden corregir ni borrar:
-- el panel los muestra como «cobro viejo sin id». En producción son 140 viajes.
--
-- Se les asigna uno. Es aditivo y se puede correr dos veces: sólo toca los elementos sin `id`.
UPDATE "SpecialTrip" AS t
SET "payments" = (
  SELECT jsonb_agg(
    CASE
      WHEN elem->>'id' IS NULL THEN elem || jsonb_build_object('id', gen_random_uuid()::text)
      ELSE elem
    END
    ORDER BY ordinalidad
  )
  FROM jsonb_array_elements(t."payments") WITH ORDINALITY AS p(elem, ordinalidad)
)
WHERE jsonb_typeof(t."payments") = 'array'
  AND jsonb_array_length(t."payments") > 0
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(t."payments") e WHERE e->>'id' IS NULL);
