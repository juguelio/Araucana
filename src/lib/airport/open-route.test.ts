import { expect, it } from "vitest";
import { minimumDistanceOrder } from "./open-route";

it("cuenta el tramo hasta la terminal aunque así convenga ir primero al retiro más lejano", () => {
  const between = [[0, 1], [2, 0]];
  expect(minimumDistanceOrder([1, 2], between, [0, 0])).toEqual([0, 1]);
  expect(minimumDistanceOrder([1, 2], between, [1, 100])).toEqual([1, 0]);
});

it("desempata por la distancia hasta el último retiro, sin sacrificar el total", () => {
  const between = [[0, 1], [2, 0]];
  expect(minimumDistanceOrder([1, 2], between, [10, 12])).toEqual([0, 1]);
  expect(minimumDistanceOrder([1, 2], between, [10, 12.1])).toEqual([1, 0]);
});

it.each([3, 15])("respeta las manos y detecta cuando no se puede completar una hoja de %i paradas", n => {
  const indices = Array.from({ length: n }, (_, i) => i);
  const between = indices.map(i => indices.map(j => j <= i ? i - j : Infinity));
  const start = indices.map(i => n - i);
  const end = indices.map(i => i);
  expect(minimumDistanceOrder(start, between, end)).toEqual([...indices].reverse());
  expect(minimumDistanceOrder(start, between, end.map(() => Infinity))).toBeNull();
});
