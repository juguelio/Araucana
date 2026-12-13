-- Sólo se registra el envío cuando un operador lo confirma en la oficina.
ALTER TABLE "SurveyOffer"
  ADD COLUMN "sentRecordedAt" TIMESTAMP(3),
  ADD COLUMN "sentRecordedBy" TEXT;
CREATE INDEX "SurveyOffer_createdAt_id_idx" ON "SurveyOffer"("createdAt", "id");
