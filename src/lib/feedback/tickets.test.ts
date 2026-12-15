import { describe, expect, it } from "vitest";
import { permissions, inbox } from "./tickets";

const author = { id: "a", role: "SECRETARY" } as const;
const admin = { id: "b", role: "ADMIN" } as const;
const manager = { id: "c", role: "SUPERADMIN" } as const;
const ticket = { authorId: author.id, developerId: admin.id };

describe("Responsabilidades de los tickets", () => {
  it("sólo permite resolver al administrador asignado, incluso al reabrir", () => {
    for (const status of ["IN_REVIEW", "REOPENED"] as const) {
      const t = { ...ticket, status };
      expect(permissions(t, author)).toMatchObject({ assign: false, resolve: false, dismiss: false });
      expect(permissions(t, admin).resolve).toBe(true);
      expect(permissions(t, manager)).toMatchObject({ assign: true, resolve: false, validate: false });
    }
  });

  it("reserva la validación al creador y bloquea cambios de contenido", () => {
    const t = { ...ticket, status: "VALIDATION" } as const;
    expect(permissions(t, author)).toMatchObject({ validate: true, edit: false });
    for (const actor of [admin, manager]) expect(Object.values(permissions(t, actor))).not.toContain(true);
    expect(inbox(author)).toEqual({ status: "VALIDATION", authorId: author.id });
  });

  it("impide saltar de nuevo a resuelto y conserva el cierre", () => {
    expect(permissions({ ...ticket, status: "NEW" }, admin).resolve).toBe(false);
    for (const status of ["APPROVED","DISMISSED"] as const) {
      for (const actor of [author, admin, manager]) {
        expect(Object.values(permissions({ ...ticket, status }, actor))).not.toContain(true);
      }
    }
  });
});
