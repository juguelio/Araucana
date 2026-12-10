import { describe, expect, it } from "vitest";
import { regionalBases } from "@/lib/operations/route-map-places";
import { emptyLeg, type Leg } from "./data";
import { distanciaDelViaje, kilometros } from "./distancia";
import { distanciaLocal } from "./distancia-local";

const ida = { ...emptyLeg, origin: "SMA", destination: "Neuquén" };
const vuelta = { ...emptyLeg, origin: "NQN", destination: "San Martín de los Andes" };
const parada = (name: string) => ({ name, date: "", amount: "" });

function porRuta(...legs: Leg[]) {
  const distancia = distanciaDelViaje(legs, distanciaLocal);
  if (distancia.tipo !== "ruta") throw new Error(`Se esperaba una ruta, se obtuvo ${distancia.tipo}`);
  return distancia.metros;
}

describe("kilómetros para cotizar un viaje especial", () => {
  it("usa la distancia vial en cada sentido y sólo suma la vuelta si se carga", () => {
    expect(porRuta(ida)).toBeGreaterThan(370_000);
    expect(porRuta(ida)).toBeLessThan(410_000);
    expect(porRuta(vuelta)).not.toBe(porRuta(ida));
    expect(porRuta(ida, vuelta)).toBe(porRuta(ida) + porRuta(vuelta));
    expect(porRuta({ ...ida, destination: "SMA", points: [parada("Neuquén")] })).toBe(porRuta(ida, vuelta));
  });

  it("incluye los puntos intermedios en el orden escrito, también en itinerarios anteriores", () => {
    const porTraful = { ...ida, points: [parada("Falkner"), parada("Villa Traful")] };
    expect(porRuta(porTraful)).toBe(porRuta({ ...ida, destination: "Falkner" },
      { ...ida, origin: "Falkner", destination: "Traful" }, { ...ida, origin: "Traful" }));
    expect(porRuta(porTraful)).toBe(porRuta({ ...ida, stops: "Falkner\r\nTraful" }));
    expect(porRuta(porTraful)).not.toBe(porRuta({ ...ida, points: [...porTraful.points].reverse() }));
    expect(porRuta({ ...ida, stops: "Traful", points: [] })).toBe(porRuta(ida));
  });

  it("no agrega traslados entre recorridos independientes ni duplica paradas", () => {
    const segundo = { ...ida, origin: "Bariloche", destination: "El Bolsón", included: true };
    expect(porRuta(ida, segundo)).toBe(porRuta(ida) + porRuta(segundo));
    expect(porRuta({ ...ida, points: [parada("SMA"), parada("NQN")] })).toBe(porRuta(ida));
    expect(distanciaDelViaje([{ ...ida, destination: "San Martín" }]).tipo).toBe("pendiente");
  });

  it("omite el total si falta ubicar un extremo o una parada, aunque los otros recorridos estén completos", () => {
    expect(distanciaDelViaje([emptyLeg])).toMatchObject({ tipo: "pendiente", mensaje: expect.stringContaining("origen") });
    expect(distanciaDelViaje([{ ...ida, destination: "" }]).tipo).toBe("pendiente");
    expect(distanciaDelViaje([{ ...ida, destinationPoint: [-38, -200] }]).tipo).toBe("pendiente");
    expect(distanciaDelViaje([ida, { ...vuelta, points: [parada("Estancia sin ubicar")] }])).toMatchObject({
      tipo: "pendiente", mensaje: expect.stringContaining("punto intermedio 1 del recorrido 2")
    });
    expect(distanciaDelViaje([{ ...ida, points: [parada("")] }]).tipo).toBe("pendiente");
  });

  it("toma la ubicación elegida antes que la localidad y conecta el alojamiento con la ruta en ambos sentidos", () => {
    const hotel: Leg = { ...ida, originPoint: [-40.1509743, -71.3353727], destination: "Villa Traful" };
    expect(distanciaDelViaje([hotel]).tipo).toBe("calculando");
    expect(porRuta(hotel)).not.toBe(porRuta({ ...hotel, originPoint: null }));
    expect(porRuta(hotel)).toBeGreaterThan(100_000);
    expect(porRuta({ ...hotel, origin: "Villa Traful", originPoint: null, destination: "Hotel", destinationPoint: hotel.originPoint })).toBeGreaterThan(100_000);
    expect(porRuta({ ...hotel, destination: "SMA" })).toBeLessThan(5_000);
    expect(distanciaDelViaje([hotel], null).tipo).toBe("recta");
  });

  it("si no hay camino completo, distingue la línea recta y ofrece el recorrido con todas las paradas", () => {
    const leg: Leg = { ...ida, originPoint: [0, 0], destinationPoint: [0, 2],
      points: [{ ...parada("Hotel"), point: [0, 1] }] };
    const resultado = distanciaDelViaje([leg]);
    if (resultado.tipo !== "recta") throw new Error("Faltó identificar la estimación en línea recta");
    expect(kilometros(resultado.metros)).toBe("222,4 km");
    const params = new URL(resultado.mapa!).searchParams;
    expect(params.get("origin")).toBe("0,0");
    expect(params.get("waypoints")).toBe("0,1");
    expect(params.get("destination")).toBe("0,2");
    expect(distanciaDelViaje([ida, leg])).toMatchObject({ tipo: "recta", mapa: undefined });
  });

  it("distingue el pueblo, el acceso a la represa y el mirador al cotizar por ruta", () => {
    const tramo = (origin: string, destination: string) => porRuta({ ...ida, origin, destination });
    const pueblo = "Piedra del Águila", represa = "La represa", mirador = "Mirador Hidroeléctrica PDA";
    expect(tramo("SMA", pueblo)).toBeLessThan(tramo("SMA", mirador));
    expect(tramo("SMA", mirador)).toBeLessThan(tramo("SMA", represa));
    expect(tramo(represa, mirador)).toBeGreaterThan(0);
    expect(tramo(pueblo, "SMA")).not.toBe(tramo("SMA", pueblo));
    expect(porRuta({ ...ida, destination: mirador, points: [parada(pueblo)] }))
      .toBe(tramo("SMA", pueblo) + tramo(pueblo, mirador));
  });

  it("cubre todas las bases del buscador y muestra kilómetros con coma decimal", () => {
    for (const { name } of regionalBases) {
      if (name !== "San Martín de los Andes") expect(porRuta({ ...ida, destination: name })).toBeGreaterThan(0);
    }
    expect(kilometros(102_000)).toBe("102 km");
    expect(kilometros(1250)).toBe("1,3 km");
    expect(kilometros(7)).toBe("Menos de 0,1 km");
  });
});
