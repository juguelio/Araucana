type Position = [number, number];
type Pin = { latitude: number; longitude: number };
type Edge = { from: number; to: number; meters: number; seconds: number };
type Stop = { edge: number; fraction: number; point: Position; uncertain: boolean };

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

  function snap(pin: Pin): Stop | null {
    let best = 75;
    let stop: Stop | null = null;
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

  function nearest(start: Stop, candidates: Stop[], metric: "seconds" | "meters" = "seconds") {
    const targets = new Map<number, number[]>();
    let best = Infinity, chosen = -1, last = -1;
    candidates.forEach((stop, i) => {
      const indices = targets.get(stop.edge) ?? [];
      indices.push(i);
      targets.set(stop.edge, indices);
      if (stop.edge === start.edge && stop.fraction >= start.fraction) {
        const cost = (stop.fraction - start.fraction) * edges[start.edge][metric];
        if (cost < best) { best = cost; chosen = i; }
      }
    });
    const costs = new Float64Array(edges.length).fill(Infinity);
    const parent = new Int32Array(edges.length).fill(-1);
    const queue = new RoadCostQueue();
    costs[start.edge] = (1 - start.fraction) * edges[start.edge][metric];
    queue.push(start.edge, costs[start.edge]);
    while (queue.entries.length) {
      const [id, cost] = queue.pop();
      if (cost >= best) break;
      if (cost !== costs[id]) continue;
      for (const next of outgoing[edges[id].to]) {
        const edge = edges[next];
        if (edge.to === edges[id].from && outgoing[edge.from].length > 1) continue;
        for (const i of targets.get(next) ?? []) {
          const total = cost + candidates[i].fraction * edge[metric];
          if (total < best) { best = total; chosen = i; last = id; }
        }
        const total = cost + edge[metric];
        if (total >= costs[next] || total >= best) continue;
        costs[next] = total;
        parent[next] = id;
        queue.push(next, total);
      }
    }
    if (chosen < 0) return null;
    const via: Position[] = [];
    for (let edge = last; edge !== -1; edge = parent[edge]) {
      const [lat, lon] = points[edges[edge].to];
      via.push([lat, lon]);
    }
    return { index: chosen, path: [...via.reverse(), candidates[chosen].point] };
  }
  return { snap, nearest };
}
