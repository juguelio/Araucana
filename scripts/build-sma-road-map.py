"""Regenera la red vial local: python (con osmium) scripts/build-sma-road-map.py neuquen-latest.osm.pbf."""
import json
from pathlib import Path
import sys
import osmium

source = sys.argv[1]
target = Path(__file__).resolve().parents[1] / "src/lib/airport/data/sma-road-network.json"
roads = set("motorway motorway_link trunk trunk_link primary primary_link secondary secondary_link tertiary tertiary_link residential living_street unclassified service".split())
points, ids, segments, barriers = [], {}, [], set()
way_ids = set()

def inside(n):
    return n.location.valid() and -40.23 <= n.lat <= -40.025 and -71.47 <= n.lon <= -71.09

def index(n):
    if n.ref not in ids:
        ids[n.ref] = len(points)
        points.append([round(n.lat, 6), round(n.lon, 6)])
    return ids[n.ref]

def access(tags):
    return next((tags[k] for k in ("motor_vehicle", "vehicle", "access") if k in tags), "yes")

# Velocidades de planificación de una combi, en km/h. Se usan sólo para comparar caminos.
def planning_speed(tags):
    road = tags["highway"].removesuffix("_link")
    speeds = {"motorway": 80, "trunk": 70, "primary": 60, "secondary": 40, "tertiary": 30,
              "residential": 20, "unclassified": 25, "living_street": 10, "service": 12}
    speed = speeds[road]
    if tags["highway"].endswith("_link") or tags.get("junction") == "roundabout":
        speed = min(speed, 25)
    if tags.get("surface") in ("unpaved", "gravel", "ground", "dirt", "compacted", "sand"):
        speed = min(speed, 20)
    limit = tags.get("maxspeed", "")
    if limit.isascii() and limit.isdecimal() and int(limit) > 0:
        speed = min(speed, int(limit))
    return speed

for item in osmium.FileProcessor(source).with_locations():
    tags = item.tags
    if item.is_node() and inside(item):
        if tags.get("barrier") not in (None, "no", "cattle_grid", "entrance") or access(tags) in ("no", "private"):
            barriers.add(item.id)
    if not item.is_way() or tags.get("highway") not in roads or tags.get("area") == "yes":
        continue
    if access(tags) not in ("yes", "permissive", "designated") or any(tag.k.endswith(":conditional") for tag in tags):
        continue
    if tags.get("service") in ("driveway", "parking_aisle", "emergency_access"):
        continue
    oneway = tags.get("oneway:motor_vehicle", tags.get("oneway", "yes" if tags.get("junction") == "roundabout" or tags["highway"] == "motorway" else "no"))
    if oneway not in ("yes", "1", "true", "-1", "no", "0", "false"):
        continue
    speed = planning_speed(tags)
    nodes = list(item.nodes)
    for a, b in zip(nodes, nodes[1:]):
        if not inside(a) or not inside(b) or a.ref == b.ref or a.ref in barriers or b.ref in barriers:
            continue
        if oneway == "-1":
            a, b = b, a
        segments.append([index(a), index(b), int(oneway in ("no", "0", "false")), speed])
        way_ids.add(item.id)

# Evitar que una actualización ignore silenciosamente restricciones de giro nuevas.
for relation in osmium.FileProcessor(source, osmium.osm.RELATION):
    if relation.tags.get("type") == "restriction" and any(m.type == "w" and m.ref in way_ids for m in relation.members):
        raise ValueError(f"Revisar la restricción de giro OSM {relation.id} antes de actualizar el mapa")

data = {"source": "https://download.openstreetmap.fr/extracts/south-america/argentina/neuquen-latest.osm.pbf",
        "updated": osmium.io.Reader(source).header().get("osmosis_replication_timestamp"),
        "attribution": "© OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright",
        "points": points, "segments": segments}
target.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n")
print(f"{len(points)} nodos, {len(segments)} tramos")
