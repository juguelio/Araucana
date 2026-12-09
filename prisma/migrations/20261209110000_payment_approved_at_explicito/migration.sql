-- Conciliar un extracto bancario necesita poder fechar el cobro con la fecha del banco, no con la del
-- momento en que alguien lo carga. El trigger de la migración anterior pisaba siempre `approvedAt` con
-- `updatedAt`, así que un pago de noviembre conciliado hoy quedaba en diciembre.
--
-- Nueva regla: manda la fecha explícita; si no vino ninguna, se usa el momento de la aprobación.
-- Sigue sin moverse al corregir un pago ya aprobado (eso lo cubre la rama OLD.status = 'APPROVED').
CREATE OR REPLACE FUNCTION payment_approval_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'APPROVED' THEN
    NEW."approvedAt" := NULL;
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'APPROVED' THEN
    NEW."approvedAt" := COALESCE(OLD."approvedAt", NEW."approvedAt");
  ELSIF NEW."approvedAt" IS NULL THEN
    NEW."approvedAt" := NEW."updatedAt";
  END IF;
  RETURN NEW;
END;
$$;
