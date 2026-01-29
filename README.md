# Myanmar Earthquake Explorer

Static web map that queries the **USGS earthquake search service** and displays events within an approximate **Myanmar bounding box**.

## Run locally

From this folder, start any static file server.

### Option A: Python

```bash
python -m http.server 5173
```

Then open `http://localhost:5173/`.

### Option B: Node (http-server)

```bash
npx http-server -p 5173
```

## Data source

Uses the USGS FDSN Event Web Service (`/fdsnws/event/1/query`) with `format=geojson` plus a Myanmar lat/lon bounding box filter.

## Notes / next improvement

If you need **strictly inside Myanmar’s national border**, replace the rectangle filter with a Myanmar boundary polygon and filter points client-side (point-in-polygon), or query a service that can return country-coded events.
