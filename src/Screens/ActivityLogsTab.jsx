import React, { useState, useEffect, useMemo } from 'react';
import { API_BASE_URL } from '../apiConfig';
import {
  Activity, Users as UsersIcon, Clock, LogIn, LogOut, Calendar as CalIcon,
  ChevronLeft, ChevronRight, ChevronDown, Search, User, Loader2, Circle, Wifi,
  ArrowLeft, UserX
} from 'lucide-react';

// =====================================================================
//  ActivityLogsTab  (Super-Admin only — one school)
//
//  OVERVIEW (all users / a role):
//    • Role tabs across the top, like the Users screen (All · Super Admin
//      · Teacher · …), each with a live count.
//    • Daily / Monthly / Custom filter.
//    • Summary cards (Online now · Logins · Time in app · Active users).
//    • Four lists, NO calendar here:
//        Online        — who is in the app right now
//        Logged out    — latest people who signed out (with the time)
//        Used          — everyone who logged in during the period
//        Not logged in — people in this role who didn't log in
//    • Click any person -> their own screen.
//
//  ONE PERSON:
//    • Their own Daily / Monthly / Custom filter.
//    • A calendar (green = active that day); click a day to focus it.
//    • Cards: Logins · Time in app · Days active · Status.
//    • Per day: how many times they logged in + each login/logout time.
//      Click a session -> what they did in that session.
// =====================================================================

// ---- date helpers (IST-aware) --------------------------------------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;          // m is 0-based
const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const firstWeekday = (y, m) => new Date(y, m, 1).getDay();        // 0=Sun
const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const WD = ['SU','MO','TU','WE','TH','FR','SA'];

// Railway stores UTC with no zone marker -> tag 'Z', render in IST.
const toIST = (val) => {
  if (!val) return null;
  let s = String(val).trim();
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) s = s.replace(' ', 'T') + 'Z';
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
};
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
  if (/android/.test(s)) return 'Android';
  if (/iphone|ipad|ios/.test(s)) return 'iPhone / iPad';
  if (/windows/.test(s)) return 'Windows';
  if (/mac os|macintosh/.test(s)) return 'Mac';
  if (/linux/.test(s)) return 'Linux';
  return 'Browser';
};
const verbColor = (verb) => {
  if (verb === 'Created') return 'bg-emerald-50 text-emerald-700 ring-emerald-600/20';
  if (verb === 'Updated') return 'bg-amber-50 text-amber-700 ring-amber-600/20';
  if (verb === 'Deleted') return 'bg-red-50 text-red-700 ring-red-600/20';
  if (verb === 'Signed in') return 'bg-primary/10 text-primary ring-primary/20';
  if (verb === 'Signed out') return 'bg-zinc-100 text-zinc-600 ring-zinc-300';
  return 'bg-zinc-100 text-zinc-600 ring-zinc-300';
};

const EMPTY_TOTALS = { logins: 0, active_seconds: 0, users: 0, online_now: 0 };

// ---- tiny shared bits ----------------------------------------------
function Avatar({ pic, size = 'size-9' }) {
  return (
    <div className={`${size} rounded-full bg-zinc-100 ring-1 ring-black/5 overflow-hidden shrink-0 flex items-center justify-center text-zinc-400`}>
      {pic ? <img src={pic} alt="" className="size-full object-cover" /> : <User className="size-4" />}
    </div>
  );
}
function OnlineDot() {
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600">
      <Circle className="size-2 fill-emerald-500 text-emerald-500" /> online
    </span>
  );
}

// =====================================================================
//  Period controls — Daily / Monthly / Custom (shared by both views)
// =====================================================================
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

  // Role tabs with counts, like the Users screen.
  const roleTabs = useMemo(() => {
    const tabs = [{ key: 'all', label: 'All', count: activeUsers.length }];
    roles.forEach(r => tabs.push({ key: r, label: r, count: activeUsers.filter(u => u.role === r).length }));
    return tabs;
  }, [roles, activeUsers]);
  const [roleTab, setRoleTab] = useState('all');

  // Period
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

  const [person, setPerson] = useState(null);     // drill-in
  const [listTab, setListTab] = useState('used');  // online | out | used | absent

  const range = useMemo(() => {
    if (period === 'daily')   return { from: selectedDate, to: selectedDate };
    if (period === 'monthly') return { from: ymd(calYear, calMonth, 1), to: ymd(calYear, calMonth, daysInMonth(calYear, calMonth)) };
    return { from: customFrom, to: customTo };
  }, [period, selectedDate, calYear, calMonth, customFrom, customTo]);

  const roleQS = roleTab === 'all' ? '' : `&role=${encodeURIComponent(roleTab)}`;

  const [summary, setSummary] = useState({ users: [], totals: EMPTY_TOTALS });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!instId || !range.from || !range.to || person) return;
    let alive = true; setLoading(true);
    fetch(`${API_BASE_URL}/admin/activity/summary/${instId}?from=${range.from}&to=${range.to}${roleQS}`)
      .then(r => r.json())
      .then(d => { if (alive) setSummary(d && d.totals ? d : { users: [], totals: EMPTY_TOTALS }); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [instId, range.from, range.to, roleQS, person]);

  const t = summary.totals || EMPTY_TOTALS;

  const scopedActive = useMemo(
    () => roleTab === 'all' ? activeUsers : activeUsers.filter(u => u.role === roleTab),
    [activeUsers, roleTab]
  );
  const usedIds = useMemo(() => new Set(summary.users.map(u => String(u.user_id))), [summary.users]);
  const notLoggedIn = useMemo(() => scopedActive.filter(u => !usedIds.has(String(u.id))), [scopedActive, usedIds]);
  const onlineList = useMemo(() => summary.users.filter(u => u.online), [summary.users]);
  const loggedOutList = useMemo(
    () => summary.users.filter(u => !u.online)
      .sort((a, b) => String(b.last_ended || b.last_seen || '').localeCompare(String(a.last_ended || a.last_seen || ''))),
    [summary.users]
  );
  const usedList = summary.users;

  // ---- drill-in ----
  if (person) {
    return <PersonActivity instId={instId} person={person} onBack={() => setPerson(null)} />;
  }

  const openPerson = (u) => setPerson({ id: u.user_id ?? u.id, name: u.name, role: u.role, profile_pic: u.profile_pic });

  const listTabs = [
    { key: 'online', label: 'Online', count: onlineList.length },
    { key: 'out',    label: 'Logged out', count: loggedOutList.length },
    { key: 'used',   label: 'Used', count: usedList.length },
    { key: 'absent', label: 'Not logged in', count: notLoggedIn.length }
  ];
  const rangeLabel = period === 'daily' ? fmtDateLong(selectedDate)
    : period === 'monthly' ? `${MONTHS[calMonth]} ${calYear}`
    : `${fmtDateLong(customFrom)} – ${fmtDateLong(customTo)}`;

  // meta line per list
  const metaFor = (u, tab) => {
    if (tab === 'online') return <span className="inline-flex items-center gap-1"><Clock className="size-3" /> {fmtDur(u.active_seconds)} in app · {u.logins} login{u.logins === 1 ? '' : 's'}</span>;
    if (tab === 'out')    return <span className="inline-flex items-center gap-1"><LogOut className="size-3 text-red-400" /> left {fmtTime(u.last_ended || u.last_seen)} · {fmtDur(u.active_seconds)} in app</span>;
    return <span className="inline-flex items-center gap-1"><LogIn className="size-3 text-emerald-500" /> {u.logins} login{u.logins === 1 ? '' : 's'} · {fmtDur(u.active_seconds)} in app</span>;
  };
  const activeList = listTab === 'online' ? onlineList : listTab === 'out' ? loggedOutList : usedList;

  return (
    <div className="space-y-5">
      {/* Role tabs */}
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

      {/* Period + range label */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <PeriodControls {...{ period, setPeriod, selectedDate, setSelectedDate, calYear, calMonth, stepMonth, customFrom, setCustomFrom, customTo, setCustomTo }} />
        <span className="text-[11px] text-zinc-400 self-start lg:self-auto">{rangeLabel}</span>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card icon={Wifi} tone="emerald" label="Online now" value={loading ? '—' : t.online_now} sub="in the app" />
        <Card icon={LogIn} tone="primary" label="Logins" value={loading ? '—' : t.logins} sub="in this period" />
        <Card icon={Clock} tone="amber" label="Time in app" value={loading ? '—' : fmtDur(t.active_seconds)} sub="total across users" />
        <Card icon={UsersIcon} tone="zinc" label="Active users" value={loading ? '—' : t.users} sub="with a session" />
      </div>

      {/* List tabs */}
      <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-hidden">
        <div className="flex items-center gap-1 px-2 pt-2 border-b border-zinc-100 overflow-x-auto custom-scrollbar">
          {listTabs.map(lt => (
            <button key={lt.key} onClick={() => setListTab(lt.key)}
              className={`px-3 py-2 text-xs font-semibold rounded-t-md whitespace-nowrap transition-colors ${
                listTab === lt.key ? 'text-primary border-b-2 border-primary -mb-px' : 'text-zinc-500 hover:text-zinc-700'
              }`}>
              {lt.label} <span className="text-[10px] text-zinc-400 tabular-nums">({lt.count})</span>
            </button>
          ))}
        </div>

        {loading ? (
          <div className="h-40 flex items-center justify-center"><Loader2 className="animate-spin size-6 text-primary" /></div>
        ) : listTab === 'absent' ? (
          notLoggedIn.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-zinc-400 italic">Everyone in this view logged in.</p>
          ) : (
            <div className="divide-y divide-zinc-100 max-h-[28rem] overflow-y-auto custom-scrollbar">
              {notLoggedIn.map(u => (
                <div key={u.id} className="px-4 py-3 flex items-center gap-3">
                  <Avatar pic={u.profile_pic} size="size-8" />
                  <div className="min-w-0 flex-1">
                    <span className="text-sm font-medium text-zinc-800 truncate">{u.name}</span>
                    <span className="text-[10px] text-zinc-400 ml-2">{u.role}</span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400"><UserX className="size-3.5" /> no login</span>
                </div>
              ))}
            </div>
          )
        ) : activeList.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-zinc-400 italic">
            {listTab === 'online' ? 'Nobody is online right now.' : listTab === 'out' ? 'Nobody has logged out in this period.' : 'No logins in this period.'}
          </p>
        ) : (
          <div className="divide-y divide-zinc-100 max-h-[28rem] overflow-y-auto custom-scrollbar">
            {activeList.map(u => (
              <button key={u.user_id} onClick={() => openPerson(u)}
                className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-zinc-50/60 transition-colors">
                <Avatar pic={u.profile_pic} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-900 truncate">{u.name}</span>
                    <span className="text-[10px] text-zinc-400 shrink-0">{u.role}</span>
                    {u.online && <OnlineDot />}
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5">{metaFor(u, listTab)}</div>
                </div>
                <ChevronRight className="size-4 text-zinc-300 shrink-0" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// =====================================================================
//  PersonActivity — one person, drill-in
// =====================================================================
function PersonActivity({ instId, person, onBack }) {
  const today = istToday();
  const [period, setPeriod] = useState('monthly');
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

  const uqs = `&user_id=${person.id}`;
  const range = useMemo(() => {
    if (period === 'daily')   return { from: selectedDate, to: selectedDate };
    if (period === 'monthly') return { from: ymd(calYear, calMonth, 1), to: ymd(calYear, calMonth, daysInMonth(calYear, calMonth)) };
    return { from: customFrom, to: customTo };
  }, [period, selectedDate, calYear, calMonth, customFrom, customTo]);

  const [totals, setTotals] = useState(EMPTY_TOTALS);
  const [detail, setDetail] = useState({ sessions: [], activities: [] });
  const [dayMap, setDayMap] = useState({});
  const [loading, setLoading] = useState(false);
  const [openSess, setOpenSess] = useState(null);

  // Cards
  useEffect(() => {
    if (!instId) return; let alive = true;
    fetch(`${API_BASE_URL}/admin/activity/summary/${instId}?from=${range.from}&to=${range.to}${uqs}`)
      .then(r => r.json())
      .then(d => { if (alive) setTotals(d && d.totals ? d.totals : EMPTY_TOTALS); })
      .catch(() => {});
    return () => { alive = false; };
  }, [instId, range.from, range.to, uqs]);

  // Calendar month colouring (always the visible month)
  useEffect(() => {
    if (!instId) return; let alive = true;
    const from = ymd(calYear, calMonth, 1), to = ymd(calYear, calMonth, daysInMonth(calYear, calMonth));
    fetch(`${API_BASE_URL}/admin/activity/days/${instId}?from=${from}&to=${to}${uqs}`)
      .then(r => r.json())
      .then(d => { if (!alive) return; const m = {}; (Array.isArray(d) ? d : []).forEach(b => { m[b.date] = b; }); setDayMap(m); })
      .catch(() => {});
    return () => { alive = false; };
  }, [instId, calYear, calMonth, uqs]);

  // Sessions + activities across the whole range
  useEffect(() => {
    if (!instId) return; let alive = true; setLoading(true); setOpenSess(null);
    fetch(`${API_BASE_URL}/admin/activity/day/${instId}?from=${range.from}&to=${range.to}${uqs}`)
      .then(r => r.json())
      .then(d => { if (alive) setDetail(d && d.sessions ? d : { sessions: [], activities: [] }); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [instId, range.from, range.to, uqs]);

  // Group sessions by IST day (most recent first)
  const dayGroups = useMemo(() => {
    const groups = {};
    detail.sessions.forEach(s => {
      const iso = istDayOf(s.started_at); if (!iso) return;
      (groups[iso] = groups[iso] || { date: iso, sessions: [], seconds: 0 });
      groups[iso].sessions.push(s);
      groups[iso].seconds += Number(s.active_seconds || 0);
    });
    return Object.values(groups).sort((a, b) => b.date.localeCompare(a.date));
  }, [detail.sessions]);

  const actsBySession = useMemo(() => {
    const m = {};
    detail.activities.forEach(a => { (m[a.session_id] = m[a.session_id] || []).push(a); });
    return m;
  }, [detail.activities]);

  // Calendar grid
  const leading = firstWeekday(calYear, calMonth);
  const total = daysInMonth(calYear, calMonth);
  const cells = [];
  for (let i = 0; i < leading; i++) cells.push(null);
  for (let d = 1; d <= total; d++) cells.push(d);

  const daysActive = dayGroups.length;
  const isOnline = Number(totals.online_now) > 0;

  const pickDay = (iso) => { setSelectedDate(iso); setPeriod('daily'); };

  return (
    <div className="space-y-5">
      {/* Back + header */}
      <button onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors">
        <ArrowLeft className="size-4" /> Back to all activity
      </button>

      <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm p-4 flex items-center gap-3">
        <Avatar pic={person.profile_pic} size="size-12" />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-zinc-900 truncate">{person.name}</h2>
            {isOnline ? <OnlineDot /> : <span className="text-[11px] text-zinc-400">offline</span>}
          </div>
          <p className="text-xs text-zinc-500">{person.role}</p>
        </div>
      </div>

      {/* Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card icon={LogIn} tone="primary" label="Logins" value={totals.logins} sub="in this period" />
        <Card icon={Clock} tone="amber" label="Time in app" value={fmtDur(totals.active_seconds)} sub="login to logout" />
        <Card icon={CalIcon} tone="emerald" label="Days active" value={daysActive} sub="with a login" />
        <Card icon={Wifi} tone="zinc" label="Status" value={isOnline ? 'Online' : 'Offline'} sub={isOnline ? 'in the app now' : 'not in the app'} />
      </div>

      {/* Filter */}
      <PeriodControls {...{ period, setPeriod, selectedDate, setSelectedDate, calYear, calMonth, stepMonth, customFrom, setCustomFrom, customTo, setCustomTo }} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        {/* Calendar */}
        <div className="lg:col-span-5 bg-white rounded-lg ring-1 ring-black/5 shadow-sm p-4 sm:p-5">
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
              const isSel = iso === selectedDate && period === 'daily';
              const isToday = iso === today;
              return (
                <button key={iso} onClick={() => pickDay(iso)}
                  title={has ? `${b.logins} login${b.logins === 1 ? '' : 's'} · ${b.activities} action${b.activities === 1 ? '' : 's'}` : 'No activity'}
                  className={`aspect-square rounded-md text-xs font-semibold flex flex-col items-center justify-center transition-all ring-1 ${
                    isSel ? 'ring-2 ring-primary scale-[1.03] ' : 'ring-transparent '
                  }${
                    has ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                        : 'bg-zinc-50 text-zinc-400 hover:bg-zinc-100 ring-zinc-100'
                  }`}>
                  <span>{d}</span>
                  {isToday && <span className={`mt-0.5 size-1 rounded-full ${has ? 'bg-white/80' : 'bg-primary'}`} />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Day-by-day sessions */}
        <div className="lg:col-span-7 space-y-3">
          {loading ? (
            <div className="h-40 flex items-center justify-center bg-white rounded-lg ring-1 ring-black/5"><Loader2 className="animate-spin size-6 text-primary" /></div>
          ) : dayGroups.length === 0 ? (
            <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm p-10 text-center">
              <p className="text-sm text-zinc-500 font-medium">No logins in this period.</p>
            </div>
          ) : dayGroups.map(g => (
            <div key={g.date} className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-zinc-100 bg-zinc-50/50 flex items-center justify-between">
                <span className="text-sm font-semibold text-zinc-900">{fmtDateLong(g.date)}</span>
                <span className="text-[11px] text-zinc-500">
                  {g.sessions.length} login{g.sessions.length === 1 ? '' : 's'} · {fmtDur(g.seconds)} in app
                </span>
              </div>
              <div className="divide-y divide-zinc-100">
                {g.sessions.map(s => {
                  const acts = actsBySession[s.id] || [];
                  const open = openSess === s.id;
                  return (
                    <div key={s.id}>
                      <button onClick={() => setOpenSess(open ? null : s.id)}
                        className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-zinc-50/60 transition-colors">
                        <div className="min-w-0 flex-1 text-[12px] text-zinc-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="inline-flex items-center gap-1 font-medium text-zinc-800"><LogIn className="size-3.5 text-emerald-500" /> {fmtTime(s.started_at)}</span>
                          <span className="inline-flex items-center gap-1"><LogOut className="size-3.5 text-red-400" /> {s.ended_at ? fmtTime(s.ended_at) : (s.online ? 'active now' : fmtTime(s.last_seen))}</span>
                          <span className="inline-flex items-center gap-1"><Clock className="size-3.5 text-zinc-400" /> {fmtDur(s.active_seconds)}</span>
                          <span className="text-zinc-400">{deviceOf(s.user_agent)}</span>
                          {s.end_reason === 'idle' && <span className="text-[10px] text-amber-500">(auto-closed)</span>}
                        </div>
                        <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                          {acts.length} action{acts.length === 1 ? '' : 's'}
                          <ChevronDown className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
                        </span>
                      </button>
                      {open && (
                        <div className="bg-zinc-50/40 border-t border-zinc-100">
                          {acts.length === 0 ? (
                            <p className="px-4 py-4 text-center text-[11px] text-zinc-400 italic">No actions recorded in this session.</p>
                          ) : (
                            <div className="divide-y divide-zinc-100">
                              {acts.map(a => (
                                <div key={a.id} className="px-4 py-2 flex items-center gap-3">
                                  <span className="text-[11px] text-zinc-400 tabular-nums w-16 shrink-0">{fmtTime(a.created_at)}</span>
                                  <span className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded ring-1 ${verbColor(a.verb)} shrink-0`}>{a.verb}</span>
                                  <span className="text-[13px] text-zinc-700 font-medium truncate">{a.module}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Card({ icon: Icon, tone, label, value, sub }) {
  const tones = {
    emerald: 'bg-emerald-50 text-emerald-600 ring-emerald-600/20',
    primary: 'bg-primary/10 text-primary ring-primary/20',
    amber:   'bg-amber-50 text-amber-600 ring-amber-600/20',
    zinc:    'bg-zinc-100 text-zinc-600 ring-zinc-300'
  };
  return (
    <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm p-4">
      <div className={`size-9 rounded-lg flex items-center justify-center ring-1 ring-inset ${tones[tone]}`}>
        <Icon className="size-4.5" />
      </div>
      <div className="mt-3 text-2xl font-bold text-zinc-900 tabular-nums leading-none">{value}</div>
      <div className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mt-1">{label}</div>
      {sub && <div className="text-[10px] text-zinc-400 mt-0.5 truncate">{sub}</div>}
    </div>
  );
}