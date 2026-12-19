# Bengaluru geo data

| File | Contents | Source |
|---|---|---|
| `gba_wards.geojson` | 369 wards of the 2025 GBA delimitation (Central 63, East 50, North 72, South 72, West 112) | OpenStreetMap `admin_level=10` relations, snapshot 19 Dec 2026 |
| `gba_corporations.geojson` | 5 GBA city corporations | OpenStreetMap `admin_level=8` relations |

**Licence:** © OpenStreetMap contributors, [ODbL 1.0](https://www.openstreetmap.org/copyright). Attribution is shown in the site footer and on the map.

**Ward properties:** `ward_uid` (unique, e.g. `CENTRAL-022`), `ward_no` (restarts at 1 in each corporation), `ward_name`, `ward_name_kn`, `corporation`, `osm_id`. The corporation for each ward came from a spatial join: all 369 wards fall entirely within one corporation.

**Processing:** coordinates rounded to 6 dp (~11 cm), then `scripts/geo/repair_geojson.py` (shapely `make_valid`) fixed 25 rings with self-crossing edges that MongoDB's 2dsphere index rejects. The area change per feature was under 0.001%.

**Known gap:** OpenCity reports that some ward *names* were revised on 1 Dec 2025. Compare against the official "GBA Final Wards Map" KML on data.opencity.in when convenient; boundaries are unaffected.

Load into MongoDB with `pnpm db:seed`.
