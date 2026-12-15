import type { Prisma } from "@prisma/client";
import { appRoles, isOfficeRole } from "@/lib/auth/roles";

export type BookingNotice = {
  id: string;
  createdAt: string;
  name: string;
} & (
  | { kind: "reservation"; bookingMode: string; code: string; shortCode: string; route: string; passengers: number }
  | { kind: "inquiry"; email: string; message: string }
  | { kind: "feedback"; event?: string | null; ticketId: string; title: string }
);

export type BookingNoticeFeed = {
  userId: string;
  pending: BookingNotice[];
  recent: BookingNotice[];
  pendingCount: number;
  feedbackCount: number;
  nextReminder?: string;
};

/** Roles que atienden la oficina: lo que cargan desde el panel no se avisan a sí mismos. */
export const ROLES_DE_OFICINA = appRoles.filter(isOfficeRole);

/**
 * ¿Esta carga merece aviso en la campana? Sólo lo que entra de un tercero —la web, con sesión
 * de pasajero o como huésped—. Cuando la oficina carga un pasajero en el panel ya sabe lo que
 * está cargando: avisarse a sí misma llenaba la bandeja de reservas propias (Vale, 14-dic).
 */
export function avisoDeTercero(rolDeCreador?: string | null) {
  return !rolDeCreador || !(ROLES_DE_OFICINA as readonly string[]).includes(rolDeCreador);
}

/**
 * Filtro para la bandeja: deja pasar las consultas y tickets web y las reservas hechas por un
 * tercero; oculta las reservas cargadas por el personal de oficina, incluidas las que ya estaba
 * acumuladas de antes de este cambio (las filas siguen en la base, sólo no se muestran).
 */
export function avisosDeTerceros(): Prisma.BookingNoticeWhereInput {
  return {
    OR: [
      { reservationId: null },
      { reservation: { is: { OR: [{ createdByRole: null }, { createdByRole: { notIn: [...ROLES_DE_OFICINA] } }] } } }
    ]
  };
}
