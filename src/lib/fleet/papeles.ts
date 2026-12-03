import type { ChoferOpcion } from "@/components/asignar-flota/selector-nave-chofer";

/**
 * Pasa los papeles del chofer desde el registro (Prisma) a la opción que consume el selector.
 * Existe para no repetir el mapeo en cada pantalla que asigna choferes (#505): el aviso tiene que
 * salir en todas, no sólo en la que se acordó primero.
 */
export type ChoferConPerfil = {
  id: string;
  name: string | null;
  email: string;
  driverProfile?: {
    licenseCategory?: string | null;
    licenseExpiresAt?: Date | string | null;
    criminalRecordExpiresAt?: Date | string | null;
  } | null;
};

export function papelesDeChofer(chofer: ChoferConPerfil): Pick<ChoferOpcion, "licenseCategory" | "licenseExpiresAt" | "criminalRecordExpiresAt"> {
  return {
    licenseCategory: chofer.driverProfile?.licenseCategory ?? null,
    licenseExpiresAt: chofer.driverProfile?.licenseExpiresAt ?? null,
    criminalRecordExpiresAt: chofer.driverProfile?.criminalRecordExpiresAt ?? null
  };
}
