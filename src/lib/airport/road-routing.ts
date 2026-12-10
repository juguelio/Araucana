type Position = [number, number];
type Pin = { latitude: number; longitude: number };
type Edge = { from: number; to: number; meters: number; seconds: number };
export type RoadStop = { edge: number; fraction: number; point: Position; uncertain: boolean };
type Metric = "seconds" | "meters";

// Cola de prioridad para recorrer primero las calles con menor costo acumulado.
class RoadCostQueue {
  entries: [number, number][] = [];
  push(edge: number, cost: number) {
    let i = this.entries.length;
    this.entries.push([edge, cost]);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.entries[parent][1] <= cost) break;
      this.entries[i] = this.entries[parent];
      i = parent;
    }
    this.entries[i] = [edge, cost];
  }
  pop() {
    const first = this.entries[0];
    const last = this.entries.pop()!;
    if (!this.entries.length) return first;
    let i = 0;
    while (2 * i + 1 < this.entries.length) {
      let child = 2 * i + 1;
      if (child + 1 < this.entries.length && this.entries[child+1][1] < this.entries[child][1]) child++;
      if (last[1] <= this.entries[child][1]) break;
      this.entries[i] = this.entries[child];
      i = child;
    }
    this.entries[i] = last;
    return first;
  }
}

export function streetNetwork(points: number[][], segments: number[][]) {
  const edges: Edge[] = [];
  const outgoing = points.map(() => [] as number[]);
  const streets = segments.map(([from, to, both, speedKmh = 25]) => {
    const dx = (points[to][1] - points[from][1]) * 85000;
    const dy = (points[to][0] - points[from][0]) * 111000;
    const length = Math.hypot(dx, dy);
    const seconds = length * 3.6 / speedKmh;
    const forward = edges.length;
    outgoing[from].push(edges.push({ from, to, meters: length, seconds }) - 1);
    if (both) outgoing[to].push(edges.push({ from: to, to: from, meters: length, seconds }) - 1);
    return { from, to, dx, dy, length, forward, both };
  });

  function snap(pin: Pin, maxDistance = 75): RoadStop | null {
    let best = maxDistance;
    let stop: RoadStop | null = null;
    for (const { from, to, dx, dy, length, forward, both } of streets) {
      if (!length) continue;
      const [lat, lon] = points[from];
      const x = (pin.longitude - lon) * 85000, y = (pin.latitude - lat) * 111000;
      const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (length * length)));
      const distance = Math.hypot(x - t * dx, y - t * dy);
      if (distance >= best) continue;
      best = distance;
      const side = (dx * y - dy * x) / length;
      const reverse = both && side > 0;
      stop = { edge: reverse ? forward + 1 : forward, fraction: reverse ? 1 - t : t,
        point: [lat + t * (points[to][0] - lat), lon + t * (points[to][1] - lon)],
        uncertain: Math.abs(side) < 1.5 || (!both && side > 0) || t === 0 || t === 1 };
    }
    return stop;
  }

  // La matriz hace una sola búsqueda por origen. El costo elige el camino y los metros
  // miden ese mismo trazado, incluso en los accesos donde se prefiere la ruta principal.
  function search(start: RoadStop, candidates: RoadStop[], metric: Metric, nearestOnly: boolean) {
    const targets = new Map<number, number[]>();
    const results = candidates.map(() => ({ cost: Infinity, meters: Infinity, last: -1 }));
    let chosen = -1;
    let remaining = candidates.length;
    let limit = Infinity;
    function reach(index: number, cost: number, meters: number, last: number) {
      if (cost >= results[index].cost) return;
      if (!Number.isFinite(results[index].cost)) remaining--;
      results[index] = { cost, meters, last };
      if (chosen === -1 || cost < results[chosen].cost) chosen = index;
      if (nearestOnly) limit = results[chosen].cost;
      else if (remaining === 0 && !Number.isFinite(limit)) limit = Math.max(...results.map(r => r.cost));
    }
    candidates.forEach((stop, i) => {
      const indices = targets.get(stop.edge) ?? [];
      indices.push(i);
      targets.set(stop.edge, indices);
      if (stop.edge === start.edge && stop.fraction >= start.fraction) {
        const fraction = stop.fraction - start.fraction;
        reach(i, fraction * edges[start.edge][metric], fraction * edges[start.edge].meters, -1);
      }
    });
    const costs = new Float64Array(edges.length).fill(Infinity);
    const meters = new Float64Array(edges.length);
    const parent = new Int32Array(edges.length).fill(-1);
    const queue = new RoadCostQueue();
    costs[start.edge] = (1 - start.fraction) * edges[start.edge][metric];
    meters[start.edge] = (1 - start.fraction) * edges[start.edge].meters;
    queue.push(start.edge, costs[start.edge]);
    while (queue.entries.length) {
      const [id, cost] = queue.pop();
      if (cost >= limit) break;
      if (cost !== costs[id]) continue;
      for (const next of outgoing[edges[id].to]) {
        const edge = edges[next];
        if (edge.to === edges[id].from && outgoing[edge.from].length > 1) continue;
        for (const i of targets.get(next) ?? []) {
          const fraction = candidates[i].fraction;
          reach(i, cost + fraction * edge[metric], meters[id] + fraction * edge.meters, id);
        }
        const total = cost + edge[metric];
        if (total >= costs[next] || total >= limit) continue;
        costs[next] = total;
        meters[next] = meters[id] + edge.meters;
        parent[next] = id;
        queue.push(next, total);
      }
    }
    return { chosen, results, parent };
  }

  function distances(start: RoadStop, candidates: RoadStop[], metric: Metric) {
    return search(start, candidates, metric, false).results.map(result => result.meters);
  }

  function nearest(start: RoadStop, candidates: RoadStop[], metric: Metric = "seconds") {
    const { chosen, results, parent } = search(start, candidates, metric, true);
    if (chosen < 0) return null;
    const via: Position[] = [];
    for (let edge = results[chosen].last; edge !== -1; edge = parent[edge]) {
      const [lat, lon] = points[edges[edge].to];
      via.push([lat, lon]);
    }
    return { index: chosen, path: [...via.reverse(), candidates[chosen].point] };
  }
  return { snap, nearest, distances };
}
