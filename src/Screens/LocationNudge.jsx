import React, { useEffect, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { API_BASE_URL } from '../apiConfig';

// =====================================================================
//  LocationNudge — gentle in-app prompt to enable exact-city tracking
//
//  Why this exists: a website can request location, but it CANNOT force
//  the browser's native "Allow?" popup to reappear once a user has chosen.
//  So for users who blocked it (or never decided), this banner is the
//  honest "ask again" — it detects the state via the Permissions API and
//    • state 'granted'  -> renders nothing (already exact).
//    • state 'prompt'   -> shows an "Allow location" button that raises the
//                          real popup (a button click is a user gesture).
//    • state 'denied'   -> we can't re-popup, so it shows the steps to turn
//                          it back on. Their city stays approximate until then.
//  Dismissible per browser session, so it never nags.
//
//  Drop <LocationNudge /> once anywhere inside your signed-in app (e.g. in
//  your main layout). It positions itself (fixed) and needs no props.
//  Adjust the apiConfig import path above to match where you place the file.
// =====================================================================

// Resolve the device's real city (free, keyless reverse-geocode in the
// browser) and store it on the current session — same endpoint login uses.
async function sendCityFromCoords(lat, lng) {
  try {
    const r = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`
    );
    const g = await r.json();
    const city = String(g.city || g.locality || g.principalSubdivision || '').trim();
    if (!city) return;
    const sid = localStorage.getItem('smartedz_session_id');
    // The fetch interceptor attaches the token + X-Session-Id automatically.
    fetch(`${API_BASE_URL}/presence/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sid, city })
    }).catch(() => {});
  } catch (_) { /* best-effort */ }
}

export default function LocationNudge() {
  const [state, setState] = useState(null); // 'granted' | 'denied' | 'prompt' | null
  const [dismissed, setDismissed] = useState(() => {
    try { return sessionStorage.getItem('smartedz_loc_nudge_dismissed') === '1'; } catch (_) { return false; }
  });

  // Watch the live geolocation permission state (auto-hides when granted).
  useEffect(() => {
    let perm = null;
    try {
      if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' })
          .then(p => { perm = p; setState(p.state); p.onchange = () => setState(p.state); })
          .catch(() => setState(null));
      } else {
        setState(null);   // Permissions API unsupported — stay hidden
      }
    } catch (_) { setState(null); }
    return () => { if (perm) perm.onchange = null; };
  }, []);

  const enable = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => sendCityFromCoords(pos.coords.latitude, pos.coords.longitude),
      () => {},
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
    );
  };

  const dismiss = () => {
    setDismissed(true);
    try { sessionStorage.setItem('smartedz_loc_nudge_dismissed', '1'); } catch (_) {}
  };

  // Only nudge when location isn't granted (and not dismissed / undetectable).
  if (dismissed || state === 'granted' || state == null) return null;

  const blocked = state === 'denied';
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[90] w-[min(92vw,34rem)] animate-in fade-in slide-in-from-bottom-2 duration-300">
      <div className="bg-white rounded-lg ring-1 ring-black/10 shadow-lg px-4 py-3 flex items-start gap-3">
        <div className="size-8 rounded-lg bg-primary/10 text-primary ring-1 ring-inset ring-primary/20 flex items-center justify-center shrink-0">
          <MapPin className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          {blocked ? (
            <>
              <p className="text-sm font-semibold text-zinc-900">Location is turned off</p>
              <p className="text-[13px] text-zinc-500 mt-0.5 leading-relaxed">
                Your city is shown approximately. To show your exact city, tap the site icon in the
                address bar &rarr; Location &rarr; Allow, then reload.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-zinc-900">Show your exact city?</p>
              <p className="text-[13px] text-zinc-500 mt-0.5 leading-relaxed">
                Allow location so your activity shows the correct city instead of an approximate one.
              </p>
              <button onClick={enable}
                className="mt-2 h-8 px-3 bg-primary hover:bg-primary/90 text-white rounded-md text-xs font-semibold shadow-sm transition-colors">
                Allow location
              </button>
            </>
          )}
        </div>
        <button onClick={dismiss} title="Dismiss"
          className="text-zinc-400 hover:text-zinc-700 p-1 rounded-md hover:bg-zinc-100 shrink-0 transition-colors">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}