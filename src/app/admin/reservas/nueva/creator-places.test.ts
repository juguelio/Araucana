import { describe, expect, it } from "vitest";
import { suggestMunicipalLodgings } from "@/lib/airport/lodging-catalogue";
import { airport, creatorHref, farePlace, fromSuggestion, pickupPlace, readCreatorPlace, routePlace, serviceKey, sma } from "./creator-places";

describe("lugares del creador de reservas", () => {
  it("un alojamiento identifica un retiro y también la localidad del tramo", () => {
    const places = [{ nombre: "San Martin de los Andes", salidas: 3 }];
    const hotel = fromSuggestion(suggestMunicipalLodgings("Cab Lugar del sol")[0], places);
    expect(hotel).toMatchObject({ kind: "lodging", lodgingId: "local-lugar-del-sol", locality: sma });
    expect(farePlace(hotel, places)).toBe("San Martin de los Andes");
    expect(farePlace(hotel, [{ nombre: "SMA", salidas: 1 }])).toBe("SMA");
    expect(pickupPlace(hotel)).toMatchObject({ label: expect.stringContaining("Antu Hue 401"), point: hotel.point });
    expect(farePlace(hotel, [{ nombre: "Villa Traful", salidas: 1 }])).toBeUndefined();
  });

  it("distingue el aeropuerto de la parada de la ruta", () => {
    expect(routePlace("CPC")).toEqual(airport);
    expect(routePlace("Acceso Chapelco").kind).toBe("stop");
    expect(pickupPlace(routePlace(sma))).toBeUndefined();
  });

  it("cambia de servicio y conserva el lugar, el día y la agencia", () => {
    const params = new URLSearchParams({ date: "2026-12-14", agencia: "Prueba", vuelo: "vuelo-viejo", tramos: "ida-y-vuelta" });
    const url = new URL(creatorHref(params, { from: airport }, "especial"), "http://localhost");
    expect(serviceKey(url.searchParams.get("servicio")!)).toBe("especial");
    expect(readCreatorPlace(url.searchParams.get("origenLugar")!)).toEqual(airport);
    expect(url.searchParams.get("date")).toBe("2026-12-14");
    expect(url.searchParams.get("agencia")).toBe("Prueba");
    expect(url.searchParams.has("vuelo")).toBe(false);
    expect(url.searchParams.has("tramos")).toBe(false);
    expect(params.get("vuelo")).toBe("vuelo-viejo");
  });

  it("descarta una ubicación incompleta o un marcador fuera del mapa", () => {
    expect(readCreatorPlace("null")).toBeUndefined();
    expect(readCreatorPlace(JSON.stringify({ ...airport, point: [400, 0] }))).toBeUndefined();
    expect(readCreatorPlace("{")).toBeUndefined();
  });
});
