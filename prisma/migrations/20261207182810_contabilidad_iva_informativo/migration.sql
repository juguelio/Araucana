-- IVA informativo (7-dic): dos columnas nulas, aditivas. No entran en ningún total.
-- Apagado el modo, quedan en NULL y la pantalla es exactamente la de antes.
ALTER TABLE "AccountingEntry"
  ADD COLUMN "ivaCents" INTEGER,
  ADD COLUMN "ivaRate" TEXT;
