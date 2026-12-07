import { describe, expect, it } from "vitest";
import { getDefaultPathForRole, isAccountingRole, isAdminRole, roleCanAccess, toPublicRole } from "./roles";

describe("rol contador", () => {
  it("entra directo a Contabilidad, no al panel", () => {
    expect(getDefaultPathForRole("ACCOUNTANT")).toBe("/admin/contabilidad");
  });

  it("ve la contabilidad pero no es administrador", () => {
    expect(isAccountingRole("ACCOUNTANT")).toBe(true);
    expect(isAccountingRole("ADMIN")).toBe(true);
    expect(isAccountingRole("SUPERADMIN")).toBe(true);
    expect(isAccountingRole("SECRETARY")).toBe(false);
    expect(isAccountingRole("DRIVER")).toBe(false);
    expect(isAdminRole("ACCOUNTANT")).toBe(false);
  });

  it("sólo pasa por las pantallas que lo nombran: no entra a una guardia de ADMIN", () => {
    expect(roleCanAccess("ACCOUNTANT", ["ADMIN", "ACCOUNTANT"])).toBe(true);
    expect(roleCanAccess("ACCOUNTANT", ["ADMIN"])).toBe(false);
    expect(roleCanAccess("ACCOUNTANT", ["ADMIN", "SECRETARY"])).toBe(false);
    // El super administrador sigue entrando a todo lo que entra un administrador.
    expect(roleCanAccess("SUPERADMIN", ["ADMIN", "ACCOUNTANT"])).toBe(true);
  });

  it("se reconoce como rol válido y no cae en USER", () => {
    expect(toPublicRole("ACCOUNTANT")).toBe("ACCOUNTANT");
  });
});
