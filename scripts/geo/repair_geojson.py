"""
Repair OSM-derived ward/corporation polygons so MongoDB's 2dsphere index accepts them.

MongoDB rejects rings with crossing edges or duplicate vertices. This snaps coordinates
to a 1e-6° grid (~11 cm), runs shapely.make_valid, keeps only polygonal parts, and
re-orients rings (exterior CCW, holes CW).

Usage (needs shapely):  python repair_geojson.py data/geo/gba_wards.geojson data/geo/gba_corporations.geojson
"""
import json
import sys

from shapely import make_valid, set_precision
from shapely.geometry import MultiPolygon, Polygon, mapping, shape
from shapely.geometry.polygon import orient


def polygonal(geom):
    if isinstance(geom, Polygon):
        return [geom]
    if isinstance(geom, MultiPolygon):
        return list(geom.geoms)
    if hasattr(geom, "geoms"):
        return [p for g in geom.geoms for p in polygonal(g)]
    return []


def repair(geom_json):
    g = shape(geom_json)
    fixed = make_valid(set_precision(g, 1e-6))
    parts = [orient(p, 1.0) for p in polygonal(fixed) if p.area > 0]
    if not parts:
        raise ValueError("geometry vanished during repair")
    out = parts[0] if len(parts) == 1 else MultiPolygon(parts)
    return out, g.area, out.area, g.is_valid


for path in sys.argv[1:]:
    data = json.load(open(path))
    changed = 0
    for f in data["features"]:
        out, before, after, was_valid = repair(f["geometry"])
        if not was_valid or abs(after - before) / before > 1e-9:
            changed += 1
            drift = abs(after - before) / before * 100
            label = f["properties"].get("ward_uid") or f["properties"].get("corporation")
            print(f"  {label}: repaired (valid before: {was_valid}, area change {drift:.4f}%)")
        f["geometry"] = json.loads(json.dumps(mapping(out)))
    json.dump(data, open(path, "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"{path}: {changed} of {len(data['features'])} features repaired")
