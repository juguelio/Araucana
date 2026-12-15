/**
 * Camino abierto con origen y destino fijos. Las distancias pueden ser distintas en cada
 * sentido por las manos de las calles. Infinity indica que ese tramo no está habilitado.
 */
export function minimumDistanceOrder(fromStart: number[], between: number[][], toEnd: number[]): number[] | null {
  const n = fromStart.length;
  if (!n) return [];

  // En un empate hasta la terminal, preferir terminar los retiros antes.
  // A igual total, el tramo final más largo implica menos metros hasta la última puerta.
  // Tolerar sólo el redondeo de las sumas de distancias (menos de un milímetro).
  function better(total: number, last: number, best: number, previousLast: number) {
    if (!Number.isFinite(total)) return false;
    if (Math.abs(total - best) < 0.001) return toEnd[last] > toEnd[previousLast];
    return total < best;
  }

  if (n <= 12) {
    // Held–Karp: menor distancia hasta cada última parada para cada conjunto visitado.
    const states = 1 << n;
    const costs = new Float64Array(states * n).fill(Infinity);
    const previous = new Int16Array(states * n).fill(-1);
    for (let i = 0; i < n; i++) costs[(1 << i) * n + i] = fromStart[i];
    for (let mask = 1; mask < states; mask++) {
      for (let last = 0; last < n; last++) {
        const cost = costs[mask * n + last];
        if (!Number.isFinite(cost)) continue;
        for (let next = 0; next < n; next++) {
          if (mask & (1 << next)) continue;
          const index = (mask | (1 << next)) * n + next;
          const candidate = cost + between[last][next];
          if (candidate < costs[index]) {
            costs[index] = candidate;
            previous[index] = last;
          }
        }
      }
    }
    let mask = states - 1;
    let last = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const total = costs[mask * n + i] + toEnd[i];
      if (better(total, i, best, last)) {
        best = total;
        last = i;
      }
    }
    if (last === -1) return null;
    const order: number[] = [];
    while (last >= 0) {
      order.push(last);
      const prior = previous[mask * n + last];
      mask ^= 1 << last;
      last = prior;
    }
    return order.reverse();
  }

  const indices = fromStart.map((_, i) => i);
  function greedy(backwards: boolean) {
    const pending = [...indices];
    const order: number[] = [];
    let distances = backwards ? toEnd : fromStart;
    while (pending.length) {
      const next = pending.reduce((a, b) => distances[b] < distances[a] ? b : a);
      pending.splice(pending.indexOf(next), 1);
      order.push(next);
      distances = backwards ? between.map(row => row[next]) : between[next];
    }
    return backwards ? order.reverse() : order;
  }
  const length = (route: number[]) => fromStart[route[0]] + toEnd[route[n - 1]]
    + route.slice(1).reduce((sum, next, i) => sum + between[route[i]][next], 0);

  function improve(route: number[]) {
    // 2-opt dirigido: invertir un tramo cambia también el costo de sus calles interiores.
    for (let pass = 0; pass < 40; pass++) {
      let saving = 0.01, first = -1, last = -1;
      for (let i = 0; i < n - 1; i++) {
        let reversedExtra = 0;
        for (let j = i + 1; j < n; j++) {
          reversedExtra += between[route[j]][route[j - 1]] - between[route[j - 1]][route[j]];
          if (!Number.isFinite(reversedExtra)) break;
          const entry = i === 0 ? fromStart : between[route[i - 1]];
          const exitBefore = j === n - 1 ? toEnd[route[j]] : between[route[j]][route[j + 1]];
          const exitAfter = j === n - 1 ? toEnd[route[i]] : between[route[i]][route[j + 1]];
          const gain = entry[route[i]] + exitBefore - entry[route[j]] - exitAfter - reversedExtra;
          if (gain > saving) {
            saving = gain;
            first = i;
            last = j;
          }
        }
      }
      if (first === -1) break;
      route.splice(first, last - first + 1, ...route.slice(first, last + 1).reverse());
    }
    return route;
  }

  // Si sólo se puede ir de A a B, cualquier recorrido viable debe visitar A primero.
  const feasible = [...indices].sort((a, b) => {
    const forward = Number.isFinite(between[a][b]);
    const reverse = Number.isFinite(between[b][a]);
    if (forward === reverse) return 0;
    return forward ? -1 : 1;
  });
  let best: number[] | null = null;
  let bestLength = Infinity;
  for (const route of [feasible, greedy(false), greedy(true)]) {
    if (!Number.isFinite(length(route))) continue;
    improve(route);
    const total = length(route);
    if (better(total, route[n - 1], bestLength, best?.[n - 1] ?? -1)) {
      best = route;
      bestLength = total;
    }
  }
  return best;
}
