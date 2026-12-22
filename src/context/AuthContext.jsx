import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { API_BASE_URL, SERVER_URL } from '../apiConfig';

const AuthContext = createContext(null);

const API_ROOT = API_BASE_URL.replace(/\/api$/, '');

// ---------------------------------------------------------------------
//  Device label the client reports (sent as  X-Device  on every /api call,
//  stored once on the session, shown in Activity Logs).
//
//   • React Native Android app (WebView wrapper): the wrapper injects
//     window.__SMARTEDZ_DEVICE__ with the real brand + model from
//     react-native-device-info (see notes) — that always wins.
//   • Plain mobile-web browser: filled from Client Hints (model code) when
//     the browser exposes it.
//   • Desktop web: stays blank, and the server falls back to the OS guessed
//     from the User-Agent, so nothing looks empty.
// ---------------------------------------------------------------------
let CLIENT_DEVICE = '';
(function primeClientDevice() {
  try {
    const uad = typeof navigator !== 'undefined' ? navigator.userAgentData : null;
    if (uad && uad.getHighEntropyValues) {
      uad.getHighEntropyValues(['model', 'platform']).then(h => {
        const m = ((h && h.model) || '').trim();
        const p = ((h && h.platform) || '').trim();
        if (m) CLIENT_DEVICE = (p ? `${p} ${m}` : m);   // e.g. "Android 2201116PG"
      }).catch(() => {});
    }
  } catch (_) { /* no Client Hints — fine */ }
})();

function currentDevice() {
  try {
    if (typeof window !== 'undefined' && window.__SMARTEDZ_DEVICE__) {
      return String(window.__SMARTEDZ_DEVICE__).slice(0, 80);
    }
  } catch (_) {}
  return CLIENT_DEVICE ? CLIENT_DEVICE.slice(0, 80) : '';
}

// ---------------------------------------------------------------------
//  Accurate location (one-time, with the user's permission)
//
//  IP geolocation only knows the ISP's city (often a neighbouring town).
//  Right after login we ask the browser for the device's real location,
//  turn the coordinates into a city with a free, keyless reverse-geocoder
//  (BigDataCloud — the call runs in the user's browser, not our server),
//  and post that city to overwrite the IP guess on this session.
//
//  Fully best-effort: no geolocation support, a denied permission, or any
//  network error just leaves the IP-based city in place.
// ---------------------------------------------------------------------
function captureAccurateLocation(sessionId) {
  try {
    if (typeof navigator === 'undefined' || !navigator.geolocation || !sessionId) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        (async () => {
          try {
            const { latitude, longitude } = pos.coords;
            const r = await fetch(
              `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`
            );
            const g = await r.json();
            const city = String(g.city || g.locality || g.principalSubdivision || '').trim();
            if (!city) return;
            // The fetch interceptor adds the token + X-Session-Id automatically.
            fetch(`${API_BASE_URL}/presence/location`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ session_id: sessionId, city })
            }).catch(() => {});
          } catch (_) { /* reverse-geocode failed — keep the IP city */ }
        })();
      },
      () => { /* permission denied / unavailable — keep the IP city */ },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
    );
  } catch (_) {}
}

// Prompt for location at most once per session id — so a page reload (where
// the user is restored from storage and login() never runs) still asks, but
// we don't nag on every reload. Runs on fresh login AND on session restore.
function runLocationCapture(sessionId) {
  if (!sessionId) return;
  try {
    if (localStorage.getItem('smartedz_geo_sid') === String(sessionId)) return;
    localStorage.setItem('smartedz_geo_sid', String(sessionId));
  } catch (_) {}
  captureAccurateLocation(sessionId);
}

// ---------------------------------------------------------------------
//  Token interceptor (installed once, app-wide)
//
//  Every request that goes to OUR backend automatically gets the login
//  token attached as  Authorization: Bearer <token>.  Components keep
//  calling fetch() exactly as they do today — they don't need to change.
//
//  If the backend ever answers 401 (token missing / expired) for one of
//  our API calls, the session is cleared and the user is sent to /login.
//  The login call itself is exempt so a failed login just shows its own
//  error instead of bouncing the page.
// ---------------------------------------------------------------------
function installFetchInterceptor() {
  if (typeof window === 'undefined' || window.__smartedzFetchPatched) return;
  window.__smartedzFetchPatched = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const isOurApi = url.startsWith(API_BASE_URL) || url.startsWith(SERVER_URL) || url.startsWith(API_ROOT);
    const isLogin = url.endsWith('/login');

    if (isOurApi) {
      const tok = localStorage.getItem('smartedz_token');
      const headers = new Headers(
        (init && init.headers) ||
        (typeof input !== 'string' && input && input.headers) ||
        {}
      );
      if (tok && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${tok}`);
      const sid = localStorage.getItem('smartedz_session_id');
      if (sid && !headers.has('X-Session-Id')) headers.set('X-Session-Id', sid);
      const dev = currentDevice();
      if (dev && !headers.has('X-Device')) headers.set('X-Device', dev);
      init = { ...init, headers };
    }

    const res = await originalFetch(input, init);

    if (isOurApi && res.status === 401 && !isLogin) {
      localStorage.removeItem('smartedz_user');
      localStorage.removeItem('smartedz_token');
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    }
    return res;
  };
}

// Install immediately at module load so even the earliest call is covered.
installFetchInterceptor();

export function AuthProvider({ children }) {
  const [user, setUser]   = useState(null);
  const [token, setToken] = useState(null);

  // Track whether we are still checking local storage on first load.
  const [isInitializing, setIsInitializing] = useState(true);

  const [institutions, setInstitutions] = useState([]);
  const [usersList, setUsersList]       = useState([]);

  // -------- restore session from localStorage on first load --------
  useEffect(() => {
    const savedUser  = localStorage.getItem('smartedz_user');
    const savedToken = localStorage.getItem('smartedz_token');

    if (savedUser && savedToken) {
      try {
        setUser(JSON.parse(savedUser));
        setToken(savedToken);
        // Already-signed-in user (restored from storage): still ask for the
        // real location once for this session, since login() didn't run.
        runLocationCapture(localStorage.getItem('smartedz_session_id'));
      } catch { /* ignore parse error */ }
    }

    setIsInitializing(false);
  }, []);

  // Write the user to localStorage without letting an oversized profile
  // picture (base64) crash the app on a quota error — the picture still
  // lives in memory for this session and is re-fetched on the next load.
  const persistUser = (u) => {
    try { localStorage.setItem('smartedz_user', JSON.stringify(u)); }
    catch (e) { /* quota exceeded — keep it in memory only */ }
  };

  // -------- merge new fields into the logged-in user (keeps token) ----
  //  Used by the Profile screen after an edit, and by the hydration
  //  effect below. This is what keeps the sidebar / header avatar in
  //  sync everywhere without a re-login.
  const updateUser = useCallback((partial) => {
    if (!partial) return;
    setUser(prev => {
      const merged = { ...(prev || {}), ...partial };
      persistUser(merged);
      return merged;
    });
  }, []);

  // -------- login / logout ---------------------------------------
  const login = (newUser, newToken, newSessionId) => {
    setUser(newUser);
    setToken(newToken);
    persistUser(newUser);
    localStorage.setItem('smartedz_token', newToken);
    try {
      if (newSessionId) {
        localStorage.setItem('smartedz_session_id', String(newSessionId));
        // Ask for the real location once, right after sign-in, and update the
        // session's city with it (best-effort — denial keeps the IP city).
        runLocationCapture(newSessionId);
      } else {
        localStorage.removeItem('smartedz_session_id');
      }
    } catch (_) { /* ignore */ }
  };

  const logout = () => {
    // Record the EXACT logout time before we drop the token. keepalive lets
    // this request finish even though we redirect away immediately. The fetch
    // interceptor attaches the token + X-Session-Id automatically.
    try {
      const sid = localStorage.getItem('smartedz_session_id');
      fetch(`${API_BASE_URL}/presence/logout`, {
        method: 'POST', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sid || null })
      }).catch(() => {});
    } catch (_) { /* best-effort */ }
    setUser(null);
    setToken(null);
    setInstitutions([]);
    setUsersList([]);
    localStorage.removeItem('smartedz_user');
    localStorage.removeItem('smartedz_token');
    localStorage.removeItem('smartedz_session_id');
    window.location.href = '/login';
  };

  // -------- Hydrate the full user (incl. profile_pic) after login -----
  //  The login response and the light /admin/data query don't carry the
  //  profile picture, so the stored `user` only has the basics and the
  //  sidebar falls back to the initial. Here we pull the complete record
  //  once (the same endpoint the Profile page uses) and merge in the
  //  display fields, so the avatar shows up app-wide on every load.
  useEffect(() => {
    if (!user?.id) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/profile/${user.id}`);
        if (!res.ok) return;
        const data = await res.json();
        const p = data && data.user ? data.user : data;   // GET returns the record; PUT returns { user }
        if (!alive || !p) return;
        const patch = {};
        ['name', 'email', 'username', 'profile_pic'].forEach(k => {
          if (p[k] !== undefined) patch[k] = p[k];
        });
        if (Object.keys(patch).length) updateUser(patch);
      } catch (e) { /* silent — sidebar just keeps the initial until next load */ }
    })();
    return () => { alive = false; };
    // Runs once per login / session-restore (user id change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // -------- Developer-only: refresh institutions + global user list ----
  const refreshData = useCallback(async () => {
    if (!user || user.role !== 'Developer') return;
    try {
      const res = await fetch(`${API_BASE_URL}/developer/data`);
      const json = await res.json();
      setInstitutions(json.institutions || []);
      setUsersList(json.users || []);
    } catch (err) {
      console.error('refreshData error:', err);
    }
  }, [user]);

  useEffect(() => {
    if (user?.role === 'Developer') refreshData();
  }, [user, refreshData]);

  // Do not render the app until initialization is complete.
  if (isInitializing) {
    return null;
  }

  return (
    <AuthContext.Provider value={{
      user, token,
      API_URL: API_ROOT,
      API_BASE_URL,
      login, logout, updateUser, setUser,
      institutions, usersList, refreshData
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);