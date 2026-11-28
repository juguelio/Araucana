import { describe, expect, it } from "vitest";
import { findPassengerMatches } from "./passenger-matches";

const empty = { id: "a", crmProfileId: null, firstName: "", lastName: "", email: "", phone: "", documentType: "DNI", documentId: "" };

describe("coincidencias de fichas del CRM", () => {
  it("compara nombre completo, formato de DNI y variantes del teléfono argentino", () => {
    const a = { ...empty, firstName: "María José", lastName: "Del Río", documentId: "12.345.678", phone: "+54 9 294 411 2345" };
    const b = { ...a, id: "b", firstName: " MARIA  JOSE ", lastName: "del rio", documentId: "12345678", phone: "542944112345" };
    expect(findPassengerMatches([a, b]).map(g => g.reason)).toEqual(["DNI", "Nombre y apellido", "Teléfono"]);
  });

  it("no une coincidencias indirectas ni acepta identificadores vacíos o de otro tipo", () => {
    const a = { ...empty, phone: "443-2222", documentId: "00000000" };
    const b = { ...empty, id: "b", phone: "4432222", documentId: "12345678" };
    const c = { ...empty, id: "c", documentId: "12.345.678" };
    const d = { ...empty, id: "d", documentType: "Pasaporte", documentId: "12345678" };
    expect(findPassengerMatches([a, b, c, d, { ...empty, id: "e", documentId: "00000000" }])
      .map(g => g.candidates.map(p => p.id))).toEqual([["b", "c"], ["a", "b"]]);
  });

  it("una coincidencia histórica identifica el perfil y no vuelve a proponer dos fichas ya unificadas", () => {
    const alias = { ...empty, id: "b", crmProfileId: "a", documentId: "12345678" };
    const future = { ...empty, id: "c", documentId: alias.documentId };
    expect(findPassengerMatches([empty, alias])).toEqual([]);
    const [group] = findPassengerMatches([alias, future, empty]);
    expect(group.candidates.map(c => [c.id, c.records])).toEqual([["a", 2], ["c", 1]]);
  });
});
