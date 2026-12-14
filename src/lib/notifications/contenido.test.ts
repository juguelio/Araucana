import { describe, expect, it } from "vitest";
import { cuandoEnArgentina, emailReservaConfirmada, parametrosWhatsApp, PLANTILLA_WHATSAPP_SUGERIDA, type ResumenDeReserva } from "./contenido";

const resumen: ResumenDeReserva = {
  nombre: "Lucía", codigoCorto: "AR7K2", link: "https://ejemplo.test/reservas/ARC-1", viaje: "Traslado al Aeropuerto Chapelco",
  cuando: "miércoles 10 de diciembre, 14:30", vuelo: "AR 1234", direccion: "Calle Inventada 123", lugares: 2, total: "$ 45.000",
  linkComprobante: "https://ejemplo.test/reservas/ARC-1/voucher"
};

describe("aviso de reserva confirmada", () => {
  it("escribe la fecha en hora de Argentina", () => {
    expect(cuandoEnArgentina(new Date("2026-12-10T17:30:00Z"))).toMatch(/10 de diciembre.*14:30/);
  });

  it("el email lleva los datos y escapa HTML", () => {
    const email = emailReservaConfirmada({ ...resumen, nombre: "<script>x</script>" });
    expect(email.asunto).toContain("AR7K2");
    expect(email.html).not.toContain("<script>x</script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.texto).toContain("AR 1234");
    expect(email.texto).toContain(resumen.linkComprobante);
  });

  it("los parámetros del WhatsApp son seis, sin saltos de línea", () => {
    const parametros = parametrosWhatsApp({ ...resumen, nombre: "Lucía\nPérez" });
    expect(parametros).toHaveLength(6);
    expect(parametros[0]).toBe("Lucía Pérez");
    expect(parametros[2]).toBe("Traslado al Aeropuerto Chapelco (vuelo AR 1234)");
    expect(parametros.every((p) => !/[\n\t]/.test(p))).toBe(true);
    for (let i = 1; i <= 6; i += 1) expect(PLANTILLA_WHATSAPP_SUGERIDA).toContain(`{{${i}}}`);
  });
});
