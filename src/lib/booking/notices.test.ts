import { describe, expect, it } from "vitest";
import { appRoles, isOfficeRole } from "@/lib/auth/roles";
import { avisoDeTercero, avisosDeTerceros, ROLES_DE_OFICINA } from "./notices";

describe("avisos de nuevas reservas", () => {
  it("avisa lo que entra de la web, con sesión de pasajero o como huésped", () => {
    expect(avisoDeTercero(null)).toBe(true);
    expect(avisoDeTercero(undefined)).toBe(true);
    expect(avisoDeTercero("GUEST")).toBe(true);
    expect(avisoDeTercero("USER")).toBe(true);
  });

  it("no avisa lo que la oficina carga en el panel", () => {
    for (const rol of ["ADMIN", "SUPERADMIN", "SECRETARY"]) {
      expect(avisoDeTercero(rol)).toBe(false);
    }
  });

  it("los roles ocultos son exactamente los de la oficina", () => {
    expect([...ROLES_DE_OFICINA]).toEqual(appRoles.filter(isOfficeRole));
  });

  it("el filtro de la bandeja deja pasar lo que no es reserva y las reservas de terceros", () => {
    expect(avisosDeTerceros()).toEqual({
      OR: [
        { reservationId: null },
        { reservation: { is: { OR: [{ createdByRole: null }, { createdByRole: { notIn: [...ROLES_DE_OFICINA] } }] } } }
      ]
    });
  });
});
