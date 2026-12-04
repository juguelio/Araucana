-- Hora de inicio del recorrido del viaje especial (#479), separada del turno de la nave.
ALTER TABLE "SpecialTrip" ADD COLUMN IF NOT EXISTS "startMinutes" INTEGER;
