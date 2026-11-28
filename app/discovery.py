"""Discover real nearby places for new cities using GeoNames-backed geocoding."""
import os
from pathlib import Path
import re
import tempfile
import threading
import time
import zipfile

import httpx
from fastapi import HTTPException

from .config import ROOT
from .import_places import import_places


_admission = threading.BoundedSemaphore(2)


def country_archive(country: str) -> Path:
    if not re.fullmatch('[A-Z]{2}', country):
        raise HTTPException(502, 'The geographic service returned an invalid country.')
    directory = ROOT / 'data' / 'geonames'
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / (country + '.zip')
    if target.is_file() and time.time() - target.stat().st_mtime < 7 * 86400:
        return target
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=directory, suffix='.zip', delete=False) as file:
            temporary = Path(file.name)
            size = 0
            started = time.monotonic()
            with httpx.stream('GET', f'https://download.geonames.org/export/dump/{country}.zip',
                              timeout=15, follow_redirects=True) as response:
                response.raise_for_status()
                for chunk in response.iter_bytes(1024 * 1024):
                    size += len(chunk)
                    if size > 150_000_000 or time.monotonic() - started > 40:
                        raise HTTPException(503, 'The geographic download exceeded its limit. Please retry later.')
                    file.write(chunk)
        with zipfile.ZipFile(temporary) as archive:
            if country + '.txt' not in archive.namelist():
                raise HTTPException(502, 'The geographic service returned an invalid archive.')
        os.replace(temporary, target)
        return target
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def resolve_city(name: str) -> dict:
    try:
        response = httpx.get('https://geocoding-api.open-meteo.com/v1/search',
                             params={'name': name, 'count': 5, 'language': 'en'}, timeout=10)
        response.raise_for_status()
        results = response.json().get('results', [])
        cities = [row for row in results if row.get('feature_code', '').startswith('PPL')
                  and row.get('country_code') and isinstance(row.get('id'), int)]
        if not cities:
            raise HTTPException(422, 'City was not found. Enter its city and country, for example Zurich, Switzerland.')
        city = cities[0]
        # Ask about similarly prominent matches rather than silently choosing a country.
        if len(cities) > 1 and (cities[1].get('population') or 0) >= (city.get('population') or 0) * .5:
            choices = ', '.join(f"{row['name']}, {row['country_code']}" for row in cities[:3])
            raise HTTPException(422, 'Please specify the city and country. Matches: ' + choices)
        return city
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(503, 'City lookup is unavailable. Please retry.') from exc


def discover(origin: str) -> int:
    """Only persist provider records; network errors never fall back to invented places."""
    if not _admission.acquire(blocking=False):
        raise HTTPException(503, 'City discovery is busy. Retry shortly.', headers={'Retry-After': '5'})
    try:
        city = resolve_city(origin)
        country = city['country_code']
        return import_places(country, city['id'], origin, 100, 60, country_archive(country))
    except HTTPException:
        raise
    except (httpx.HTTPError, ValueError, OSError, zipfile.BadZipFile) as exc:
        raise HTTPException(503, 'Real geographic data is unavailable. Your trip has not been changed; please retry.') from exc
    finally:
        _admission.release()
