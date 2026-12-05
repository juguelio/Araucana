import { describe, expect, it } from "vitest";
import { DESPUES_DE_SUBIR, pasosDePago } from "./instrucciones-de-pago";

describe("Pasos para pagar por transferencia", () => {
  it("dice el monto, la referencia y qué subir, en ese orden", () => {
    const pasos = pasosDePago({ total: "$ 45.000", codigo: "AR-7K2Q", conAlias: true });
    expect(pasos.map((p) => p.titulo)).toEqual(["Transferí $ 45.000", "En el concepto, poné AR-7K2Q", "Subí el comprobante acá abajo"]);
    expect(pasos[0].detalle).toContain("con el alias es más rápido");
  });

  it("no menciona el alias si la cuenta no tiene", () => {
    expect(pasosDePago({ total: "$ 1", codigo: "X", conAlias: false })[0].detalle).not.toContain("alias");
  });

  it("explica qué pasa después y que no hace falta mandarlo por WhatsApp", () => {
    expect(DESPUES_DE_SUBIR).toContain("«Pagado»");
    expect(DESPUES_DE_SUBIR).toContain("No hace falta mandar el comprobante por WhatsApp");
  });
});
