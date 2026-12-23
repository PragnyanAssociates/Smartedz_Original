import React, { useState, useEffect, useMemo, useRef } from 'react';
import { API_BASE_URL } from '../apiConfig';
import { MODULES } from './Modules';
import {
  Users as UsersIcon, Clock, LogIn, LogOut, Calendar as CalIcon,
  ChevronLeft, ChevronRight, ChevronDown, User, Loader2, Circle, Wifi, WifiOff,
  ArrowLeft, UserX, X as XIcon, Search
} from 'lucide-react';

// =====================================================================
//  ActivityLogsTab  (Super-Admin only — one school)
// =====================================================================

// ---- date helpers (IST-aware) --------------------------------------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;          // m is 0-based
const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const firstWeekday = (y, m) => new Date(y, m, 1).getDay();        // 0=Sun
const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const WD = ['SU','MO','TU','WE','TH','FR','SA'];

const toIST = (val) => {
  if (!val) return null;
  let s = String(val).trim();
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) s = s.replace(' ', 'T') + 'Z';
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
};
const msOf = (val) => { const d = toIST(val); return d ? d.getTime() : null; };
const istDayOf = (val) => {
  const d = toIST(val);
  return d ? d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : null;
};
const fmtTime = (val) => {
  const d = toIST(val); if (!d) return '—';
  return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
};
const fmtDateLong = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const fmtDur = (secs) => {
  secs = Math.max(0, Math.round(Number(secs) || 0));
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m`;
  return `${s}s`;
};
const deviceOf = (ua) => {
  const s = (ua || '').toLowerCase();
  if (!s) return 'Unknown device';
  // Native mobile apps (React Native / mobile HTTP clients) rarely say
  // "android"/"iphone" in the UA — they look like okhttp / CFNetwork.
  if (/okhttp|smartedz.*android|dalvik/.test(s)) return 'Android app';
  if (/cfnetwork|darwin/.test(s)) return 'iOS app';
  // Tablets (an Android UA WITHOUT "mobile" is a tablet).
  if (/ipad/.test(s)) return 'iPad';
  if (/tablet|silk|kindle|playbook/.test(s)) return 'Tablet';
  if (/android(?!.*mobile)/.test(s)) return 'Android tablet';
  // Phones.
  if (/android/.test(s)) return 'Android';
  if (/iphone|ipod/.test(s)) return 'iPhone';
  // Desktops.
  if (/windows nt|windows/.test(s)) return 'Windows';
  if (/mac os|macintosh/.test(s)) return 'Mac';
  if (/cros/.test(s)) return 'ChromeOS';
  if (/linux/.test(s)) return 'Linux';
  return 'Browser';
};
// What to show on a session row: the real device name the app sent (e.g.
// "Xiaomi M2102 / Poco") when present, else the OS guessed from the UA; then
// the approximate city when we have one. "Device · City".
const deviceLine = (s) => {
  const dev = (s.device && String(s.device).trim()) || deviceOf(s.user_agent);
  const city = s.city && String(s.city).trim();
  return city ? `${dev} · ${city}` : dev;
};
const verbColor = (verb) => {
  if (verb === 'Created') return 'bg-emerald-50 text-emerald-700 ring-emerald-600/20';
  if (verb === 'Updated') return 'bg-amber-50 text-amber-700 ring-amber-600/20';
  if (verb === 'Deleted') return 'bg-red-50 text-red-700 ring-red-600/20';
  if (verb === 'Signed in') return 'bg-primary/10 text-primary ring-primary/20';
  if (verb === 'Signed out') return 'bg-zinc-100 text-zinc-600 ring-zinc-300';
  return 'bg-zinc-100 text-zinc-600 ring-zinc-300';
};

// Module display names come from the Modules registry (the same list the
// sidebar + permissions use) and, when the Super Admin has set one in Menu
// Settings, the ALIAS wins. A request path segment maps to a registry
// module_name here; that name resolves to alias -> registry label.
const MOD_BY_NAME = {};
MODULES.forEach(m => { MOD_BY_NAME[m.module_name] = m; });

const SEG_TO_MODULE = {
  homework: 'Homework',
  exams: 'Exams', 'exam-schedules': 'Exams', attempts: 'Exams',
  'study-materials': 'StudyMaterials',
  labs: 'DigitalLabs',
  'online-classes': 'OnlineClasses',
  ptm: 'PTM',
  meals: 'Meals',
  gallery: 'Gallery',
  transport: 'Transport',
  // Everything under the Manage Logins screen.
  users: 'Manage Logins', roles: 'Manage Logins', permissions: 'Manage Logins',
  classes: 'Manage Logins', subjects: 'Manage Logins', 'academic-years': 'Manage Logins',
  promotion: 'Manage Logins', 'module-order': 'Manage Logins',
  attendance: 'Attendance',
  timetable: 'Timetable',
  fee: 'FeeManagement', fees: 'FeeManagement',
  expenses: 'DailyExpenses',
  inventory: 'InventoryAssets', assets: 'InventoryAssets',
  library: 'Library',
  admissions: 'Admissions',
  syllabus: 'Syllabus',
  groups: 'GroupChat',
  notifications: 'Notifications',
  support: 'Support',
  reports: 'Reports',
  performance: 'Performance',
  alumni: 'Alumni',
  smarty: 'SmartyAdmin'
};
// Background plumbing — not a real user action, so it's hidden from the feed.
const HIDDEN_SEGS = new Set(['fcm', 'token', 'push']);
// Fallback labels for segments not tied to a sidebar module.
const FALLBACK_LABELS = { login: 'Auth', presence: 'Auth', profile: 'Profile' };

const segOf = (path) => {
  const rest = String(path || '')
    .replace(/^\/?api\//, '').replace(/^\/?admin\//, '').replace(/^\/+/, '');
  return (rest.split('?')[0].split('/').filter(Boolean)[0] || '').toLowerCase();
};
const isHiddenActivity = (a) => HIDDEN_SEGS.has(segOf(a.path));

// -> { verb, module, target } or null (hidden). aliasMap: module_name -> alias.
function activityLabel(a, aliasMap) {
  const method = a.method || '';
  const verb = a.verb || (method === 'POST' ? 'Created'
    : (method === 'PUT' || method === 'PATCH') ? 'Updated'
    : method === 'DELETE' ? 'Deleted' : (method || 'Action'));
  const rest = String(a.path || '')
    .replace(/^\/?api\//, '').replace(/^\/?admin\//, '').replace(/^\/+/, '');
  const segs = rest.split('?')[0].split('/').filter(Boolean);
  const seg = (segs[0] || '').toLowerCase();
  if (HIDDEN_SEGS.has(seg)) return null;
  const modName = SEG_TO_MODULE[seg];
  let module;
  if (modName) {
    module = (aliasMap && aliasMap[modName]) ||
      (MOD_BY_NAME[modName] && MOD_BY_NAME[modName].label) || modName;
  } else {
    module = FALLBACK_LABELS[seg] || a.module ||
      (seg ? seg.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'App');
  }
  const idSeg = segs.slice(1).find(s => /^\d+$/.test(s));
  return { verb, module, target: idSeg ? `#${idSeg}` : '' };
}

// Role-specific identity line: student -> class/section/roll,
// teacher -> subjects, everyone else -> (nothing; role is shown already).
function userDetailLine(fullUser, role, maps) {
  if (!fullUser) return '';
  const r = (role || '').toLowerCase();
  if (r === 'student') {
    const c = maps.classesById[fullUser.class_id];
    const cls = c ? `${c.className}${c.section ? ' - ' + c.section : ''}` : (fullUser.section || '');
    const parts = [];
    if (cls) parts.push(cls);
    if (fullUser.roll_no) parts.push(`Roll ${fullUser.roll_no}`);
    return parts.join(' · ');
  }
  if (r.includes('teacher')) {
    const ids = maps.teacherSubjects[fullUser.id] || maps.teacherSubjects[String(fullUser.id)] || [];
    const names = ids.map(id => maps.subjectsById[id] && maps.subjectsById[id].name).filter(Boolean);
    return names.join(', ');
  }
  return '';
}
// Overview row filter: name/roll search + (students only) class + section.
function userMatches(u, opt) {
  const id = String(u.user_id != null ? u.user_id : u.id);
  const fu = opt.maps.usersById[id];
  const q = (opt.search || '').trim().toLowerCase();
  if (q) {
    const name = (u.name || '').toLowerCase();
    // Roll search: match the stored roll with or without leading zeros, so
    // "2", "02" and "002" all find Roll 02. Works whatever role is selected.
    const rollRaw = (fu && fu.roll_no != null) ? String(fu.roll_no).toLowerCase() : '';
    const qn = q.replace(/^0+/, ''), rn = rollRaw.replace(/^0+/, '');
    const rollHit = rollRaw !== '' && (rollRaw.includes(q) || (qn !== '' && rn.includes(qn)));
    if (!name.includes(q) && !rollHit) return false;
  }
  if (opt.isStudentRole && (opt.classFilter || opt.sectionFilter)) {
    const c = fu ? opt.maps.classesById[fu.class_id] : null;
    if (opt.classFilter && String((c && c.className) || '') !== opt.classFilter) return false;
    if (opt.sectionFilter && String((c && c.section) || '') !== opt.sectionFilter) return false;
  }
  return true;
}
function buildMaps(data) {
  const classesById = {}; (data.classes || []).forEach(c => { classesById[c.id] = c; });
  const subjectsById = {}; (data.subjects || []).forEach(s => { subjectsById[s.id] = s; });
  const usersById = {}; (data.users || []).forEach(u => { usersById[String(u.id)] = u; });
  return { classesById, subjectsById, usersById, teacherSubjects: data.teacherSubjects || {} };
}

const EMPTY_TOTALS = { logins: 0, active_seconds: 0, actions: 0, users: 0, online_now: 0, devices_now: 0 };
const REFRESH_MS = 8000;   // silent auto-refresh interval — matches the Dashboard's
                           // 8s "Users Online" poll so the two counts stay in step

// Natural, number-aware compare (so "Class 2" sorts before "Class 10"),
// matching the Class tab.
const natCmp = (a, b) =>
  String(a == null ? '' : a).localeCompare(String(b == null ? '' : b), undefined, { numeric: true, sensitivity: 'base' });

// ---- shared bits ----------------------------------------------------
function Avatar({ pic, size = 'size-9', onClick }) {
  const cls = `${size} rounded-full bg-zinc-100 ring-1 ring-black/5 overflow-hidden shrink-0 flex items-center justify-center text-zinc-400`;
  const inner = pic ? <img src={pic} alt="" className="size-full object-cover" /> : <User className="size-4" />;
  if (onClick && pic) {
    return <button type="button" onClick={onClick} title="Click to enlarge" className={`${cls} cursor-zoom-in hover:ring-primary/40 transition`}>{inner}</button>;
  }
  return <div className={cls}>{inner}</div>;
}
function OnlineDot() {
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600">
      <Circle className="size-2 fill-emerald-500 text-emerald-500" /> online
    </span>
  );
}
// Full-screen image viewer.
function Lightbox({ src, name, onClose }) {
  if (!src) return null;
  return (
    <div className="fixed inset-0 z-[80] bg-black/75 flex items-center justify-center p-4 sm:p-8" onClick={onClose}>
      <button onClick={onClose} className="absolute top-4 right-4 text-white/80 hover:text-white"><XIcon className="size-7" /></button>
      <figure className="flex flex-col items-center gap-3" onClick={e => e.stopPropagation()}>
        <img src={src} alt={name || ''} className="max-h-[82vh] max-w-[92vw] rounded-xl ring-4 ring-white/15 object-contain" />
        {name && <figcaption className="text-white/90 text-sm font-medium">{name}</figcaption>}
      </figure>
    </div>
  );
}

function Card({ icon: Icon, tone, label, value }) {
  const tones = {
    emerald: 'bg-emerald-50 text-emerald-600 ring-emerald-600/20',
    primary: 'bg-primary/10 text-primary ring-primary/20',
    amber:   'bg-amber-50 text-amber-600 ring-amber-600/20',
    zinc:    'bg-zinc-100 text-zinc-600 ring-zinc-300'
  };
  return (
    <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm px-3.5 py-2.5 flex items-center gap-3">
      <div className={`size-9 rounded-lg flex items-center justify-center ring-1 ring-inset shrink-0 ${tones[tone]}`}>
        <Icon className="size-4.5" />
      </div>
      <div className="min-w-0">
        <div className="text-lg font-bold text-zinc-900 tabular-nums leading-tight">{value}</div>
        <div className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider truncate">{label}</div>
      </div>
    </div>
  );
}

function PeriodControls({ period, setPeriod, selectedDate, setSelectedDate,
                          calYear, calMonth, stepMonth, customFrom, setCustomFrom,
                          customTo, setCustomTo }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
      <div className="inline-flex bg-zinc-100/80 p-1 rounded-md shrink-0 self-start">
        {[['daily', 'Daily'], ['monthly', 'Monthly'], ['custom', 'Custom']].map(([k, lbl]) => (
          <button key={k} onClick={() => setPeriod(k)}
            className={`px-3 py-1.5 rounded text-[11px] font-semibold uppercase tracking-wider transition-colors ${
              period === k ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
            }`}>{lbl}</button>
        ))}
      </div>
      {period === 'daily' && (
        <input type="date" value={selectedDate} onChange={e => setSelectedDate(e.target.value)}
          className="h-9 bg-white border border-zinc-200 rounded-md px-3 text-sm shadow-sm outline-none focus:ring-2 focus:ring-primary/20" />
      )}
      {period === 'monthly' && (
        <div className="inline-flex items-center gap-1 h-9 bg-white border border-zinc-200 rounded-md px-2 shadow-sm">
          <button onClick={() => stepMonth(-1)} className="size-6 rounded hover:bg-zinc-100 text-zinc-500 flex items-center justify-center"><ChevronLeft className="size-4" /></button>
          <span className="text-sm font-medium text-zinc-700 w-32 text-center tabular-nums">{MONTHS[calMonth]} {calYear}</span>
          <button onClick={() => stepMonth(1)} className="size-6 rounded hover:bg-zinc-100 text-zinc-500 flex items-center justify-center"><ChevronRight className="size-4" /></button>
        </div>
      )}
      {period === 'custom' && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)}
            className="h-9 bg-white border border-zinc-200 rounded-md px-3 text-sm shadow-sm outline-none focus:ring-2 focus:ring-primary/20" />
          <span className="text-zinc-400 text-sm">to</span>
          <input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)}
            className="h-9 bg-white border border-zinc-200 rounded-md px-3 text-sm shadow-sm outline-none focus:ring-2 focus:ring-primary/20" />
        </div>
      )}
    </div>
  );
}

// A session row + its actions (newest first).
function SessionRow({ s, acts, openForced, open, onToggle, resolve }) {
  const show = openForced || open;
  return (
    <div>
      <button onClick={onToggle}
        className={`w-full text-left px-4 py-3 flex items-center gap-3 transition-colors ${
          s.online ? 'bg-emerald-50/60 hover:bg-emerald-50' : 'hover:bg-zinc-50/60'
        }`}>
        <div className="min-w-0 flex-1 text-[12px] text-zinc-600 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1 font-medium text-zinc-800"><LogIn className="size-3.5 text-emerald-500" /> {fmtTime(s.started_at)}</span>
          <span className="inline-flex items-center gap-1"><LogOut className="size-3.5 text-red-400" /> {s.ended_at ? fmtTime(s.ended_at) : (s.online ? 'active now' : fmtTime(s.last_seen))}</span>
          <span className="inline-flex items-center gap-1"><Clock className="size-3.5 text-zinc-400" /> {fmtDur(s.active_seconds)}</span>
          <span className="text-zinc-400">{deviceLine(s)}</span>
          {s.end_reason === 'idle' && <span className="text-[10px] text-amber-500">(auto-closed)</span>}
        </div>
        <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-primary">
          {acts.length} action{acts.length === 1 ? '' : 's'}
          {!openForced && <ChevronDown className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />}
        </span>
      </button>
      {show && (
        <div className="bg-zinc-50/40 border-t border-zinc-100">
          {acts.length === 0 ? (
            <p className="px-4 py-3 text-center text-[11px] text-zinc-400 italic">No create / edit / delete actions in this session.</p>
          ) : (
            <div className="divide-y divide-zinc-100">
              {acts.map(a => {
                const r = resolve ? resolve(a) : activityLabel(a);
                if (!r) return null;
                const { verb, module, target } = r;
                return (
                  <div key={a.id} className="px-4 py-2 flex items-center gap-3">
                    <span className="text-[11px] text-zinc-400 tabular-nums w-16 shrink-0">{fmtTime(a.created_at)}</span>
                    <span className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded ring-1 ${verbColor(verb)} shrink-0`}>{verb}</span>
                    <span className="text-[13px] text-zinc-700 font-medium truncate">
                      {module}{target && <span className="text-zinc-400 font-normal"> · {target}</span>}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// A day block. In monthly/custom it's COLLAPSIBLE (one day open at a time) so
// the list stays short instead of a long scroll — each day shows a "View more"
// toggle. In daily it's always open (sessionsOpenForced shows the actions too).
function DayCard({ group, sessionActs, resolve, collapsible = false, expanded = true,
                   onToggleDay, sessionsOpenForced = false, openSess, setOpenSess }) {
  const sessions = [...group.sessions].sort((a, b) => (msOf(b.started_at) || 0) - (msOf(a.started_at) || 0));
  const showSessions = !collapsible || expanded;
  const headerCls = `w-full px-4 py-2.5 ${showSessions ? 'border-b border-zinc-100' : ''} bg-zinc-50/50 flex items-center justify-between gap-2`;
  const Head = collapsible ? (
    <button type="button" onClick={onToggleDay} className={`${headerCls} text-left hover:bg-zinc-100/60 transition-colors`}>
      <span className="text-sm font-semibold text-zinc-900">{fmtDateLong(group.date)}</span>
      <span className="flex items-center gap-2 text-[11px] text-zinc-500 shrink-0">
        <span>{group.sessions.length} login{group.sessions.length === 1 ? '' : 's'} · {fmtDur(group.seconds)} in app</span>
        <span className="inline-flex items-center gap-1 font-semibold text-primary">
          {expanded ? 'View less' : 'View more'}
          <ChevronDown className={`size-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </span>
      </span>
    </button>
  ) : (
    <div className={headerCls}>
      <span className="text-sm font-semibold text-zinc-900">{fmtDateLong(group.date)}</span>
      <span className="text-[11px] text-zinc-500">
        {group.sessions.length} login{group.sessions.length === 1 ? '' : 's'} · {fmtDur(group.seconds)} in app
      </span>
    </div>
  );
  return (
    <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-hidden">
      {Head}
      {showSessions && (
        <div className="divide-y divide-zinc-100">
          {sessions.map(s => (
            <SessionRow key={s.id} s={s} acts={sessionActs[s.id] || []}
              openForced={sessionsOpenForced} open={openSess === s.id} resolve={resolve}
              onToggle={() => setOpenSess(openSess === s.id ? null : s.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

// =====================================================================
//  Main component
// =====================================================================
export default function ActivityLogsTab({ data, user }) {
  const instId = user?.institutionId;

  const activeUsers = useMemo(
    () => (data.users || []).filter(u => (u.status || 'active').toLowerCase() === 'active'),
    [data.users]
  );
  const roles = useMemo(() => (data.roles || []).map(r => r.role_name), [data.roles]);
  const maps = useMemo(() => buildMaps(data), [data]);
  const detailOf = (u) => userDetailLine(maps.usersById[String(u.user_id ?? u.id)], u.role, maps);

  const roleTabs = useMemo(() => {
    const tabs = [{ key: 'all', label: 'All', count: activeUsers.length }];
    roles.forEach(r => tabs.push({ key: r, label: r, count: activeUsers.filter(u => u.role === r).length }));
    return tabs;
  }, [roles, activeUsers]);
  const [roleTab, setRoleTab] = useState('all');

  const today = istToday();
  const [period, setPeriod] = useState('daily');
  const [selectedDate, setSelectedDate] = useState(today);
  const [calYear, setCalYear]   = useState(Number(today.slice(0, 4)));
  const [calMonth, setCalMonth] = useState(Number(today.slice(5, 7)) - 1);
  const [customFrom, setCustomFrom] = useState(today);
  const [customTo, setCustomTo]     = useState(today);
  const stepMonth = (dir) => {
    let m = calMonth + dir, y = calYear;
    if (m < 0) { m = 11; y -= 1; } if (m > 11) { m = 0; y += 1; }
    setCalMonth(m); setCalYear(y);
  };

  const [person, setPerson] = useState(null);
  const [listTab, setListTab] = useState('online');
  const [userSearch, setUserSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [sectionFilter, setSectionFilter] = useState('');
  const isStudentRole = /student/i.test(roleTab);
  useEffect(() => { setClassFilter(''); setSectionFilter(''); setUserSearch(''); }, [roleTab]);
  useEffect(() => { setSectionFilter(''); }, [classFilter]);

  const range = useMemo(() => {
    if (period === 'daily')   return { from: selectedDate, to: selectedDate };
    if (period === 'monthly') return { from: ymd(calYear, calMonth, 1), to: ymd(calYear, calMonth, daysInMonth(calYear, calMonth)) };
    return { from: customFrom, to: customTo };
  }, [period, selectedDate, calYear, calMonth, customFrom, customTo]);

  const roleQS = roleTab === 'all' ? '' : `&role=${encodeURIComponent(roleTab)}`;

  const [summary, setSummary] = useState({ users: [], totals: EMPTY_TOTALS });
  const [loading, setLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const lastKeyRef = useRef('');
  useEffect(() => {
    const id = setInterval(() => setRefreshTick(t => t + 1), REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  // Module aliases set in Menu Settings — used to name actions in the feed.
  const [aliasMap, setAliasMap] = useState({});
  useEffect(() => {
    if (!instId) return; let alive = true;
    fetch(`${API_BASE_URL}/admin/module-order/${instId}`)
      .then(r => r.ok ? r.json() : [])
      .then(rows => {
        if (!alive) return;
        const m = {};
        (Array.isArray(rows) ? rows : []).forEach(r => { if (r.alias) m[r.module_name] = r.alias; });
        setAliasMap(m);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [instId]);

  useEffect(() => {
    if (!instId || !range.from || !range.to || person) return;
    // Show the spinner only when the params actually change; the 15s
    // auto-refresh updates silently. The "loaded key" is recorded when the
    // data ARRIVES (not when the request starts), so a fast re-run — e.g.
    // React Strict Mode's mount double-invoke — can never strand the spinner.
    const key = `${instId}|${range.from}|${range.to}|${roleQS}`;
    const isNew = key !== lastKeyRef.current;
    let alive = true;
    if (isNew) setLoading(true);
    fetch(`${API_BASE_URL}/admin/activity/summary/${instId}?from=${range.from}&to=${range.to}${roleQS}`)
      .then(r => r.json())
      .then(d => { if (!alive) return; setSummary(d && d.totals ? d : { users: [], totals: EMPTY_TOTALS }); lastKeyRef.current = key; })
      .catch(() => {})
      .finally(() => { if (alive && isNew) setLoading(false); });
    return () => { alive = false; };
  }, [instId, range.from, range.to, roleQS, person, refreshTick]);

  const t = summary.totals || EMPTY_TOTALS;

  const scopedActive = useMemo(
    () => roleTab === 'all' ? activeUsers : activeUsers.filter(u => u.role === roleTab),
    [activeUsers, roleTab]
  );
  const summaryById = useMemo(() => {
    const m = new Map();
    summary.users.forEach(u => m.set(String(u.user_id), u));
    return m;
  }, [summary.users]);

  // Online = the presence rows themselves (the SAME source + role scope as the
  // Dashboard's "Users Online"). The list is built straight from this set, so
  // the count and the list can never disagree, and both match the Dashboard.
  // Session stats (logins / time / actions / devices) are merged in where the
  // person had a session in the selected range; 0 otherwise (online ≠ in-range).
  const onlineList = useMemo(() => (summary.online || []).map(o => {
    const s = summaryById.get(String(o.user_id));
    return {
      user_id: o.user_id, name: o.name, role: o.role, profile_pic: o.profile_pic,
      logins: s ? s.logins : 0, active_seconds: s ? s.active_seconds : 0,
      actions: s ? s.actions : 0, open_now: s ? s.open_now : 0,
      last_seen: (s && s.last_seen) || o.last_seen || null, online: true
    };
  }), [summary.online, summaryById]);
  const onlineIds = useMemo(() => new Set(onlineList.map(u => String(u.user_id))), [onlineList]);

  const offlineList = useMemo(() => {
    const rows = scopedActive
      .filter(u => !onlineIds.has(String(u.id)))
      .map(u => {
        const s = summaryById.get(String(u.id));
        return {
          user_id: u.id, name: u.name, role: u.role, profile_pic: u.profile_pic,
          logins: s ? s.logins : 0, active_seconds: s ? s.active_seconds : 0,
          actions: s ? s.actions : 0,
          last_ended: s ? s.last_ended : null, last_seen: s ? s.last_seen : null,
          hadSession: !!s
        };
      });
    rows.sort((a, b) => {
      if (a.hadSession !== b.hadSession) return a.hadSession ? -1 : 1;
      return String(b.last_ended || b.last_seen || '').localeCompare(String(a.last_ended || a.last_seen || ''));
    });
    return rows;
  }, [scopedActive, onlineIds, summaryById]);

  const offlineCount = offlineList.length;
  const onlineCount = onlineList.length;                                   // people online now
  const devicesNow = onlineList.reduce((n, u) => n + (u.open_now || 0), 0); // their open devices

  // Classes come from the Class tab data, ordered by the school's saved
  // Ascending / Descending direction (same source as the Class tab), so the
  // dropdown and the student list both follow that order.
  const classOrder = useMemo(() => {
    const dir = (data && data.institution && data.institution.class_sort_dir === 'desc') ? 'desc' : 'asc';
    const names = Array.from(new Set((data.classes || []).map(c => String(c.className)).filter(Boolean))).sort(natCmp);
    if (dir === 'desc') names.reverse();
    const idx = {}; names.forEach((n, i) => { idx[n] = i; });
    return { names, idx, dir };
  }, [data.classes, data && data.institution && data.institution.class_sort_dir]);
  const classNames = classOrder.names;
  const sectionOptions = useMemo(() => {
    if (!classFilter) return [];
    const set = new Set();
    (data.classes || []).forEach(c => { if (String(c.className) === classFilter && c.section) set.add(String(c.section)); });
    return Array.from(set).sort(natCmp);
  }, [data.classes, classFilter]);

  // Students read best in class order (class dir -> section -> roll). Other
  // roles keep the activity-based order.
  const studentKey = (u) => {
    const fu = maps.usersById[String(u.user_id != null ? u.user_id : u.id)];
    const c = fu ? maps.classesById[fu.class_id] : null;
    const ci = (c && classOrder.idx[String(c.className)] != null) ? classOrder.idx[String(c.className)] : 9999;
    const rollN = fu ? parseInt(fu.roll_no, 10) : NaN;
    return { ci, sec: c ? String(c.section || '') : '', rn: isNaN(rollN) ? Number.MAX_SAFE_INTEGER : rollN };
  };
  const sortStudents = (arr) => {
    if (!isStudentRole) return arr;
    return [...arr].sort((a, b) => {
      const ka = studentKey(a), kb = studentKey(b);
      return ka.ci - kb.ci || natCmp(ka.sec, kb.sec) || ka.rn - kb.rn;
    });
  };

  const fopt = { search: userSearch, isStudentRole, classFilter, sectionFilter, maps };
  const onlineShown = useMemo(() => sortStudents(onlineList.filter(u => userMatches(u, fopt))),
    [onlineList, userSearch, isStudentRole, classFilter, sectionFilter, maps, classOrder]);
  const offlineShown = useMemo(() => sortStudents(offlineList.filter(u => userMatches(u, fopt))),
    [offlineList, userSearch, isStudentRole, classFilter, sectionFilter, maps, classOrder]);

  if (person) {
    return <PersonActivity instId={instId} person={person} data={data} aliasMap={aliasMap} onBack={() => setPerson(null)} />;
  }

  const openPerson = (u) => setPerson({ id: u.user_id ?? u.id, name: u.name, role: u.role, profile_pic: u.profile_pic });

  const rangeLabel = period === 'daily' ? fmtDateLong(selectedDate)
    : period === 'monthly' ? `${MONTHS[calMonth]} ${calYear}`
    : `${fmtDateLong(customFrom)} – ${fmtDateLong(customTo)}`;

  const listTabs = [
    { key: 'online',  label: 'Online', count: onlineShown.length },
    { key: 'offline', label: 'Offline', count: offlineShown.length }
  ];

  const RoleBit = ({ u }) => {
    const detail = detailOf(u);
    return (
      <>
        <span className="text-[10px] text-zinc-400 shrink-0">{u.role}</span>
        {detail && <span className="text-[10px] text-zinc-400 shrink-0 truncate">· {detail}</span>}
      </>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-1">
        {roleTabs.map(rt => (
          <button key={rt.key} onClick={() => setRoleTab(rt.key)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              roleTab === rt.key ? 'bg-primary text-white shadow-sm' : 'text-zinc-600 hover:bg-zinc-50 border border-zinc-200 bg-white'
            }`}>
            {rt.label}
            <span className={`text-[10px] tabular-nums ${roleTab === rt.key ? 'text-white/80' : 'text-zinc-400'}`}>({rt.count})</span>
          </button>
        ))}
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <PeriodControls {...{ period, setPeriod, selectedDate, setSelectedDate, calYear, calMonth, stepMonth, customFrom, setCustomFrom, customTo, setCustomTo }} />
        <span className="text-[11px] text-zinc-400 self-start lg:self-auto">{rangeLabel}</span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
        <Card icon={Wifi} tone="emerald"
          label={!loading && devicesNow > onlineCount ? `Online · ${devicesNow} devices` : 'Online now'}
          value={loading ? '—' : onlineCount} />
        <Card icon={WifiOff} tone="zinc" label="Offline" value={loading ? '—' : offlineCount} />
        <Card icon={LogIn} tone="primary" label="Logins" value={loading ? '—' : t.logins} />
        <Card icon={Clock} tone="amber" label="Time in app" value={loading ? '—' : fmtDur(t.active_seconds)} />
      </div>

      <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-3 py-3 border-b border-zinc-100">
          <div className="inline-flex bg-zinc-100/80 p-1 rounded-md self-start">
            {listTabs.map(lt => (
              <button key={lt.key} onClick={() => setListTab(lt.key)}
                className={`px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap transition-colors ${
                  listTab === lt.key ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
                }`}>
                {lt.label} <span className="text-[10px] text-zinc-400 tabular-nums">({lt.count})</span>
              </button>
            ))}
          </div>

          <div className="sm:ml-auto flex items-center gap-2 flex-wrap">
            {isStudentRole && classNames.length > 0 && (
              <>
                <div className="relative">
                  <select value={classFilter} onChange={e => setClassFilter(e.target.value)}
                    className="h-8 bg-white border border-zinc-200 rounded-md pl-2.5 pr-7 text-xs text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 appearance-none cursor-pointer">
                    <option value="">All classes</option>
                    {classNames.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <ChevronDown className="size-3.5 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                {sectionOptions.length > 0 && (
                  <div className="relative">
                    <select value={sectionFilter} onChange={e => setSectionFilter(e.target.value)}
                      className="h-8 bg-white border border-zinc-200 rounded-md pl-2.5 pr-7 text-xs text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 appearance-none cursor-pointer">
                      <option value="">All sections</option>
                      {sectionOptions.map(s => <option key={s} value={s}>Sec {s}</option>)}
                    </select>
                    <ChevronDown className="size-3.5 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                )}
              </>
            )}
            <div className="relative">
              <Search className="size-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input value={userSearch} onChange={e => setUserSearch(e.target.value)}
                placeholder={isStudentRole ? 'Search name / roll...' : 'Search name...'}
                className="h-8 w-44 sm:w-52 bg-white border border-zinc-200 rounded-md pl-8 pr-2.5 text-xs text-zinc-700 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20" />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="h-40 flex items-center justify-center"><Loader2 className="animate-spin size-6 text-primary" /></div>
        ) : listTab === 'online' ? (
          onlineShown.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-zinc-400 italic">{onlineList.length === 0 ? 'Nobody is in the app right now.' : 'No one matches your search / filters.'}</p>
          ) : (
            <div className="divide-y divide-zinc-100 max-h-[30rem] overflow-y-auto custom-scrollbar">
              {onlineShown.map((u, i) => (
                <button key={u.user_id} onClick={() => openPerson(u)}
                  className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-zinc-50/60 transition-colors">
                  <span className="w-6 shrink-0 text-[11px] text-zinc-400 tabular-nums text-right">{i + 1}</span>
                  <Avatar pic={u.profile_pic} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-zinc-900 truncate">{u.name}</span>
                      <RoleBit u={u} />
                      <OnlineDot />
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                      <span className="inline-flex items-center gap-1"><LogIn className="size-3 text-emerald-500" /> {u.logins} login{u.logins === 1 ? '' : 's'}</span>
                      <span className="text-zinc-300">·</span>
                      <span className="inline-flex items-center gap-1"><Clock className="size-3" /> {fmtDur(u.active_seconds)} in app</span>
                      <span className="text-zinc-300">·</span>
                      <span className="font-medium text-zinc-600">{u.actions || 0} action{(u.actions || 0) === 1 ? '' : 's'}</span>
                      {u.open_now > 1 && (
                        <>
                          <span className="text-zinc-300">·</span>
                          <span className="font-semibold text-emerald-600">{u.open_now} devices</span>
                        </>
                      )}
                      <span className="text-zinc-300">·</span>
                      <span>last active {fmtTime(u.last_seen)}</span>
                    </div>
                  </div>
                  <ChevronRight className="size-4 text-zinc-300 shrink-0" />
                </button>
              ))}
            </div>
          )
        ) : (
          offlineShown.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-zinc-400 italic">{offlineList.length === 0 ? 'No offline users in this view.' : 'No one matches your search / filters.'}</p>
          ) : (
            <div className="divide-y divide-zinc-100 max-h-[30rem] overflow-y-auto custom-scrollbar">
              {offlineShown.map((u, i) => (
                <button key={u.user_id} onClick={() => openPerson(u)}
                  className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-zinc-50/60 transition-colors">
                  <span className="w-6 shrink-0 text-[11px] text-zinc-400 tabular-nums text-right">{i + 1}</span>
                  <Avatar pic={u.profile_pic} size="size-8" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-zinc-900 truncate">{u.name}</span>
                      <RoleBit u={u} />
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      {u.hadSession ? (
                        <span className="inline-flex items-center gap-1">
                          <LogOut className="size-3 text-red-400" /> left {fmtTime(u.last_ended || u.last_seen)} · {fmtDur(u.active_seconds)} in app · {u.actions || 0} action{(u.actions || 0) === 1 ? '' : 's'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-zinc-400"><UserX className="size-3" /> not logged in</span>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="size-4 text-zinc-300 shrink-0" />
                </button>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
}

// =====================================================================
//  PersonActivity — one person, drill-in
// =====================================================================
function PersonActivity({ instId, person, data, aliasMap, onBack }) {
  const resolve = (a) => activityLabel(a, aliasMap);
  const today = istToday();
  const [period, setPeriod] = useState('daily');
  const [selectedDate, setSelectedDate] = useState(today);
  const [calYear, setCalYear]   = useState(Number(today.slice(0, 4)));
  const [calMonth, setCalMonth] = useState(Number(today.slice(5, 7)) - 1);
  const [customFrom, setCustomFrom] = useState(today);
  const [customTo, setCustomTo]     = useState(today);
  const [zoom, setZoom] = useState(false);
  const stepMonth = (dir) => {
    let m = calMonth + dir, y = calYear;
    if (m < 0) { m = 11; y -= 1; } if (m > 11) { m = 0; y += 1; }
    setCalMonth(m); setCalYear(y);
  };

  const maps = useMemo(() => buildMaps(data || {}), [data]);
  const detail = useMemo(() => userDetailLine(maps.usersById[String(person.id)], person.role, maps), [maps, person]);

  const uqs = `&user_id=${person.id}`;
  const range = useMemo(() => {
    if (period === 'daily')   return { from: selectedDate, to: selectedDate };
    if (period === 'monthly') return { from: ymd(calYear, calMonth, 1), to: ymd(calYear, calMonth, daysInMonth(calYear, calMonth)) };
    return { from: customFrom, to: customTo };
  }, [period, selectedDate, calYear, calMonth, customFrom, customTo]);

  const [totals, setTotals] = useState(EMPTY_TOTALS);
  const [data2, setData2] = useState({ sessions: [], activities: [] });
  const [dayMap, setDayMap] = useState({});
  const [loading, setLoading] = useState(false);
  const [openSess, setOpenSess] = useState(null);
  const [openDay, setOpenDay] = useState(null);     // which day block is enlarged
  const userPickedRef = useRef(false);              // did the user choose the open day?
  const [refreshTick, setRefreshTick] = useState(0);
  const lastKeyRef = useRef('');
  useEffect(() => {
    const id = setInterval(() => setRefreshTick(t => t + 1), REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!instId) return; let alive = true;
    fetch(`${API_BASE_URL}/admin/activity/summary/${instId}?from=${range.from}&to=${range.to}${uqs}`)
      .then(r => r.json())
      .then(d => { if (alive) setTotals(d && d.totals ? d.totals : EMPTY_TOTALS); })
      .catch(() => {});
    return () => { alive = false; };
  }, [instId, range.from, range.to, uqs, refreshTick]);

  useEffect(() => {
    if (!instId || period === 'daily') return; let alive = true;
    const from = ymd(calYear, calMonth, 1), to = ymd(calYear, calMonth, daysInMonth(calYear, calMonth));
    fetch(`${API_BASE_URL}/admin/activity/days/${instId}?from=${from}&to=${to}${uqs}`)
      .then(r => r.json())
      .then(d => { if (!alive) return; const m = {}; (Array.isArray(d) ? d : []).forEach(b => { m[b.date] = b; }); setDayMap(m); })
      .catch(() => {});
    return () => { alive = false; };
  }, [instId, calYear, calMonth, uqs, period, refreshTick]);

  useEffect(() => {
    if (!instId) return;
    // Spinner only on a real params change; record the loaded key when the
    // data ARRIVES, so a fast re-run (Strict Mode double-invoke) can't leave
    // the spinner stuck — the daily view no longer needs a Monthly detour to
    // unstick. The 15s refresh updates silently and keeps a session open.
    const key = `${range.from}|${range.to}|${uqs}`;
    const isNew = key !== lastKeyRef.current;
    let alive = true;
    if (isNew) { setLoading(true); setOpenSess(null); }
    fetch(`${API_BASE_URL}/admin/activity/day/${instId}?from=${range.from}&to=${range.to}${uqs}`)
      .then(r => r.json())
      .then(d => { if (!alive) return; setData2(d && d.sessions ? d : { sessions: [], activities: [] }); lastKeyRef.current = key; })
      .catch(() => {})
      .finally(() => { if (alive && isNew) setLoading(false); });
    return () => { alive = false; };
  }, [instId, range.from, range.to, uqs, refreshTick]);

  const dayGroups = useMemo(() => {
    const groups = {};
    data2.sessions.forEach(s => {
      const iso = istDayOf(s.started_at); if (!iso) return;
      (groups[iso] = groups[iso] || { date: iso, sessions: [], seconds: 0 });
      groups[iso].sessions.push(s);
      groups[iso].seconds += Number(s.active_seconds || 0);
    });
    return Object.values(groups).sort((a, b) => b.date.localeCompare(a.date));
  }, [data2.sessions]);

  const sessionActs = useMemo(() => {
    const byDay = {};
    data2.sessions.forEach(s => { const d = istDayOf(s.started_at); if (d) (byDay[d] = byDay[d] || []).push(s); });
    const out = {};
    data2.activities.forEach(a => {
      if (isHiddenActivity(a)) return;   // drop push-token / plumbing rows
      const d = istDayOf(a.created_at); if (!d) return;
      const sessions = byDay[d] || [];
      let target = sessions.find(s => String(s.id) === String(a.session_id));
      if (!target) {
        const at = msOf(a.created_at);
        const inWindow = sessions.filter(s => {
          const st = msOf(s.started_at);
          const en = msOf(s.ended_at || s.last_seen) ?? Date.now();
          return st != null && at != null && at >= st - 1000 && at <= en + 1000;
        });
        target = inWindow.sort((x, y) => (msOf(y.started_at) || 0) - (msOf(x.started_at) || 0))[0];
      }
      if (!target) target = sessions[sessions.length - 1];
      if (target) (out[target.id] = out[target.id] || []).push(a);
    });
    Object.values(out).forEach(arr => arr.sort((x, y) => (msOf(y.created_at) || 0) - (msOf(x.created_at) || 0)));
    return out;
  }, [data2]);

  const daysActive = dayGroups.length;
  const isOnline = Number(totals.online_now) > 0;

  // Clicking a calendar date enlarges THAT day in place — it no longer jumps to
  // the Daily tab. "View more" on a block enlarges that day. One day is open at
  // a time, so the list stays compact instead of an endless scroll.
  const pickDay = (iso) => { userPickedRef.current = true; setSelectedDate(iso); setOpenDay(iso); };
  const toggleDay = (iso) => { userPickedRef.current = true; setOpenDay(cur => (cur === iso ? null : iso)); };
  // Reset the auto-default when switching period (daily / monthly / custom).
  useEffect(() => { userPickedRef.current = false; }, [period]);
  // Until the user picks, default-open the selected date (if it has data) else
  // the most recent day. Guarded so the 15s refresh never collapses their pick.
  useEffect(() => {
    if (userPickedRef.current) return;
    if (!dayGroups.length) { setOpenDay(null); return; }
    const sel = dayGroups.find(g => g.date === selectedDate);
    setOpenDay(sel ? selectedDate : dayGroups[0].date);
  }, [dayGroups, selectedDate]);

  const leading = firstWeekday(calYear, calMonth);
  const total = daysInMonth(calYear, calMonth);
  const cells = [];
  for (let i = 0; i < leading; i++) cells.push(null);
  for (let d = 1; d <= total; d++) cells.push(d);

  const Calendar = (
    <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm p-4 sm:p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
          <CalIcon className="size-4 text-primary" /> {MONTHS[calMonth]} {calYear}
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => stepMonth(-1)} className="size-7 rounded-md hover:bg-zinc-100 text-zinc-500 flex items-center justify-center"><ChevronLeft className="size-4" /></button>
          <button onClick={() => stepMonth(1)} className="size-7 rounded-md hover:bg-zinc-100 text-zinc-500 flex items-center justify-center"><ChevronRight className="size-4" /></button>
        </div>
      </div>
      <div className="flex items-center gap-3 mb-3 text-[10px] font-medium text-zinc-500">
        <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded bg-emerald-500 inline-block" /> Active</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded bg-zinc-100 ring-1 ring-zinc-200 inline-block" /> No activity</span>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WD.map(w => <div key={w} className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider py-1">{w}</div>)}
        {cells.map((d, i) => {
          if (d === null) return <div key={`b${i}`} />;
          const iso = ymd(calYear, calMonth, d);
          const b = dayMap[iso];
          const has = b && (b.logins > 0 || b.activities > 0);
          const isSel = iso === selectedDate;
          const isToday = iso === today;
          return (
            <button key={iso} onClick={() => pickDay(iso)}
              title={has ? `${b.logins} login${b.logins === 1 ? '' : 's'} · ${b.activities} action${b.activities === 1 ? '' : 's'}` : 'No activity'}
              className={`aspect-square rounded-md text-xs font-semibold flex flex-col items-center justify-center transition-colors ${
                isSel ? 'ring-1 ring-zinc-900 ' : 'ring-1 ring-transparent '
              }${
                has ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                    : 'bg-zinc-50 text-zinc-400 hover:bg-zinc-100'
              }`}>
              <span>{d}</span>
              {isToday && <span className={`mt-0.5 size-1 rounded-full ${has ? 'bg-white/80' : 'bg-primary'}`} />}
            </button>
          );
        })}
      </div>
    </div>
  );

  const Spinner = (
    <div className="h-40 flex items-center justify-center bg-white rounded-lg ring-1 ring-black/5"><Loader2 className="animate-spin size-6 text-primary" /></div>
  );
  const Empty = (
    <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm p-10 text-center">
      <p className="text-sm text-zinc-500 font-medium">No logins {period === 'daily' ? 'on this day' : 'in this period'}.</p>
    </div>
  );

  // Daily: the single day, fully open with its actions (unchanged — "daily is good").
  const DailyList = loading ? Spinner : dayGroups.length === 0 ? Empty : (
    <div className="space-y-3">
      {dayGroups.map(g => (
        <DayCard key={g.date} group={g} sessionActs={sessionActs} resolve={resolve}
          collapsible={false} expanded sessionsOpenForced
          openSess={openSess} setOpenSess={setOpenSess} />
      ))}
    </div>
  );

  // Monthly / Custom: compact day blocks, one enlarged at a time via "View more".
  const BlockList = loading ? Spinner : dayGroups.length === 0 ? Empty : (
    <div className="space-y-3">
      {dayGroups.map(g => (
        <DayCard key={g.date} group={g} sessionActs={sessionActs} resolve={resolve}
          collapsible expanded={openDay === g.date} onToggleDay={() => toggleDay(g.date)}
          sessionsOpenForced={false}
          openSess={openSess} setOpenSess={setOpenSess} />
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <button onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors">
        <ArrowLeft className="size-4" /> Back to all activity
      </button>

      <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm px-4 py-3 flex items-center gap-3">
        <Avatar pic={person.profile_pic} size="size-11" onClick={() => setZoom(true)} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-zinc-900 truncate">{person.name}</h2>
            {isOnline ? <OnlineDot /> : <span className="text-[11px] text-zinc-400">offline</span>}
          </div>
          <p className="text-xs text-zinc-500">{person.role}{detail ? ` · ${detail}` : ''}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
        <Card icon={LogIn} tone="primary" label="Logins" value={totals.logins} />
        <Card icon={Clock} tone="amber" label="Time in app" value={fmtDur(totals.active_seconds)} />
        <Card icon={CalIcon} tone="emerald" label="Days active" value={daysActive} />
        <Card icon={isOnline ? Wifi : WifiOff} tone="zinc" label="Status" value={isOnline ? 'Online' : 'Offline'} />
      </div>

      <PeriodControls {...{ period, setPeriod, selectedDate, setSelectedDate, calYear, calMonth, stepMonth, customFrom, setCustomFrom, customTo, setCustomTo }} />

      {period === 'daily' ? (
        DailyList
      ) : period === 'monthly' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
          <div className="lg:col-span-5">{Calendar}</div>
          <div className="lg:col-span-7">{BlockList}</div>
        </div>
      ) : (
        // Custom: no calendar — just the day blocks for the chosen range.
        BlockList
      )}

      {zoom && <Lightbox src={person.profile_pic} name={person.name} onClose={() => setZoom(false)} />}
    </div>
  );
}