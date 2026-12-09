"""Catálogo público local. Uso: python (osmium) scripts/build-sma-place-catalogue.py neuquen.osm.pbf."""
from collections import defaultdict
import json
from pathlib import Path
import re
import sys

import osmium

source = sys.argv[1]
target = Path(__file__).resolve().parents[1] / "src/lib/airport/data/sma-places.json"
municipality = 3340828
boundary = None
for area in osmium.FileProcessor(source).with_locations().with_areas().with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)):
    if not area.from_way() and area.orig_id() == municipality:
        if area.num_rings() != (1, 0):
            raise ValueError("Revisar el límite municipal antes de regenerar")
        boundary = [(n.lat, n.lon) for n in next(iter(area.outer_rings()))]
        break
if not boundary:
    raise ValueError("Falta el límite municipal")
south, north = min(p[0] for p in boundary), max(p[0] for p in boundary)
west, east = min(p[1] for p in boundary), max(p[1] for p in boundary)


def inside(lat, lon):
    return south <= lat <= north and west <= lon <= east and sum(
        1 for (a, b), (c, d) in zip(boundary, boundary[1:])
        if (a > lat) != (c > lat) and lon < b + (d - b) * (lat - a) / (c - a)
    ) % 2 == 1


roads = set("motorway trunk primary secondary tertiary residential living_street unclassified service pedestrian footway steps".split())
streets = defaultdict(list)
addresses, places, interpolation_nodes = [], [], set()
for obj in osmium.FileProcessor(source).with_locations().with_filter(osmium.filter.KeyFilter("highway", "addr:housenumber", "addr:interpolation", "name")):
    tags = dict(obj.tags)
    if obj.is_node():
        point, kind = [obj.lat, obj.lon], "node"
    elif obj.is_way():
        if tags.get("addr:interpolation"):
            interpolation_nodes.update(n.ref for n in obj.nodes)
        coords = [(n.lat, n.lon) for n in obj.nodes if n.location.valid()]
        if not coords:
            continue
        point, kind = [sum(c) / len(coords) for c in zip(*coords)], "way"
    else:
        continue
    if not inside(*point):
        continue
    point = [round(c, 7) for c in point]
    name = tags.get("name", "").strip()
    if obj.is_way() and name and tags.get("highway", "").removesuffix("_link") in roads:
        if tags.get("area") != "yes" and name.lower() not in ("sin nombre", "paseo sin nombre"):
            streets[name].append([round(v, 7) for p in coords for v in p])
    street, number = tags.get("addr:street", "").strip(), tags.get("addr:housenumber", "").strip()
    base = dict(id=f"{kind}/{obj.id}", point=point)
    if street and re.fullmatch(r"[0-9]{1,5}[a-zA-Z]?", number):
        addresses.append(dict(base, street=street, number=number.lower(), approximate=kind != "node"))
    # Lugares de referencia públicos. Los domicilios particulares sólo llevan calle y altura.
    if name and any(k in tags for k in ("amenity", "shop", "office", "tourism", "public_transport", "healthcare")):
        if tags.get("access") not in ("private", "no") or "tourism" in tags:
            category = next((tags[k] for k in ("tourism", "amenity", "shop", "office", "public_transport", "healthcare") if k in tags), "place")
            places.append(dict(base, name=name, address=" ".join(filter(None, [street, number])), category=category,
                               approximate=kind != "node"))
    elif name and tags.get("place") in ("suburb", "neighbourhood", "quarter", "hamlet"):
        places.append(dict(base, name=name, address="", category="neighbourhood", approximate=True))

# Los nodos usados para interpolar numeración son extremos teóricos, no puertas relevadas.
addresses = [a for a in addresses if not (a["id"].startswith("node/") and int(a["id"].split("/")[1]) in interpolation_nodes)]
with osmium.io.Reader(source) as reader:
    updated = reader.header().get("osmosis_replication_timestamp")
data = dict(source="https://download.openstreetmap.fr/extracts/south-america/argentina/neuquen-latest.osm.pbf",
            attribution="© OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright",
            updated=updated, municipality=municipality, streets=dict(sorted(streets.items())),
            addresses=sorted(addresses, key=lambda a: (a["street"], a["number"], a["id"])),
            places=sorted(places, key=lambda p: (p["name"], p["id"])))
target.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
print(f"{len(streets)} calles OSM, {len(addresses)} domicilios relevados, {len(places)} lugares")
