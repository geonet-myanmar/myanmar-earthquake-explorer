/* global L */

const USGS_EVENT_API = "https://earthquake.usgs.gov/fdsnws/event/1/query";
const TECTONIC_GEOJSON_URL =
  "https://raw.githubusercontent.com/drtinkooo/myanmar-earthquake-archive/main/Myanmar_Tectonic_Map_2011.geojson";

// Myanmar bounding box (approx). Used to constrain the USGS search service.
// Lat: 9.8..28.6, Lon: 92.1..101.2
const MYANMAR_BBOX = {
  minLatitude: 9.8,
  maxLatitude: 28.6,
  minLongitude: 92.1,
  maxLongitude: 101.2,
};

const DEFAULT_VIEW = { center: [20.6, 96.2], zoom: 6 };

function byId(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
}

function formatUtcDateTime(ms) {
  const d = new Date(ms);
  // ISO-like but human friendly
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}Z`;
}

function setStatus(text, tone = "normal") {
  const el = byId("status");
  el.textContent = text;
  el.style.borderColor =
    tone === "error" ? "rgba(220, 38, 38, 0.55)" : "rgba(255, 255, 255, 0.2)";
  el.style.background =
    tone === "error" ? "rgba(220, 38, 38, 0.12)" : "rgba(255, 255, 255, 0.06)";
}

function clampNumber(value, { min, max, fallback }) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function buildUsgsUrl({ startDate, endDate, minMag, limit }) {
  const params = new URLSearchParams();
  params.set("format", "geojson");
  params.set("orderby", "time");
  params.set("starttime", startDate);
  params.set("endtime", endDate);
  params.set("minmagnitude", String(minMag));
  params.set("limit", String(limit));

  params.set("minlatitude", String(MYANMAR_BBOX.minLatitude));
  params.set("maxlatitude", String(MYANMAR_BBOX.maxLatitude));
  params.set("minlongitude", String(MYANMAR_BBOX.minLongitude));
  params.set("maxlongitude", String(MYANMAR_BBOX.maxLongitude));

  return `${USGS_EVENT_API}?${params.toString()}`;
}

function magColor(mag) {
  if (mag >= 5) return "#ef4444";
  if (mag >= 4) return "#f97316";
  if (mag >= 3) return "#eab308";
  return "#22c55e";
}

function magRadius(mag) {
  return clampNumber(2 + mag * 2.2, { min: 3, max: 18, fallback: 6 });
}

function getUtcDateInputValue(date) {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function normalizeDateRange(startValue, endValue) {
  // USGS expects ISO dates; using YYYY-MM-DD is accepted for start/end time.
  const start = startValue;
  const end = endValue;
  if (!start || !end) return null;
  if (start > end) return { start: end, end: start };
  return { start, end };
}

function featureToListItem(feature) {
  const mag = feature.properties?.mag;
  const place = feature.properties?.place ?? "Unknown location";
  const time = feature.properties?.time;
  const title = feature.properties?.title ?? "";
  const coords = feature.geometry?.coordinates;
  const lon = Array.isArray(coords) ? coords[0] : null;
  const lat = Array.isArray(coords) ? coords[1] : null;

  const li = document.createElement("li");
  const line1 = document.createElement("div");
  line1.className = "line1";

  const badge = document.createElement("span");
  badge.className = "badge";
  badge.textContent = Number.isFinite(mag) ? `M ${mag.toFixed(1)}` : "M —";

  const placeEl = document.createElement("span");
  placeEl.className = "place";
  placeEl.title = title || place;
  placeEl.textContent = place;

  line1.appendChild(badge);
  line1.appendChild(placeEl);

  const timeEl = document.createElement("div");
  timeEl.className = "time";
  timeEl.textContent = Number.isFinite(time) ? formatUtcDateTime(time) : "";

  li.appendChild(line1);
  li.appendChild(timeEl);

  li.dataset.lat = String(lat ?? "");
  li.dataset.lon = String(lon ?? "");
  return li;
}

let map;
let bboxLayer;
let tectonicsLayer;
let quakesLayer = L.layerGroup();
let currentFetch = { abort: null };
let autoRefreshTimer = null;

function initMap() {
  map = L.map("map", { zoomControl: true }).setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  map.createPane("tectonics");
  map.getPane("tectonics").style.zIndex = 350;

  const sw = L.latLng(MYANMAR_BBOX.minLatitude, MYANMAR_BBOX.minLongitude);
  const ne = L.latLng(MYANMAR_BBOX.maxLatitude, MYANMAR_BBOX.maxLongitude);
  bboxLayer = L.rectangle([sw, ne], {
    color: "#0ea5e9",
    weight: 1,
    fillColor: "#0ea5e9",
    fillOpacity: 0.08,
  }).addTo(map);

  quakesLayer.addTo(map);
}

async function loadTectonics() {
  try {
    const res = await fetch(TECTONIC_GEOJSON_URL, {
      headers: { Accept: "application/geo+json, application/json" },
    });
    if (!res.ok) throw new Error(`Tectonics error ${res.status}`);
    const geojson = await res.json();

    if (tectonicsLayer) {
      tectonicsLayer.remove();
    }

    tectonicsLayer = L.geoJSON(geojson, {
      pane: "tectonics",
      style: () => ({
        color: "#4a2f22",
        weight: 2.2,
        opacity: 0.7,
        dashArray: "4 3",
      }),
    }).addTo(map);
  } catch (err) {
    console.warn("Failed to load tectonic layer", err);
  }
}

function clearResults() {
  quakesLayer.clearLayers();
  byId("resultList").innerHTML = "";
  byId("resultCount").textContent = "—";
}

function addQuakeFeature(feature) {
  const coords = feature.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return;
  const [lon, lat, depthKm] = coords;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

  const mag = feature.properties?.mag;
  const place = feature.properties?.place ?? "Unknown location";
  const time = feature.properties?.time;
  const url = feature.properties?.url;

  const color = magColor(Number(mag) || 0);
  const radius = magRadius(Number(mag) || 0);

  const marker = L.circleMarker([lat, lon], {
    radius,
    color,
    weight: 2,
    fillColor: color,
    fillOpacity: 0.38,
  });

  const popupLines = [
    `<div style="font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px;">`,
    `<div><b>${Number.isFinite(mag) ? `M ${mag.toFixed(1)}` : "M —"}</b> — ${escapeHtml(place)}</div>`,
    Number.isFinite(time) ? `<div>${escapeHtml(formatUtcDateTime(time))}</div>` : "",
    Number.isFinite(depthKm) ? `<div>Depth: ${escapeHtml(depthKm.toFixed(1))} km</div>` : "",
    url ? `<div><a href="${escapeAttr(url)}" target="_blank" rel="noopener">USGS event page</a></div>` : "",
    `</div>`,
  ].filter(Boolean);

  marker.bindPopup(popupLines.join(""));
  marker.addTo(quakesLayer);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  // Basic attribute escaping; good enough for URLs we control.
  return escapeHtml(value).replaceAll("`", "&#096;");
}

function setDefaultDates() {
  const end = new Date();
  const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
  byId("endDate").value = getUtcDateInputValue(end);
  byId("startDate").value = getUtcDateInputValue(start);
}

function updateBboxDetails() {
  byId("bboxLat").textContent = `${MYANMAR_BBOX.minLatitude} .. ${MYANMAR_BBOX.maxLatitude}`;
  byId("bboxLon").textContent = `${MYANMAR_BBOX.minLongitude} .. ${MYANMAR_BBOX.maxLongitude}`;
}

async function refresh() {
  const start = byId("startDate").value;
  const end = byId("endDate").value;
  const normalized = normalizeDateRange(start, end);
  if (!normalized) {
    setStatus("Please set start/end dates", "error");
    return;
  }

  const minMag = clampNumber(byId("minMag").value, { min: -1, max: 10, fallback: 2.5 });
  const limit = clampNumber(byId("limit").value, { min: 1, max: 20000, fallback: 2000 });

  byId("minMag").value = String(minMag);
  byId("limit").value = String(limit);

  const url = buildUsgsUrl({
    startDate: normalized.start,
    endDate: normalized.end,
    minMag,
    limit,
  });

  if (currentFetch.abort) currentFetch.abort.abort();
  const abort = new AbortController();
  currentFetch.abort = abort;

  setStatus("Fetching…");
  clearResults();

  try {
    const res = await fetch(url, {
      signal: abort.signal,
      headers: { Accept: "application/geo+json, application/json" },
    });
    if (!res.ok) throw new Error(`USGS error ${res.status}`);
    const json = await res.json();
    const features = Array.isArray(json?.features) ? json.features : [];

    for (const feature of features) addQuakeFeature(feature);

    const listEl = byId("resultList");
    for (const feature of features.slice(0, 250)) {
      const li = featureToListItem(feature);
      listEl.appendChild(li);
    }

    byId("resultCount").textContent = String(features.length);
    byId("lastUpdated").textContent = formatUtcDateTime(Date.now());
    setStatus(`Loaded ${features.length} events`);
  } catch (err) {
    if (abort.signal.aborted) {
      setStatus("Canceled");
      return;
    }
    console.error(err);
    setStatus(`Error: ${err?.message ?? String(err)}`, "error");
  }
}

function setAutoRefresh(enabled) {
  if (autoRefreshTimer) {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = null;
  }
  if (!enabled) return;

  const seconds = clampNumber(byId("autoRefreshInterval").value, {
    min: 30,
    max: 3600,
    fallback: 300,
  });
  byId("autoRefreshInterval").value = String(seconds);

  autoRefreshTimer = setInterval(() => {
    refresh();
  }, seconds * 1000);
}

function attachUi() {
  byId("refreshBtn").addEventListener("click", () => refresh());
  byId("resetViewBtn").addEventListener("click", () => {
    map.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);
    if (bboxLayer) bboxLayer.bringToBack();
  });

  const list = byId("resultList");
  list.addEventListener("click", (e) => {
    const li = e.target?.closest?.("li");
    if (!li) return;
    const lat = Number(li.dataset.lat);
    const lon = Number(li.dataset.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    map.flyTo([lat, lon], Math.max(map.getZoom(), 8), { duration: 0.9 });
  });

  byId("autoRefresh").addEventListener("change", (e) => {
    setAutoRefresh(Boolean(e.target.checked));
  });
  byId("autoRefreshInterval").addEventListener("change", () => {
    setAutoRefresh(Boolean(byId("autoRefresh").checked));
  });
}

function main() {
  initMap();
  updateBboxDetails();
  setDefaultDates();
  attachUi();
  loadTectonics();
  refresh();
}

main();
