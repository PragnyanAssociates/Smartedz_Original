import React, { useRef, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, X } from 'lucide-react';

function loadLeaflet() {
  return new Promise((resolve) => {
    if (window.L) return resolve(window.L);
    if (!document.getElementById('leaflet-css')) {
      const link = document.createElement('link');
      link.id = 'leaflet-css'; link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }
    const existing = document.getElementById('leaflet-js');
    if (existing) { existing.addEventListener('load', () => resolve(window.L)); return; }
    const s = document.createElement('script');
    s.id = 'leaflet-js'; s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    s.onload = () => resolve(window.L);
    s.onerror = () => resolve(null);
    document.body.appendChild(s);
  });
}

// Colours — pickup (brand blue), drop (accent orange), the muted "already
// travelled" grey, the white road casing, and the live-vehicle blue.
const C_PICKUP = '#3284c7';
const C_DROP   = '#f29132';
const C_DONE   = '#b4bdc7';
const C_CASING = '#ffffff';
const C_BUS    = '#2563eb';

// Inject animation + map styles once.
function ensureStyles() {
  if (document.getElementById('transport-map-css')) return;
  const st = document.createElement('style');
  st.id = 'transport-map-css';
  st.textContent = `
  @keyframes pinDrop{0%{transform:translateY(-16px) scale(.7);opacity:0}60%{transform:translateY(3px) scale(1.05)}100%{transform:translateY(0) scale(1);opacity:1}}
  .tp-pin{animation:pinDrop .5s cubic-bezier(.34,1.56,.64,1) both}
  @keyframes tpPing{0%{transform:scale(.5);opacity:.7}100%{transform:scale(2);opacity:0}}
  .tp-pin-ring{position:absolute;inset:-4px;border-radius:50%;animation:tpPing 1.8s ease-out infinite}
  @keyframes navPulse{0%{transform:scale(.5);opacity:.5}100%{transform:scale(2.3);opacity:0}}
  .nav-wrap{position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center}
  .nav-pulse{position:absolute;width:44px;height:44px;border-radius:50%;background:rgba(37,99,235,.22);animation:navPulse 1.6s ease-out infinite}
  .nav-rot{position:relative;width:34px;height:34px;transition:transform .35s ease-out}
  .nav-core{position:absolute;inset:5px;border-radius:50%;background:${C_BUS};border:3px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.4)}
  .nav-dir{position:absolute;top:-2px;left:50%;margin-left:-7px;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:12px solid ${C_BUS};filter:drop-shadow(0 1px 1px rgba(0,0,0,.35))}
  .tp-flag{display:flex;align-items:center;justify-content:center;width:30px;height:30px;background:#111827;border:2px solid #fff;border-radius:50% 50% 50% 2px;box-shadow:0 2px 6px rgba(0,0,0,.4);font-size:14px}
  .leaflet-container{font-family:inherit}
  .leaflet-popup-content-wrapper{border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.14)}
  .leaflet-popup-content{margin:10px 12px;font-size:12px}
  `;
  document.head.appendChild(st);
}

export function parseLatLng(link) {
  if (!link) return null;
  const s = String(link);
  let m = s.match(/^\s*(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/);
  if (m) return { lat: +m[1], lng: +m[2] };
  m = s.match(/@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/);
  if (m) return { lat: +m[1], lng: +m[2] };
  m = s.match(/[?&](?:q|query|ll|destination|center)=(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/);
  if (m) return { lat: +m[1], lng: +m[2] };
  m = s.match(/!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (m) return { lat: +m[1], lng: +m[2] };
  return null;
}

async function osrmGeo(list) {
  if (!list || list.length < 2) return null;
  try {
    const coords = list.map(p => `${p.lng},${p.lat}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    const json = await res.json();
    const geo = json?.routes?.[0]?.geometry?.coordinates;
    if (geo && geo.length) return geo.map(c => [c[1], c[0]]);
  } catch { /* ignore */ }
  return null;
}

// ---- geometry helpers -----------------------------------------------------
function haversine(a, b) {
  const R = 6371000, φ1 = a[0] * Math.PI / 180, φ2 = b[0] * Math.PI / 180;
  const dφ = (b[0] - a[0]) * Math.PI / 180, dλ = (b[1] - a[1]) * Math.PI / 180;
  const s = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
function bearing(a, b) {
  const φ1 = a[0] * Math.PI / 180, φ2 = b[0] * Math.PI / 180, Δλ = (b[1] - a[1]) * Math.PI / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function projectOnSegment(plat, plng, alat, alng, blat, blng) {
  const kx = Math.cos((plat * Math.PI) / 180) || 1;
  const ax = alng * kx, ay = alat, bx = blng * kx, by = blat, px = plng * kx, py = plat;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const sx = ax + dx * t, sy = ay + dy * t;
  const ddx = px - sx, ddy = py - sy;
  return { t, dist: Math.sqrt(ddx * ddx + ddy * ddy), lat: sy, lng: sx / kx };
}
// Pre-compute a "leg": the drawn polyline, cumulative distances along it, and
// each stop mapped to its distance-along-the-line (for ETA + next-stop).
function buildLeg(line, stops) {
  if (!line || line.length < 2) return null;
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum[i] = cum[i - 1] + haversine(line[i - 1], line[i]);
  const total = cum[cum.length - 1];
  const withCum = (stops || []).filter(s => s.lat != null && s.lng != null).map(s => {
    let best = { d: Infinity, idx: 0 };
    for (let i = 0; i < line.length; i++) {
      const d = haversine([s.lat, s.lng], line[i]);
      if (d < best.d) best = { d, idx: i };
    }
    return { title: s.title, cumAt: cum[best.idx] };
  }).sort((a, b) => a.cumAt - b.cumAt);
  return { line, cum, total, stops: withCum };
}
function projectTravel(leg, pt) {
  const { line, cum } = leg;
  let best = { dist: Infinity, i: 0, snap: line[0], t: 0 };
  for (let i = 0; i < line.length - 1; i++) {
    const r = projectOnSegment(pt.lat, pt.lng, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]);
    if (r.dist < best.dist) best = { dist: r.dist, i, snap: [r.lat, r.lng], t: r.t };
  }
  const segLen = haversine(line[best.i], line[best.i + 1]);
  return { traveled: cum[best.i] + segLen * best.t, snap: best.snap, dist: best.dist };
}
function pointAtDistance(leg, dist) {
  const { line, cum } = leg, total = cum[cum.length - 1];
  if (dist <= 0) return line[0];
  if (dist >= total) return line[line.length - 1];
  let i = 0; while (i < cum.length - 1 && cum[i + 1] < dist) i++;
  const segLen = cum[i + 1] - cum[i] || 1, t = (dist - cum[i]) / segLen;
  return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t];
}
function sliceTo(leg, dist) {
  const { line, cum } = leg, total = cum[cum.length - 1];
  if (dist <= 0) return [line[0]];
  if (dist >= total) return line.slice();
  let i = 0; while (i < cum.length - 1 && cum[i + 1] <= dist) i++;
  return [...line.slice(0, i + 1), pointAtDistance(leg, dist)];
}

export default function LeafletMap({ points = [], onMapClick, height = 520, routed = false, liveLocation = null }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);      // markers + base route lines
  const progressRef = useRef(null);   // "travelled" grey overlay
  const busRef = useRef(null);
  const busRotRef = useRef(null);     // inner element we rotate toward heading
  const geoRef = useRef({ pickup: null, drop: null });
  const animRef = useRef({ raf: 0, lastLine: 0 });
  const shownTRef = useRef(null);     // currently displayed distance-along-route
  const sampleRef = useRef({ t: 0, traveled: null, speed: 0 });
  const clickRef = useRef(onMapClick);
  useEffect(() => { clickRef.current = onMapClick; }, [onMapClick]);

  const [fullscreen, setFullscreen] = useState(false);
  const [liveInfo, setLiveInfo] = useState(null); // { next, etaMin, moving, dest }

  // ---- live vehicle animation (declared before effects that call them) ----
  function cancelAnim() { if (animRef.current.raf) cancelAnimationFrame(animRef.current.raf); animRef.current.raf = 0; }

  function navIcon(L) {
    return L.divIcon({
      className: '',
      html: `<div class="nav-wrap"><span class="nav-pulse"></span><div class="nav-rot"><span class="nav-dir"></span><span class="nav-core"></span></div></div>`,
      iconSize: [44, 44], iconAnchor: [22, 22]
    });
  }
  function placeBus(ll, heading) {
    const L = window.L, map = mapRef.current; if (!L || !map) return;
    if (!busRef.current) {
      busRef.current = L.marker(ll, { icon: navIcon(L), zIndexOffset: 1000, interactive: false }).addTo(map);
      const el = busRef.current.getElement(); if (el) busRotRef.current = el.querySelector('.nav-rot');
    } else busRef.current.setLatLng(ll);
    if (heading != null && busRotRef.current) busRotRef.current.style.transform = `rotate(${heading}deg)`;
  }
  function drawDone(leg, dist) {
    const L = window.L; if (!L || !progressRef.current) return;
    progressRef.current.clearLayers();
    const done = sliceTo(leg, dist);
    if (done.length > 1) L.polyline(done, { color: C_DONE, weight: 7, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(progressRef.current);
  }
  function headingAt(leg, dist) {
    const a = pointAtDistance(leg, dist), b = pointAtDistance(leg, Math.min(leg.total, dist + 6));
    return bearing(a, b);
  }
  function startAnim(leg, fromT, toT) {
    cancelAnim();
    const a = animRef.current;
    a.leg = leg; a.fromT = fromT; a.toT = toT; a.start = performance.now(); a.dur = 1000; a.lastLine = 0;
    const step = () => {
      const p = Math.min(1, (performance.now() - a.start) / a.dur);
      const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; // easeInOutQuad
      const cur = a.fromT + (a.toT - a.fromT) * e;
      shownTRef.current = cur;
      placeBus(pointAtDistance(leg, cur), headingAt(leg, cur));
      const now = performance.now();
      if (now - a.lastLine > 110 || p >= 1) { a.lastLine = now; drawDone(leg, cur); }
      a.raf = p < 1 ? requestAnimationFrame(step) : 0;
    };
    a.raf = requestAnimationFrame(step);
  }
  function activeLeg(raw) {
    const legs = [geoRef.current.pickup, geoRef.current.drop].filter(Boolean);
    if (!legs.length) return null;
    if (legs.length === 1) return legs[0];
    let best = null;
    for (const lg of legs) { const pr = projectTravel(lg, { lat: raw[0], lng: raw[1] }); if (!best || pr.dist < best.d) best = { d: pr.dist, lg }; }
    return best.lg;
  }
  function clearLive() {
    cancelAnim();
    if (progressRef.current) progressRef.current.clearLayers();
    if (busRef.current && mapRef.current) { mapRef.current.removeLayer(busRef.current); }
    busRef.current = null; busRotRef.current = null;
    shownTRef.current = null; sampleRef.current = { t: 0, traveled: null, speed: 0 };
    setLiveInfo(null);
  }
  function updateLive() {
    const L = window.L, map = mapRef.current;
    if (!L || !map || !progressRef.current) return;

    if (!liveLocation || liveLocation.lat == null || liveLocation.lng == null) { clearLive(); return; }

    const raw = [Number(liveLocation.lat), Number(liveLocation.lng)];
    const leg = routed ? activeLeg(raw) : null;

    // No route geometry → just show the vehicle at its raw spot.
    if (!leg) {
      cancelAnim();
      progressRef.current.clearLayers();
      placeBus(raw, null);
      setLiveInfo(null);
      return;
    }

    const { traveled } = projectTravel(leg, { lat: raw[0], lng: raw[1] });
    const now = performance.now();

    // Speed (EMA) from how far we've advanced along the route per second.
    const s = sampleRef.current;
    if (s.traveled != null && s.t) {
      const dt = (now - s.t) / 1000;
      if (dt > 0.3) { const inst = Math.max(0, (traveled - s.traveled) / dt); s.speed = s.speed ? s.speed * 0.5 + inst * 0.5 : inst; }
    }
    s.traveled = traveled; s.t = now;
    const moving = s.speed > 0.6;

    // Next stop ahead + ETA.
    const ahead = leg.stops.filter(st => st.cumAt > traveled + 8);
    const nextStop = ahead[0] || null;
    const dest = traveled >= leg.total - 15;
    let etaMin = null;
    if (nextStop) {
      const remain = nextStop.cumAt - traveled;
      const spd = Math.max(s.speed, 2.8); // ~10 km/h floor so ETA is never Infinity
      etaMin = Math.max(1, Math.round(remain / spd / 60));
    }
    setLiveInfo({ next: nextStop ? nextStop.title : null, etaMin, moving, dest });

    // Glide the vehicle from where it is shown to the new spot.
    const fromT = shownTRef.current == null ? traveled : shownTRef.current;
    startAnim(leg, fromT, traveled);
  }

  // Resize the Leaflet canvas when toggling full screen.
  useEffect(() => {
    if (!mapRef.current) return;
    const t = setTimeout(() => { try { mapRef.current.invalidateSize(); } catch { /* noop */ } }, 220);
    return () => clearTimeout(t);
  }, [fullscreen]);

  // Esc exits full screen.
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e) => { if (e.key === 'Escape') setFullscreen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  useEffect(() => {
    let alive = true;
    ensureStyles();
    loadLeaflet().then((L) => {
      if (!alive || !L || !elRef.current || mapRef.current) return;
      const map = L.map(elRef.current, { scrollWheelZoom: true, zoomControl: true }).setView([17.385, 78.4867], 12);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors', maxZoom: 19
      }).addTo(map);
      map.on('click', (e) => { if (clickRef.current) clickRef.current(e.latlng.lat, e.latlng.lng); });
      layerRef.current = L.layerGroup().addTo(map);
      progressRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      setTimeout(() => map.invalidateSize(), 200);
      draw();
      updateLive();
    });
    return () => {
      alive = false; cancelAnim();
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; }
      busRef.current = null; busRotRef.current = null;
    };
    // Re-init when toggling full screen: the map div is re-parented into (and
    // out of) a body-level portal, so Leaflet must bind to the new node.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen]);

  useEffect(() => { draw(); /* eslint-disable-next-line */ }, [JSON.stringify(points), routed]);
  useEffect(() => { updateLive(); /* eslint-disable-next-line */ }, [liveLocation && liveLocation.lat, liveLocation && liveLocation.lng]);

  // A coloured road line with a white casing underneath (the Maps/Zomato look).
  function roadLine(L, layer, latlngs, color, weight) {
    if (!latlngs || latlngs.length < 2) return;
    L.polyline(latlngs, { color: C_CASING, weight: weight + 4, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(layer);
    L.polyline(latlngs, { color, weight, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(layer);
  }

  function draw() {
    const L = window.L, map = mapRef.current, layer = layerRef.current;
    if (!L || !map || !layer) return;
    cancelAnim();
    layer.clearLayers();
    if (progressRef.current) progressRef.current.clearLayers();
    geoRef.current = { pickup: null, drop: null };
    shownTRef.current = null; sampleRef.current = { t: 0, traveled: null, speed: 0 };

    const valid = points.filter(p => p.lat != null && p.lng != null && !isNaN(+p.lat) && !isNaN(+p.lng))
      .map(p => ({ ...p, lat: +p.lat, lng: +p.lng }));
    if (!valid.length) return;

    const pickups = valid.filter(p => p.point_type !== 'drop');
    const drops = valid.filter(p => p.point_type === 'drop');

    // Every pinned stop gets a numbered marker (origin → destination).
    const addMarkers = (list, color) => list.forEach((p, i) => {
      const icon = L.divIcon({
        className: '',
        html: `<div class="tp-pin" style="position:relative;width:28px;height:28px">
                 <span class="tp-pin-ring" style="box-shadow:0 0 0 3px ${color}"></span>
                 <div style="position:relative;background:${color};color:#fff;border:2.5px solid #fff;border-radius:50%;width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,.3)">${i + 1}</div>
               </div>`,
        iconSize: [28, 28], iconAnchor: [14, 14]
      });
      L.marker([p.lat, p.lng], { icon }).addTo(layer)
        .bindPopup(`<b>${(p.title || 'Point').replace(/</g, '')}</b><br/>${p.point_type === 'drop' ? 'Drop' : 'Pickup'}`);
    });
    addMarkers(pickups, C_PICKUP);
    addMarkers(drops, C_DROP);

    // A checkered-flag "finish line" at the very last stop of the route.
    const finalStop = drops.length ? drops[drops.length - 1] : (pickups.length ? pickups[pickups.length - 1] : null);
    if (finalStop) {
      const flag = L.divIcon({ className: '', html: `<div class="tp-flag">🏁</div>`, iconSize: [30, 30], iconAnchor: [15, 15] });
      L.marker([finalStop.lat, finalStop.lng], { icon: flag, zIndexOffset: 500 }).addTo(layer);
    }

    if (!routed) {
      const straight = (list, color) => { if (list.length > 1) L.polyline(list.map(p => [p.lat, p.lng]), { color, weight: 3, opacity: 0.6, dashArray: '6,8', lineCap: 'round' }).addTo(layer); };
      straight(pickups, C_PICKUP); straight(drops, C_DROP);
      try { map.fitBounds(valid.map(p => [p.lat, p.lng]), { padding: [40, 40], maxZoom: 15 }); } catch { /* noop */ }
      return;
    }

    (async () => {
      const [pGeo, dGeo] = await Promise.all([osrmGeo(pickups), osrmGeo(drops)]);
      if (!mapRef.current || !layerRef.current) return;
      const bounds = [];

      const makeLeg = (geo, list, color) => {
        const line = (geo && geo.length) ? geo : (list.length > 1 ? list.map(p => [p.lat, p.lng]) : null);
        if (!line) return null;
        roadLine(L, layer, line, color, 6);
        line.forEach(c => bounds.push(c));
        return buildLeg(line, list.map(p => ({ lat: p.lat, lng: p.lng, title: p.title })));
      };

      geoRef.current.pickup = makeLeg(pGeo, pickups, C_PICKUP);
      geoRef.current.drop = makeLeg(dGeo, drops, C_DROP);

      const fitPts = bounds.length ? bounds : valid.map(p => [p.lat, p.lng]);
      try { map.fitBounds(fitPts, { padding: [50, 50], maxZoom: 16 }); } catch { /* noop */ }

      updateLive(); // geometry ready → paint progress + place the vehicle
    })();
  }

  // ---- render ----
  const chip = routed && liveInfo && (
    <div className="absolute left-1/2 -translate-x-1/2 top-3 z-[1000] inline-flex items-center gap-2 max-w-[90%] rounded-full bg-white/95 backdrop-blur px-3 py-1.5 text-[11px] font-medium text-zinc-700 shadow-lg ring-1 ring-black/10">
      <span className={`size-2 rounded-full shrink-0 ${liveInfo.dest ? 'bg-emerald-500' : liveInfo.moving ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
      <span className="truncate">
        {liveInfo.dest
          ? 'Arriving at destination'
          : liveInfo.next
            ? <>Next stop: <b className="text-zinc-900">{liveInfo.next}</b>{liveInfo.etaMin != null && <span className="text-zinc-500"> · ~{liveInfo.etaMin} min</span>}</>
            : 'On the way'}
        {!liveInfo.moving && !liveInfo.dest && <span className="text-amber-600"> · Stopped</span>}
      </span>
    </div>
  );

  const bodyEl = (
    <div className="relative w-full" style={{ height: fullscreen ? '100dvh' : height }}>
      <div ref={elRef} style={{ height: '100%', width: '100%', borderRadius: fullscreen ? 0 : 10, zIndex: 0 }} className="ring-1 ring-black/5 overflow-hidden bg-zinc-100 shadow-sm" />
      {chip}
      {fullscreen ? (
        <button type="button" onClick={() => setFullscreen(false)} title="Close full map (Esc)"
          className="absolute right-3 z-[1000] inline-flex items-center gap-1.5 rounded-full bg-zinc-900/90 text-white pl-3 pr-3.5 h-10 text-xs font-semibold shadow-lg ring-1 ring-white/20 hover:bg-zinc-900 transition-colors"
          style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}>
          <X className="size-4" /> Close
        </button>
      ) : (
        <button type="button" onClick={() => setFullscreen(true)} title="Open full map"
          className="absolute top-3 right-3 z-[1000] inline-flex items-center justify-center size-9 rounded-md bg-white text-zinc-700 ring-1 ring-black/10 shadow-md hover:bg-zinc-50 hover:text-primary transition-colors">
          <Maximize2 className="size-4" />
        </button>
      )}
    </div>
  );

  if (fullscreen) {
    return createPortal(<div className="fixed inset-0 z-[9999] bg-white">{bodyEl}</div>, document.body);
  }

  return (
    <div>
      {bodyEl}
      {!routed && <p className="text-[10px] text-zinc-400 mt-1.5">Tip: click the map to drop a pin for the active tab, or paste a Google Maps link on a point.</p>}
    </div>
  );
}