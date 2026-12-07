"""Build numbered street ranges from a Neuquén OSM extract (requires osmium)."""
import json
import math
from pathlib import Path
import re
import sys
import unicodedata

import osmium

folder = Path(__file__).resolve().parents[1] / "src/lib/airport/data"
roads = json.loads((folder / "sma-street-lines.json").read_text())["roads"]


def key(name):
    plain = unicodedata.normalize("NFD", name.lower()).encode("ascii", "ignore").decode()
    return " ".join(re.findall("[a-z0-9]+", plain.replace("avenida", "av")))


def near_street(point, street):
    for line in roads[street]:
        for i in range(0, len(line) - 2, 2):
            a, b, c, d = line[i:i + 4]
            x, y = (a - point[0]) * 111200, (b - point[1]) * 85000
            dx, dy = (c - a) * 111200, (d - b) * 85000
            length = dx * dx + dy * dy
            t = max(0, min(1, -(x * dx + y * dy) / length)) if length else 0
            if math.hypot(x + t * dx, y + t * dy) <= 32:
                return True
    return False


names = {key(name): name for name in roads}
addresses = {}
ranges = {}
for item in osmium.FileProcessor(sys.argv[1]).with_locations():
    if item.is_node() and -40.175 < item.lat < -40.14 and -71.37 < item.lon < -71.31:
        street = names.get(key(item.tags.get("addr:street", "")))
        number = item.tags.get("addr:housenumber", "")
        if street and number.isascii() and number.isdigit():
            addresses[item.id] = (street, int(number))
    if not item.is_way() or item.tags.get("addr:interpolation") not in ("odd", "even", "all"):
        continue
    nodes = list(item.nodes)
    start, end = addresses.get(nodes[0].ref), addresses.get(nodes[-1].ref)
    if not start or not end or start[0] != end[0]:
        continue
    name, first = start
    last = end[1]
    if first > last:
        first, last = last, first
        nodes.reverse()
    side = item.tags["addr:interpolation"]
    if first == last or (side != "all" and any(n % 2 != int(side == "odd") for n in (first, last))):
        continue
    points = [[round(n.lat, 7), round(n.lon, 7)] for n in nodes]
    # A mislabeled interpolation way can be a whole street away from its namesake.
    distances = [0.]
    for a, b in zip(points, points[1:]):
        distances.append(distances[-1] + math.hypot((b[0] - a[0]) * 111200, (b[1] - a[1]) * 85000))
    if not distances[-1]:
        continue
    # Clip long ways where the local street changes name. Keep the numbering of the
    # full way so removing its tail does not shift every house toward the beginning.
    start_index = None
    for i in range(len(points) + 1):
        if i < len(points) and near_street(points[i], name):
            if start_index is None:
                start_index = i
            continue
        if start_index is not None and i - start_index >= 2:
            low = first + (last - first) * distances[start_index] / distances[-1]
            high = first + (last - first) * distances[i - 1] / distances[-1]
            ranges.setdefault(name, []).append(dict(first=round(low, 4), last=round(high, 4), side=side,
                                                     way=item.id, points=points[start_index:i]))
        start_index = None

with osmium.io.Reader(sys.argv[1]) as reader:
    updated = reader.header().get("osmosis_replication_timestamp")
data = dict(source="https://download.openstreetmap.fr/extracts/south-america/argentina/neuquen-latest.osm.pbf",
            attribution="© OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright",
            updated=updated, streets={k: sorted(v, key=lambda row: row["first"]) for k, v in sorted(ranges.items())})
(folder / "sma-address-ranges.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
