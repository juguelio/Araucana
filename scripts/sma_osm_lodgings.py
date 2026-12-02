"""Extrae alojamientos dentro del límite municipal de OpenStreetMap."""
import osmium
from shapely import from_wkb
from shapely.geometry import Point

MUNICIPALITY = 3340828
TYPES = {
    'hotel': 'Hotel', 'hostel': 'Albergues - Hostel', 'guest_house': 'Hosterias',
    'apartment': 'Apartamentos', 'chalet': 'Cabañas', 'motel': 'Motel',
    'camp_site': 'Campings', 'caravan_site': 'Campings', 'alpine_hut': 'Refugios',
    'resort': 'Complejo turístico', 'wilderness_hut': 'Refugios',
}


def collect(source):
    geometry = osmium.geom.WKBFactory()
    bounds = None
    candidates = []
    for feature in osmium.FileProcessor(source).with_areas():
        area = feature.is_area()
        if area and not feature.from_way() and feature.orig_id() == MUNICIPALITY:
            bounds = from_wkb(geometry.create_multipolygon(feature))
            continue
        if not area and not feature.is_node():
            continue
        tags = feature.tags
        category = TYPES.get(tags.get('tourism'))
        name = tags.get('name', '').strip()
        if not category or not name or tags.get('access') == 'private':
            continue
        if area:
            shape = from_wkb(geometry.create_multipolygon(feature))
            point = shape.representative_point()
            kind = 'way' if feature.from_way() else 'relation'
            osm_id = feature.orig_id()
        else:
            point = Point(feature.lon, feature.lat)
            kind, osm_id = 'node', feature.id
        street = tags.get('addr:street', '') or tags.get('addr:place', '')
        address = ' '.join(filter(None, (street, tags.get('addr:housenumber')))) if street else ''
        candidates.append((point, {
            'id': f'osm-{kind}-{osm_id}', 'name': name, 'type': category, 'address': address,
            'point': [round(point.y, 7), round(point.x, 7)],
        }))
    if bounds is None or bounds.is_empty:
        raise ValueError('El archivo no contiene el límite municipal completo de San Martín de los Andes.')
    rows = sorted((row for point, row in candidates if bounds.covers(point)), key=lambda row: row['id'])
    if not rows or len({r['id'] for r in rows}) != len(rows):
        raise ValueError('La importación está vacía o contiene identificadores repetidos.')
    return rows
