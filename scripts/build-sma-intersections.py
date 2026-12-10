"""Regenerar con python (osmium) scripts/build-sma-intersections.py neuquen-latest.osm.pbf."""
from collections import defaultdict
import json
from pathlib import Path
import sys

import osmium


source = sys.argv[1]
target = Path(__file__).resolve().parents[1] / "src/lib/airport/data/sma-osm-intersections.json"
municipality = 3340828  # Municipio de San Martín de los Andes, incluidos los barrios fuera del casco.
roads = set("motorway trunk primary secondary tertiary residential living_street unclassified service".split())
# El acceso sin nombre cruza el límite de Cascada Chica (relación OSM 18569995).
# Se identifica la entrada sobre Perito Moreno, antes del portón, no el camino interior.
# Zonificación de Catastro: https://wpsmandes.neuquen.gob.ar/147-2/
entrances = {1352238599: "Acceso a Cascada Chica"}


def municipal_boundary():
    areas = osmium.FileProcessor(source).with_locations().with_areas()
    for area in areas.with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)):
        if not area.from_way() and area.orig_id() == municipality:
            if area.num_rings() != (1, 0):
                raise ValueError("Revisar el nuevo límite municipal antes de regenerar las esquinas")
            return [(n.lat, n.lon) for n in next(iter(area.outer_rings()))]
    raise ValueError("Falta el límite municipal de San Martín de los Andes")


def inside(lat, lon):
    crossings = sum(1 for (a, b), (c, d) in zip(boundary, boundary[1:])
                    if (a > lat) != (c > lat) and lon < b + (d - b) * (lat - a) / (c - a))
    return crossings % 2 == 1


boundary = municipal_boundary()
latitudes, longitudes = zip(*boundary)
south, north = min(latitudes), max(latitudes)
west, east = min(longitudes), max(longitudes)
names = defaultdict(set)
restricted = defaultdict(set)
points = {}
ways = osmium.FileProcessor(source).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
for way in ways.with_filter(osmium.filter.KeyFilter("highway")):
    tags = way.tags
    name = tags.get("name", "").strip() or entrances.get(way.id, "")
    if not name or name.lower() in ("sin nombre", "paseo sin nombre") or tags.get("area") == "yes":
        continue
    highway = tags["highway"].removesuffix("_link")
    if highway not in roads and highway not in ("pedestrian", "footway", "steps"):
        continue
    access = next((tags[k] for k in ("motor_vehicle", "vehicle", "access") if k in tags), "yes")
    if access == "no" or tags.get("service") in ("parking_aisle", "emergency_access"):
        continue
    # Un nodo común también detecta una calle que desemboca a mitad de otra.
    # Un puente sin conexión con la calle de abajo no comparte ese nodo.
    for node in way.nodes:
        if node.location.valid() and south <= node.lat <= north and west <= node.lon <= east:
            names[node.ref].add(name)
            if access == "private" or tags.get("service") == "driveway":
                restricted[node.ref].add(name)
            if highway in roads and access != "private" and tags.get("service") != "driveway":
                points[node.ref] = (node.lat, node.lon)

# Un paso peatonal o escalera con nombre sólo sirve si también llega una calle vehicular.
nodes = [dict(id=ref, point=point, streets=sorted(names[ref]),
              **(dict(restrictedStreets=sorted(restricted[ref])) if restricted[ref] else {})) for ref, point in sorted(points.items())
         if len(names[ref]) >= 2 and inside(*point)]
with osmium.io.Reader(source) as reader:
    updated = reader.header().get("osmosis_replication_timestamp")
data = dict(source="https://download.openstreetmap.fr/extracts/south-america/argentina/neuquen-latest.osm.pbf",
            attribution="© OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright",
            updated=updated, municipality=municipality, nodes=nodes)
target.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n")
print(f"{len(nodes)} cruces de calles con nombre")
