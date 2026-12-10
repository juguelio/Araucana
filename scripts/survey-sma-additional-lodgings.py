"""Releva datos públicos de Welcome Argentina para revisar antes de importar.

Uso: python scripts/survey-sma-additional-lodgings.py /tmp/alojamientos.json
Dependencias: beautifulsoup4 y requests. No descarga fotos ni reseñas.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import json
from pathlib import Path
import sys
import time
from urllib.parse import urljoin
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup
import requests

SOURCE = "https://www.welcomeargentina.com/sanmartindelosandes/alojamientos.html"
HEADERS = {"User-Agent": "AraucanaViajes-lodging-audit/1.0 (contacto@araucana.com.ar)"}


def read(url):
    response = requests.get(url, headers=HEADERS, timeout=30)
    response.raise_for_status()
    return BeautifulSoup(response.content, "html.parser")


def record(pair):
    url, listed_name = pair
    for attempt in range(3):
        try:
            page = read(url)
            name = page.h1.get_text(" ", strip=True)
            address = page.select_one('[itemprop="streetAddress"]')
            locality = page.select_one('[itemprop="addressLocality"]')
            schema = {}
            for tag in page.select('script[type="application/ld+json"]'):
                try:
                    candidate = json.loads(tag.string or "{}")
                except ValueError:
                    continue
                if isinstance(candidate, dict) and candidate.get("name") == name:
                    schema = candidate
                    break
            latitude = page.select_one('meta[property="og:latitude"]')
            longitude = page.select_one('meta[property="og:longitude"]')
            point, issue = None, None
            if latitude and longitude:
                lat, lon = float(latitude["content"]), float(longitude["content"])
                geo = schema.get("geo", {})
                if not (-40.85 < lat < -39.7 and -71.9 < lon < -70.7):
                    issue = "Coordenadas fuera de la región. Ubicar manualmente."
                elif geo.get("latitude") and geo.get("longitude") and abs(lat - float(geo["latitude"])) < 1e-5 and abs(lon - float(geo["longitude"])) < 1e-5:
                    point = [lat, lon]
            result = dict(name=name, listedName=listed_name, address=address.get_text(" ", strip=True) if address else "",
                          locality=locality.get_text(" ", strip=True) if locality else "", sourceUrl=url, point=point,
                          identifier=str(schema.get("identifier", "")), schemaType=schema.get("@type", ""))
            if issue:
                result["issue"] = issue
            time.sleep(.35)
            return result
        except (requests.RequestException, ValueError, AttributeError, KeyError) as error:
            if attempt == 2:
                return dict(sourceUrl=url, error=str(error))
            time.sleep(attempt + 1)


def main():
    page = read(SOURCE)
    links = {}
    for heading in page.select("h2,h3"):
        anchor = heading.find("a", href=True)
        if anchor:
            url = urljoin(SOURCE, anchor["href"])
            if url.startswith("https://www.welcomeargentina.com/"):
                links[url] = heading.get_text(" ", strip=True)
    if not links:
        raise ValueError("El listado llegó vacío. Revisar el sitio antes de importar.")
    with ThreadPoolExecutor(max_workers=3) as pool:
        rows = []
        for count, row in enumerate(pool.map(record, links.items()), 1):
            rows.append(row)
            if count % 20 == 0:
                print(f"{count}/{len(links)}", flush=True)
    result = dict(sourceUrl=SOURCE, checkedOn=datetime.now(ZoneInfo("America/Argentina/Salta")).date().isoformat(),
                  listedCount=len(links), records=rows)
    Path(sys.argv[1]).write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(f"{len(rows)} fichas, {sum('error' in row for row in rows)} pendientes de consulta. Revisar homónimos y alias antes de incorporar.")


if __name__ == "__main__":
    main()
