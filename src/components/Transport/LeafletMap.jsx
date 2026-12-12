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

// Colours — pickup (brand blue), drop (accent orange), and the muted
// "already travelled" grey used for the completed part of a live trip.
const C_PICKUP = '#3284c7';
const C_DROP   = '#f29132';
const C_DONE   = '#b4bdc7';   // travelled portion (greyed, like Zomato/Swiggy)
const C_CASING = '#ffffff';   // white road casing underneath the coloured line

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
  @keyframes busBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}
  @keyframes busRing{0%{transform:scale(.5);opacity:.55}100%{transform:scale(2.2);opacity:0}}
  .live-bus-wrap{position:relative;display:flex;align-items:center;justify-content:center;width:40px;height:40px}
  .live-bus-ring{position:absolute;width:40px;height:40px;border-radius:50%;background:rgba(50,132,199,.35);animation:busRing 1.6s ease-out infinite}
  .live-bus-core{position:relative;width:30px;height:30px;border-radius:50%;background:#fff;border:2px solid ${C_PICKUP};display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.28);animation:busBob 1s ease-in-out infinite}
  .live-bus-core span{font-size:17px;line-height:1}
  .leaflet-marker-icon.live-bus{transition:transform 1.1s linear}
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

// --- Progress geometry: split a polyline at the point nearest the bus ------
// Returns { done, rest, snap, dist } where `done` is the travelled part up to
// the bus and `rest` is what's still ahead. Uses a flat (equirectangular)
// projection — more than accurate enough at city scale.
function projectOnSegment(plat, plng, alat, alng, blat, blng) {
  const kx = Math.cos((plat * Math.PI) / 180) || 1; // lng degrees are shorter
  const ax = alng * kx, ay = alat, bx = blng * kx, by = blat, px = plng * kx, py = plat;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const sx = ax + dx * t, sy = ay + dy * t;
  const ddx = px - sx, ddy = py - sy;
  return { t, dist: Math.sqrt(ddx * ddx + ddy * ddy), lat: sy, lng: sx / kx };
}

function splitAtBus(line, pt) {
  if (!line || line.length < 2 || !pt) return null;
  let best = { dist: Infinity, i: 0, snap: line[0] };
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const r = projectOnSegment(pt.lat, pt.lng, a[0], a[1], b[0], b[1]);
    if (r.dist < best.dist) best = { dist: r.dist, i, snap: [r.lat, r.lng] };
  }
  const done = [...line.slice(0, best.i + 1), best.snap];
  const rest = [best.snap, ...line.slice(best.i + 1)];
  return { done, rest, snap: best.snap, dist: best.dist };
}

export default function LeafletMap({ points = [], onMapClick, height = 520, routed = false, liveLocation = null }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);      // markers + base route lines
  const progressRef = useRef(null);   // "travelled" overlay (redrawn as the bus moves)
  const busRef = useRef(null);
  const geoRef = useRef({ pickup: null, drop: null }); // drawn geometry, for progress
  const clickRef = useRef(onMapClick);
  useEffect(() => { clickRef.current = onMapClick; }, [onMapClick]);

  const [fullscreen, setFullscreen] = useState(false);

  // Resize the Leaflet canvas whenever we enter/leave full screen so the tiles
  // fill the new box (Leaflet needs an explicit invalidateSize after a resize).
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
      progressRef.current = L.layerGroup().addTo(map); // above base, below bus
      mapRef.current = map;
      setTimeout(() => map.invalidateSize(), 200);
      draw();
      updateLive();
    });
    return () => { alive = false; if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; } busRef.current = null; };
    // Re-init when toggling full screen: the map div is re-parented into (and
    // out of) a body-level portal, so Leaflet must bind to the new node.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen]);

  useEffect(() => { draw(); /* eslint-disable-next-line */ }, [JSON.stringify(points), routed]);
  useEffect(() => { updateLive(); /* eslint-disable-next-line */ }, [liveLocation && liveLocation.lat, liveLocation && liveLocation.lng]);

  function busIcon(L) {
    return L.divIcon({
      className: '',
      html: `<div class="live-bus-wrap"><span class="live-bus-ring"></span><span class="live-bus-core"><span>🚌</span></span></div>`,
      iconSize: [40, 40], iconAnchor: [20, 20]
    });
  }

  // A coloured road line with a white casing underneath (the Zomato/Maps look).
  function roadLine(L, layer, latlngs, color, weight) {
    if (!latlngs || latlngs.length < 2) return;
    L.polyline(latlngs, { color: C_CASING, weight: weight + 4, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(layer);
    L.polyline(latlngs, { color, weight, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(layer);
  }

  // Redraw the "already travelled" grey overlay + position the bus (snapped to
  // the road). Called whenever the live location changes — cheap, never touches
  // the markers or the base route.
  function updateLive() {
    const L = window.L, map = mapRef.current;
    if (!L || !map || !progressRef.current) return;
    progressRef.current.clearLayers();

    if (!liveLocation || liveLocation.lat == null || liveLocation.lng == null) {
      if (busRef.current) { map.removeLayer(busRef.current); busRef.current = null; }
      return;
    }

    let ll = [Number(liveLocation.lat), Number(liveLocation.lng)];

    // When we have route geometry, snap the bus to the nearest line and grey
    // out the part behind it so the map shows what's already been covered.
    if (routed) {
      const lines = [
        { key: 'pickup', geo: geoRef.current.pickup },
        { key: 'drop',   geo: geoRef.current.drop },
      ].filter(x => x.geo && x.geo.length >= 2);

      let nearest = null;
      for (const ln of lines) {
        const s = splitAtBus(ln.geo, { lat: ll[0], lng: ll[1] });
        if (s && (!nearest || s.dist < nearest.dist)) nearest = { ...s, key: ln.key };
      }
      if (nearest) {
        ll = nearest.snap; // clean: bus sits on the road
        // Grey the travelled part on top of the coloured base line.
        L.polyline(nearest.done, { color: C_DONE, weight: 6, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(progressRef.current);
      }
    }

    if (!busRef.current) {
      busRef.current = L.marker(ll, { icon: busIcon(L), zIndexOffset: 1000 }).addTo(map);
      const el = busRef.current.getElement(); if (el) el.classList.add('live-bus');
    } else {
      busRef.current.setLatLng(ll);
    }
  }

  function draw() {
    const L = window.L, map = mapRef.current, layer = layerRef.current;
    if (!L || !map || !layer) return;
    layer.clearLayers();
    geoRef.current = { pickup: null, drop: null };

    const valid = points.filter(p => p.lat != null && p.lng != null && !isNaN(+p.lat) && !isNaN(+p.lng))
      .map(p => ({ ...p, lat: +p.lat, lng: +p.lng }));
    if (!valid.length) { if (progressRef.current) progressRef.current.clearLayers(); return; }

    const pickups = valid.filter(p => p.point_type !== 'drop');
    const drops = valid.filter(p => p.point_type === 'drop');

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

    if (!routed) {
      const straight = (list, color) => {
        if (list.length > 1) L.polyline(list.map(p => [p.lat, p.lng]), { color, weight: 3, opacity: 0.6, dashArray: '6,8', lineCap: 'round' }).addTo(layer);
      };
      straight(pickups, C_PICKUP); straight(drops, C_DROP);
      try { map.fitBounds(valid.map(p => [p.lat, p.lng]), { padding: [40, 40], maxZoom: 15 }); } catch { /* noop */ }
      if (progressRef.current) progressRef.current.clearLayers();
      return;
    }

    (async () => {
      const [pGeo, dGeo] = await Promise.all([osrmGeo(pickups), osrmGeo(drops)]);
      if (!mapRef.current || !layerRef.current) return;
      const bounds = [];

      const drawLine = (geo, list, color) => {
        let line = null;
        if (geo && geo.length) line = geo;
        else if (list.length > 1) line = list.map(p => [p.lat, p.lng]);
        if (!line) return null;
        roadLine(L, layer, line, color, 6);
        line.forEach(c => bounds.push(c));
        return line;
      };

      geoRef.current.pickup = drawLine(pGeo, pickups, C_PICKUP);
      geoRef.current.drop   = drawLine(dGeo, drops, C_DROP);

      const fitPts = bounds.length ? bounds : valid.map(p => [p.lat, p.lng]);
      try { map.fitBounds(fitPts, { padding: [50, 50], maxZoom: 16 }); } catch { /* noop */ }

      // Geometry is ready — paint the travelled overlay + place the bus.
      updateLive();
    })();
  }

  // The map + its overlay controls. Reused inline and inside the portal so the
  // same markup drives both states.
  const body = (
    <div className="relative w-full" style={{ height: fullscreen ? '100dvh' : height }}>
      <div ref={elRef} style={{ height: '100%', width: '100%', borderRadius: fullscreen ? 0 : 10, zIndex: 0 }} className="ring-1 ring-black/5 overflow-hidden bg-zinc-100 shadow-sm" />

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

  // Full screen is rendered through a body-level portal so it covers the whole
  // device viewport, even when an ancestor uses a CSS transform (which would
  // otherwise trap a `position: fixed` box inside the content area).
  if (fullscreen) {
    return createPortal(
      <div className="fixed inset-0 z-[9999] bg-white">{body}</div>,
      document.body
    );
  }

  return (
    <div>
      {body}
      {!routed && <p className="text-[10px] text-zinc-400 mt-1.5">Tip: click the map to drop a pin for the active tab, or paste a Google Maps link on a point.</p>}
    </div>
  );
}