"""Actualiza el catálogo de reservas de SMA desde Turismo y el extracto OSM de Neuquén.

Dependencias: beautifulsoup4, osmium y shapely. Ejecutar:
  python3 scripts/preload-sma-lodgings.py neuquen-latest.osm.pbf
Extracto: https://download.openstreetmap.fr/extracts/south-america/argentina/neuquen-latest.osm.pbf
"""
import hashlib
import json
import re
import runpy
import sys
import time
import unicodedata
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlencode

import osmium
from sma_osm_lodgings import collect, MUNICIPALITY

SCRIPTS = Path(__file__).resolve().parent
DATA = SCRIPTS.parent / 'src/lib/airport/data'
municipal = runpy.run_path(str(SCRIPTS / 'survey-sma-lodgings.py'))
PROVINCE = 'https://turismo.neuquen.gob.ar/alojamientos/'
CITY = 'San Martín de los Andes'
FILTER = {'turapi_localidad': CITY + ' (02972)'}
TYPES = {'CABAÑAS': 'Cabañas', 'APART HOTEL': 'Apart Hoteles', 'HOSTERIA': 'Hosterias',
         'ALBERGUE TURISTICO o HOSTEL': 'Albergues - Hostel', 'HOTEL': 'Hotel', 'CAMPING': 'Campings',
         'VIVIENDA AMOBLADA': 'Viviendas Amobladas'}


def normalize(text):
    folded = unicodedata.normalize('NFKD', text.casefold()).encode('ascii', 'ignore').decode()
    return ' '.join(re.findall(r'[a-z0-9]+', folded))


def read_province():
    rows = []
    number = 1
    while True:
        page = municipal['read'](PROVINCE + '?' + urlencode({**FILTER, 'turapi_page': number}))
        count = page.select_one('.turapi-results-count')
        total = int(re.search(r'(\d+) resultados', count.get_text(strip=True)).group(1))
        if number == 1:
            expected = total
        if total != expected:
            raise ValueError('Cambió el total provincial durante la descarga.')
        cards = page.select('article.turapi-card')
        for card in cards:
            name = card.select_one('.turapi-card__title-text').get_text(strip=True)
            badge = card.select_one('.turapi-card__badge--clase')
            address = card.select_one('.turapi-card__meta-item--localidad').get_text(strip=True)
            if not name or normalize(address.split(',')[-1]) != normalize(CITY):
                raise ValueError(f'Ficha provincial incompleta o de otra localidad: {name}, {address}')
            rows.append((name, badge.get_text(strip=True) if badge else '', address))
        if not page.select_one('a[aria-label="Siguiente página"]'):
            break
        if not cards or len(rows) >= expected:
            raise ValueError('Paginación provincial inconsistente.')
        number += 1
        time.sleep(.5)
    if not rows or len(rows) != expected or len(set(rows)) != expected:
        raise ValueError('El padrón provincial llegó incompleto o con páginas duplicadas.')
    return rows


def reconcile(official, provinces, osm, crosswalk):
    by_id = {row['id']: row for row in official}
    aliases, additions = {}, []

    def add_alias(id_, name):
        if normalize(name) != normalize(by_id[id_]['name']):
            aliases.setdefault(id_, set()).add(name)

    for name, category, full_address in provinces:
        rule = crosswalk['provincial'].get(name + '|' + category, {})
        display = name.title()
        address = full_address.rsplit(',', 1)[0].strip() if ',' in full_address else ''
        key = normalize(name)
        matches = [r for r in official if normalize(r['name']) == key and normalize(r['address']) == normalize(address)]
        if rule.get('address') == full_address and rule.get('id') in by_id:
            add_alias(rule['id'], display)
            continue
        if len(matches) == 1:
            continue
        signature = '|'.join([name, category, full_address])
        digest = hashlib.sha256(signature.encode()).hexdigest()[:12]
        additions.append({'id': 'nqn-' + key.replace(' ', '-')[:48] + '-' + digest, 'name': display,
                          'type': TYPES.get(category, category.capitalize() or 'Alojamiento'),
                          'zone': CITY, 'address': address if normalize(address) not in ('0', '0 0') else '',
                          'sourceUrl': PROVINCE + '?' + urlencode({**FILTER, 'turapi_busqueda': name})})

    for row in osm:
        id_, name = row['id'], row['name']
        rule = crosswalk['osm'].get(id_)
        if rule and rule['name'] == name and all(target in by_id for target in rule['matches']):
            for target in rule['matches']:
                add_alias(target, name)
            continue
        _, kind, osm_id = id_.split('-')
        additions.append({**row, 'zone': CITY, 'sourceUrl': f'https://www.openstreetmap.org/{kind}/{osm_id}'})
    if len({r['id'] for r in additions} | by_id.keys()) != len(by_id) + len(additions):
        raise ValueError('Identificadores repetidos en los catálogos.')
    return {'lodgings': sorted(additions, key=lambda r: r['id']),
            'aliases': {k: sorted(v) for k, v in sorted(aliases.items())}}


def main(source):
    directory = municipal['fetch_catalogue']()
    provinces = read_province()
    osm = collect(source)
    with osmium.io.Reader(source) as reader:
        map_date = reader.header().get('osmosis_replication_timestamp')
    extras = json.loads((DATA / 'sma-lodgings-complementary.json').read_text())
    listed = {r['id'] for r in directory['lodgings']}
    official = (directory['lodgings'] + [r for r in extras['lodgings'] if r['municipalId'] not in listed]
                + [r for r in extras['previouslyListed'] if r['id'] not in listed] + extras['establishments'])
    result = reconcile(official, provinces, osm, json.loads((DATA / 'sma-lodging-crosswalk.json').read_text()))
    result['sources'] = {'province': PROVINCE + '?' + urlencode(FILTER), 'provinceCount': len(provinces),
                         'checkedOn': directory['retrievedOn'], 'osmDate': map_date, 'osmCount': len(osm),
                         'boundary': f'https://www.openstreetmap.org/relation/{MUNICIPALITY}',
                         'attribution': '© OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright'}
    # Terminar las tres lecturas y validaciones antes de sustituir los archivos de la aplicación.
    for filename, data in [('sma-lodgings-imported.json', result), ('sma-lodgings.json', directory)]:
        with NamedTemporaryFile(mode='w', encoding='utf-8', dir=DATA, delete=False) as temp:
            json.dump(data, temp, ensure_ascii=False, indent=2)
            temp.write('\n')
        Path(temp.name).replace(DATA / filename)
    print(f"{len(directory['lodgings'])} municipales, {len(provinces)} provinciales, "
          f"{len(osm)} de OSM. Catálogo de reservas: {len(official) + len(result['lodgings'])} fichas.")


if __name__ == '__main__':
    main(sys.argv[1])
