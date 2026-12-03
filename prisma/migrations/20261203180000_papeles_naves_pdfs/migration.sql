-- Papeles de las naves según los 60 PDFs que mandó el cliente (issue #508).
-- Sólo completa y corrige fechas: no toca otra columna, no borra unidades.
-- En las unidades con el RTO guardado en «técnica», el valor se mueve al campo del RTO; la técnica
-- queda en NULL sólo cuando era una copia del mismo dato.
UPDATE "Vehicle" v
SET "rtoDueAt" = d.rto,
    "policyDueAt" = d.poliza,
    "technicalInspectionDueAt" = d.tecnica
FROM (VALUES
  ('AA684NY', DATE '2027-01-10', DATE '2027-12-04', NULL),
  ('AA724ZR', DATE '2027-03-11', DATE '2027-02-12', NULL),
  ('AB230PJ', DATE '2027-02-12', DATE '2027-04-15', NULL),
  ('AB873FL', DATE '2027-03-08', DATE '2027-11-22', NULL),
  ('AD124VK', DATE '2027-03-11', DATE '2027-06-01', NULL),
  ('AD237JN', DATE '2027-05-10', DATE '2027-02-21', DATE '2026-11-05'),
  ('AD294PT', DATE '2027-03-12', DATE '2027-01-04', NULL),
  ('AD294PU', DATE '2027-03-15', DATE '2027-11-22', NULL),
  ('AD436VF', DATE '2027-02-06', DATE '2027-01-04', NULL),
  ('AD510WL', DATE '2027-04-13', DATE '2027-11-25', NULL),
  ('AD895BJ', NULL, DATE '2027-01-04', DATE '2027-04-02'),
  ('AF292GA', DATE '2027-03-16', DATE '2027-04-13', NULL),
  ('AF292GB', DATE '2027-04-21', DATE '2027-04-13', NULL),
  ('AF686MQ', DATE '2027-03-17', DATE '2027-11-24', NULL),
  ('AF744SH', DATE '2027-01-27', DATE '2027-01-11', NULL),
  ('AF805VZ', DATE '2027-03-04', DATE '2027-02-22', NULL),
  ('AG050RN', DATE '2027-01-11', DATE '2027-11-04', NULL),
  ('AG334MS', DATE '2027-05-10', DATE '2027-11-02', DATE '2026-11-11'),
  ('AH123UY', DATE '2027-01-11', DATE '2027-01-31', NULL),
  ('AH827WP', DATE '2027-02-19', DATE '2027-01-14', NULL),
  ('AH904IO', DATE '2027-04-08', DATE '2027-10-07', NULL),
  ('AI533AD', DATE '2027-03-12', DATE '2027-09-01', DATE '2027-03-02'),
  ('LIT388', DATE '2026-12-28', DATE '2027-06-12', NULL),
  ('LQG193', DATE '2027-01-16', DATE '2027-02-01', NULL),
  ('NJE160', DATE '2027-01-21', DATE '2027-02-11', NULL),
  ('NJE165', DATE '2027-02-12', DATE '2027-02-11', DATE '2026-11-12'),
  ('OPC488', DATE '2026-12-17', DATE '2027-01-04', NULL),
  ('PAG633', DATE '2026-12-15', DATE '2027-02-01', NULL),
  ('PFU226', DATE '2026-12-19', DATE '2027-01-23', NULL)
) AS d(patente, rto, poliza, tecnica)
WHERE upper(replace(v."licensePlate", ' ', '')) = d.patente;
