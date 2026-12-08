import { z } from "zod";

export const emailFormatError = "Ingresá un email válido, como nombre@dominio.com.";

export function isPassengerEmailValid(value: string, optional: boolean) {
  const email = value.trim();
  if (!email) return optional;
  return z.regexes.email.test(email) && z.regexes.html5Email.test(email);
}

export const passengerEmailSchema = z.string().trim().refine(value => isPassengerEmailValid(value, false), emailFormatError);
export const optionalPassengerEmailSchema = z.string().trim().refine(value => isPassengerEmailValid(value, true), emailFormatError);
