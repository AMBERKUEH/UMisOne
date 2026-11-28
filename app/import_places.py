"""Import nearby places from a GeoNames country archive into the destination catalog."""
import argparse
import csv
import heapq
import io
import json
import math
import re
import tempfile
import zipfile
from contextlib import contextmanager
from pathlib import Path
from urllib.request import urlopen
from uuid import NAMESPACE_URL, uuid5

from .db import db

# GeoNames feature classifications used to select recreational destinations.
KINDS = {"LK": "lake", "MT": "mountain", "MUS": "museum", "CSTL": "castle",
         "PK": "peak", "PRK": "park", "WTRF": "waterfall", "ZOO": "zoo", "BCH": "beach"}


@contextmanager
def archive(country, path):
    if path:
        with zipfile.ZipFile(path) as zf:
            yield zf
        return
    url = f"https://download.geonames.org/export/dump/{country}.zip"
    with tempfile.TemporaryFile() as file, urlopen(url, timeout=60) as response:
        size = 0
        while chunk := response.read(1024 * 1024):
            size += len(chunk)
            if size > 500_000_000:
                raise ValueError("Country archive exceeds 500 MB")
            file.write(chunk)
        with zipfile.ZipFile(file) as zf:
            yield zf


def records(zf, country):
    with zf.open(f"{country}.txt") as member, io.TextIOWrapper(member, encoding="utf-8") as text:
        for row in csv.reader(text, delimiter="\t", quoting=csv.QUOTE_NONE):
            if len(row) == 19 and row[8] == country and 0 < len(row[1]) <= 120:
                yield row


def kilometers(lat1, lon1, lat2, lon2):
    a, b = math.radians(lat1), math.radians(lat2)
    d = math.sin((a - b) / 2) ** 2 + math.cos(a) * math.cos(b) * math.sin(math.radians(lon1 - lon2) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(min(1, d)))


def import_places(country, origin_id, origin_name, radius, limit, source=None):
    if not re.fullmatch("[A-Z]{2}", country) or not 1 <= radius <= 500 or not 1 <= limit <= 500:
        raise ValueError("Supply an ISO country code, a radius of 1–500 km and a limit of 1–500")
    with archive(country, source) as zf:
        origin = next((r for r in records(zf, country) if r[0] == str(origin_id)), None)
        if origin is None:
            raise ValueError("Origin GeoNames ID was not found in the country extract")
        aliases = {v for v in (origin_name, origin[1], origin[2]) if v}
        if any(len(v) > 120 for v in aliases):
            raise ValueError("Origin name exceeds 120 characters")
        a, b = float(origin[4]), float(origin[5])
        def candidates():
            for row in records(zf, country):
                if row[7] in KINDS and row[0] != origin[0]:
                    distance = kilometers(a, b, float(row[4]), float(row[5]))
                    if distance <= radius:
                        yield distance, row[0], row
        selected = heapq.nsmallest(limit, candidates())
    imported = 0
    with db(write=True) as conn:
        for distance, geoid, row in selected:
            url = f"https://www.geonames.org/{geoid}/"
            uid = str(uuid5(NAMESPACE_URL, url))
            existing = conn.execute("SELECT nearby_origins FROM destinations WHERE id=?", (uid,)).fetchone()
            origins = sorted(aliases.union(json.loads(existing[0]) if existing else []))
            description = f"{row[1]} is a {KINDS[row[7]]} recorded by GeoNames. Source: {url} (CC BY 4.0)."
            cursor = conn.execute("""
                INSERT INTO destinations(id,name,country,description,latitude,longitude,nearby_origins)
                VALUES(?,?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET nearby_origins=excluded.nearby_origins,
                    latitude=excluded.latitude, longitude=excluded.longitude
                ON CONFLICT(name,country) DO NOTHING
            """, (uid, row[1], country, description, float(row[4]), float(row[5]), json.dumps(origins)))
            imported += cursor.rowcount
    return imported


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--country", required=True, help="ISO 3166-1 country code")
    parser.add_argument("--origin-id", required=True, type=int, help="GeoNames ID of starting city")
    parser.add_argument("--origin-name", help="Additional name users use for the starting city")
    parser.add_argument("--radius-km", type=float, default=100)
    parser.add_argument("--limit", type=int, default=60)
    parser.add_argument("--archive", type=Path, help="Use an existing GeoNames country ZIP")
    args = parser.parse_args()
    count = import_places(args.country.upper(), args.origin_id, args.origin_name, args.radius_km, args.limit, args.archive)
    print(f"Imported or refreshed {count} destinations from GeoNames (CC BY 4.0).")


if __name__ == "__main__":
    main()
