# Illustrated Atlas

Atlas and Kuibu both read `index.json`. Add `"terrainOnly": true` to a map's registry entry to keep it out of the planner. Both pages share the Middle-earth artwork and zoom layers.

## Preview and track import

From the repository root, build the TypeScript bundle and start the local preview.

```sh
(cd lib && npm run build)
python3 scripts/atlas_preview.py
```

Open [Atlas](http://127.0.0.1:8673/article/atlas.html#bay-area) and choose a real-world map. Select **Open file** or drop a GPX file or saved Strava route embed (.html) directly onto the map. Atlas checks for overlap before replacing the current track. The parser reads only the embedded route JSON and never executes imported HTML. Files and traces stay in the browser.

To import a Strava link, select the chain icon next to **Open file** and paste a route or activity URL. Try [Strava route 24196013](https://www.strava.com/routes/24196013) in the local preview. The preview server reads public route embeds by numeric ID from a fixed host without a browser session. It neither receives nor uses Strava credentials.

GitHub Pages serves static files. For direct links there, use a temporary [Strava API access token](https://developers.strava.com/docs/authentication/) with permission to read the track. Activity streams require the activity owner's authorization. Tokens are sent directly to Strava. Do not put an app secret or refresh token in the page.

## Real-world map layers

Coordinates are WGS84 longitude and latitude. The `bounds` array in each real map's `map.json` is ordered west, south, east, north. The entire rectangle maps linearly to `size`, with the northwest corner at (0, 0). `lib/atlas/geo.ts` implements the forward and inverse transforms. A single shared transform positions land, water and tracks during pan and zoom. Imported lines are clipped segment by segment. Middle-earth has no geographic bounds.

The optional `landmarks` list stores named point features with WGS84 `coordinates` (longitude first). The five Hangzhou [ZJU campuses](https://www.zju.edu.cn/english/visiting/list.htm) and the China Academy of Art's [Nanshan](https://www.caa.edu.cn/xy/lxwm1/nsxq.htm) and [Xiangshan](https://www.caa.edu.cn/xy/lxwm1/xsxq.htm) campuses use university POIs from the same OpenFreeMap snapshot as the city's water polygons. The Grand Canal label follows its mapped waterway centerline. Chinese maps use Chinese place names and `"lang": "zh-CN"` in the registry.

Use land-only artwork at every detail level. `water.geojson` contains mapped water polygons including islands, separate from the painted relief. The shared `ripples.webp` fills these polygons. `water.svg` is a reduced preview for the map picker.

Water data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/), from [OpenFreeMap](https://openfreemap.org/) using the © [OpenMapTiles](https://openmaptiles.org/) schema. The local water extracts are available under the same license. The source snapshot was `20261214_190122_pt`. The script reads the current snapshot and caches tiles per version. Regenerate the data only when updating shorelines or bounds.

```sh
python3 -m pip install mercantile mapbox-vector-tile shapely requests
python3 scripts/atlas_water.py hangzhou nanjing bay-area
```

The script dissolves overlapping water polygons, excludes swimming pools, converts the tile coordinates back to longitude and latitude, and clips them to the map. The extracts use zoom 14 for Nanjing and Hangzhou and zoom 12 for the Bay Area. Vector tile resolution, GPS error and changes in water levels can all affect the apparent alignment. Mountains and forest cover are illustrative.
