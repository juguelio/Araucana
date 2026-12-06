-- Los cierres históricos conservan la fecha con la que se informaban hasta esta migración.
ALTER TABLE "Payment" ADD COLUMN "approvedAt" TIMESTAMP(3);
UPDATE "Payment" SET "approvedAt" = "updatedAt" WHERE status = 'APPROVED';

-- Todos los canales de aprobación comparten la fecha, incluidos los webhooks y las importaciones.
CREATE FUNCTION payment_approval_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'APPROVED' THEN
    NEW."approvedAt" := NULL;
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'APPROVED' THEN
    NEW."approvedAt" := OLD."approvedAt";
  ELSE
    NEW."approvedAt" := NEW."updatedAt";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER payment_approval_date BEFORE INSERT OR UPDATE ON "Payment"
FOR EACH ROW EXECUTE FUNCTION payment_approval_date();
CREATE INDEX "Payment_approvedAt_idx" ON "Payment"("approvedAt");
