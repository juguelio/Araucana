import { describe, expect, it } from "vitest";
import { leerNotasDelPedido, paradasDelViaje } from "./pedido-web";

const ida = {
  origin: "Calle de prueba 123, San Martín de los Andes", originPoint: [-40.157, -71.353] as [number, number],
  destination: "Bariloche", destinationPoint: null, points: [] as { name: string; point: [number, number] | null; date: string; amount: string }[]
};
describe("leerNotasDelPedido y paradasDelViaje (ficha del panel)", () => {
  it("separa código, recepción, email, observaciones y lo que agregó la oficina", () => {
    const notas = "Pedido web PED-4D3E2F · recibido 2026-12-08 12:00 · importe a cotizar.\nEmail: pasajera@prueba.test\nObservaciones del pasajero: Llevamos esquíes\ny una silla de bebé";
    expect(leerNotasDelPedido(notas)).toEqual({ codigo: "PED-4D3E2F", recibido: "2026-12-08 12:00", email: "pasajera@prueba.test",
      observaciones: "Llevamos esquíes\ny una silla de bebé", resto: "" });
    expect(leerNotasDelPedido("Pedido web PED-00ABCD · recibido 2026-12-08 12:00 · importe a cotizar.\nOficina: cotizado $")?.resto).toBe("Oficina: cotizado $");
    expect(leerNotasDelPedido("Viaje de la escuela")).toBeNull();
  });
  it("numera origen, puntos y destino de cada tramo sin repetir el lugar donde empieza la vuelta", () => {
    const vuelta = { ...ida, origin: "Bariloche", originPoint: null, destination: ida.origin, destinationPoint: ida.originPoint, points: [] };
    const paradas = paradasDelViaje([
      { ...ida, stops: "", points: [{ name: "Villa La Angostura", point: [-40.76, -71.64], date: "", amount: "" }] },
      { ...vuelta, stops: "" }
    ]);
    expect(paradas.map((p) => [p.numero, p.nombre, p.tipo, p.tramo])).toEqual([
      [1, ida.origin, "inicio", 1], [2, "Villa La Angostura", "parada", 1], [3, "Bariloche", "destino", 1], [4, ida.origin, "destino", 2]
    ]);
    expect(paradas[0].punto).toEqual(ida.originPoint);
    expect(paradas[2].punto).toBeNull();
  });
});
