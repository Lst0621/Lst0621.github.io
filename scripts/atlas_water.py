"""Rebuild the Atlas WGS84 water layer from OpenFreeMap vector tiles.

    python3 -m pip install mercantile mapbox-vector-tile shapely requests
    python3 scripts/atlas_water.py hangzhou nanjing bay-area

Data © OpenStreetMap contributors (ODbL) via OpenFreeMap, © OpenMapTiles.
https://www.openstreetmap.org/copyright · https://openfreemap.org/
"""
from concurrent.futures import ThreadPoolExecutor
from math import atan, degrees, pi, sinh
from pathlib import Path
import argparse
import json
import tempfile
import threading

import mapbox_vector_tile
import mercantile
import requests
from requests.adapters import HTTPAdapter
from shapely import make_valid, set_precision, union_all
from shapely.affinity import translate
from shapely.affinity import affine_transform
from shapely.geometry import box, shape, mapping
from shapely.geometry.polygon import orient
from shapely.ops import transform
from urllib3.util.retry import Retry

ROOT = Path(__file__).resolve().parents[1] / "resource" / "route_maps"
ZOOMS = {"nanjing": 14, "hangzhou": 14, "bay-area": 12}
CLIENTS = threading.local()
EXTENT = 4096


def get(url):
    if not hasattr(CLIENTS, "session"):
        session = requests.Session()
        session.headers["User-Agent"] = "Lst0621.github.io/Atlas-shoreline-import/1.0"
        session.mount("https://", HTTPAdapter(max_retries=Retry(
            total=3, backoff_factor=1, status_forcelist=(429, 500, 502, 503, 504)
        )))
        CLIENTS.session = session
    response = CLIENTS.session.get(url, timeout=30)
    response.raise_for_status()
    return response.content


def polygons(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "Polygon":
        yield geometry
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from polygons(part)


def thumbnail(folder, info, parts):
    # A tiny overlay for the picker avoids fetching every city's full GeoJSON.
    w, s, e, n = info["bounds"]
    width, height = info["size"]
    sx, sy = width / (e - w), height / (n - s)
    paths = []
    for poly in parts:
        if poly.area * sx * sy < 25:
            continue
        pixels = affine_transform(poly, [sx, 0, 0, -sy, -w * sx, n * sy]).simplify(1.5)
        for ring in [pixels.exterior, *pixels.interiors]:
            paths.append("M" + " ".join(f"{x:.0f},{y:.0f}" for x, y in ring.coords) + "Z")
    (folder / info["waterPreview"]).write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}">'
        f'<path fill="#127779" fill-rule="evenodd" d="{"".join(paths)}"/></svg>\n'
    )


def build(city, url):
    folder = ROOT / city
    info = json.loads((folder / "map.json").read_text())
    bounds = info["bounds"]
    zoom = ZOOMS[city]
    tiles = list(mercantile.tiles(*bounds, zoom))
    size = EXTENT * 2**zoom

    def download(tile):
        path = cache / f"{zoom}-{tile.x}-{tile.y}.pbf"
        if not path.exists():
            path.write_bytes(get(url.format(**tile._asdict())))
        return path

    def degrees_at(x, y):
        return x / size * 360 - 180, degrees(atan(sinh(pi * (1 - 2 * y / size))))

    water = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        paths = list(pool.map(download, tiles))
    for tile, path in zip(tiles, paths):
        data = mapbox_vector_tile.decode(path.read_bytes(), default_options={"y_coord_down": True})
        if "water" not in data:
            continue
        assert data["water"]["extent"] == EXTENT
        for feature in data["water"]["features"]:
            if feature["properties"].get("class") == "swimming_pool":
                continue
            geom = shape(feature["geometry"])
            if not geom.is_valid:
                geom = make_valid(geom)
            water.extend(polygons(translate(geom, tile.x * EXTENT, tile.y * EXTENT)))

    # Dissolve buffered copies on the integer tile grid before inverting Mercator.
    merged = transform(degrees_at, union_all(water))
    clipped = set_precision(merged.intersection(box(*bounds)), 0.0000001)
    parts = sorted(polygons(clipped), key=lambda p: -p.area)
    if not parts or not clipped.is_valid:
        raise ValueError(f"Invalid water geometry for {city}")
    output = {
        "type": "MultiPolygon", "bbox": bounds,
        "attribution": "© OpenStreetMap contributors via OpenFreeMap, © OpenMapTiles",
        "license": "https://opendatacommons.org/licenses/odbl/1-0/",
        "coordinates": [mapping(orient(p))["coordinates"] for p in parts],
    }
    (folder / info["water"]).write_text(json.dumps(output, separators=(",", ":")) + "\n")
    thumbnail(folder, info, parts)
    print(city, len(parts), "water polygons", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("maps", nargs="+", choices=ZOOMS)
    args = parser.parse_args()
    endpoint = json.loads(get("https://tiles.openfreemap.org/planet"))["tiles"][0]
    print(endpoint, flush=True)
    cache = Path(tempfile.gettempdir()) / "illustrated-atlas" / endpoint.split("/")[-4]
    cache.mkdir(parents=True, exist_ok=True)
    for name in args.maps:
        build(name, endpoint)
