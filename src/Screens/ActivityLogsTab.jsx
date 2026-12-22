import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { API_BASE_URL } from '../apiConfig';
import {
  Activity, Users as UsersIcon, Clock, LogIn, LogOut, Calendar as CalIcon,
  ChevronLeft, ChevronRight, ChevronDown, Search, User, Loader2, Circle, Wifi
} from 'lucide-react';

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

export default function ActivityLogsTab({ data, user }) {
  const instId = user?.institutionId;

  const activeUsers = useMemo(
    () => (data.users || []).filter(u => (u.status || 'active').toLowerCase() === 'active'),
    [data.users]
  );
  const roles = useMemo(() => (data.roles || []).map(r => r.role_name), [data.roles]);

  // ---- scope (all / role / individual) ----
  const [scopeType, setScopeType] = useState('all');   // all | role | user
  const [scopeRole, setScopeRole] = useState('');
  const [scopeUserId, setScopeUserId] = useState('');
  const [userQuery, setUserQuery] = useState('');

  // ---- period + calendar position ----
  const today = istToday();
  const [period, setPeriod] = useState('monthly');     // daily | monthly | yearly | custom
  const [selectedDate, setSelectedDate] = useState(today);
  const [calYear, setCalYear]   = useState(Number(today.slice(0, 4)));
  const [calMonth, setCalMonth] = useState(Number(today.slice(5, 7)) - 1); // 0-based
  const [customFrom, setCustomFrom] = useState(today);
  const [customTo, setCustomTo]     = useState(today);

  // ---- data ----
  const [summary, setSummary] = useState({ users: [], totals: { logins: 0, active_seconds: 0, users: 0, online_now: 0 } });
  const [dayMap, setDayMap]   = useState({});          // 'YYYY-MM-DD' -> bucket
  const [dayDetail, setDayDetail] = useState({ sessions: [], activities: [] });
  const [loadingCards, setLoadingCards] = useState(false);
  const [loadingDay, setLoadingDay]     = useState(false);

  const scopeQS = useCallback(() => {
    if (scopeType === 'user' && scopeUserId) return `&user_id=${scopeUserId}`;
    if (scopeType === 'role' && scopeRole)   return `&role=${encodeURIComponent(scopeRole)}`;
    return '';
  }, [scopeType, scopeUserId, scopeRole]);

  // Summary range depends on the chosen period.
  const range = useMemo(() => {
    if (period === 'daily')   return { from: selectedDate, to: selectedDate };
    if (period === 'monthly') return { from: ymd(calYear, calMonth, 1), to: ymd(calYear, calMonth, daysInMonth(calYear, calMonth)) };
    if (period === 'yearly')  return { from: `${calYear}-01-01`, to: `${calYear}-12-31` };
    return { from: customFrom, to: customTo };
  }, [period, selectedDate, calYear, calMonth, customFrom, customTo]);

  // --- fetch summary (cards + per-user list) for the active range ---
  useEffect(() => {
    if (!instId || !range.from || !range.to) return;
    let alive = true;
    setLoadingCards(true);
    fetch(`${API_BASE_URL}/admin/activity/summary/${instId}?from=${range.from}&to=${range.to}${scopeQS()}`)
      .then(r => r.json())
      .then(d => { if (alive) setSummary(d && d.totals ? d : { users: [], totals: { logins: 0, active_seconds: 0, users: 0, online_now: 0 } }); })
      .catch(() => {})
      .finally(() => { if (alive) setLoadingCards(false); });
    return () => { alive = false; };
  }, [instId, range.from, range.to, scopeQS]);

  // --- fetch calendar colouring for the visible month ---
  useEffect(() => {
    if (!instId) return;
    let alive = true;
    const from = ymd(calYear, calMonth, 1);
    const to = ymd(calYear, calMonth, daysInMonth(calYear, calMonth));
    fetch(`${API_BASE_URL}/admin/activity/days/${instId}?from=${from}&to=${to}${scopeQS()}`)
      .then(r => r.json())
      .then(d => {
        if (!alive) return;
        const map = {};
        (Array.isArray(d) ? d : []).forEach(b => { map[b.date] = b; });
        setDayMap(map);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [instId, calYear, calMonth, scopeQS]);

  // --- fetch the selected day's detail (right panel) ---
  useEffect(() => {
    if (!instId || !selectedDate) return;
    let alive = true;
    setLoadingDay(true);
    fetch(`${API_BASE_URL}/admin/activity/day/${instId}?date=${selectedDate}${scopeQS()}`)
      .then(r => r.json())
      .then(d => { if (alive) setDayDetail(d && d.sessions ? d : { sessions: [], activities: [] }); })
      .catch(() => {})
      .finally(() => { if (alive) setLoadingDay(false); });
    return () => { alive = false; };
  }, [instId, selectedDate, scopeQS]);

  const pickDay = (iso) => {
    setSelectedDate(iso);
    if (period === 'yearly' || period === 'monthly') setPeriod('daily'); // focus that day
  };
  const stepMonth = (dir) => {
    let m = calMonth + dir, y = calYear;
    if (m < 0) { m = 11; y -= 1; } if (m > 11) { m = 0; y += 1; }
    setCalMonth(m); setCalYear(y);
  };

  const t = summary.totals || { logins: 0, active_seconds: 0, users: 0, online_now: 0 };
  const scopeLabel = scopeType === 'user'
    ? (activeUsers.find(u => String(u.id) === String(scopeUserId))?.name || 'Select a user')
    : scopeType === 'role' ? (scopeRole || 'Select a role') : 'All users';

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return activeUsers.slice(0, 50);
    return activeUsers.filter(u => (u.name || '').toLowerCase().includes(q) || (u.username || '').toLowerCase().includes(q)).slice(0, 50);
  }, [activeUsers, userQuery]);

  // calendar grid
  const leading = firstWeekday(calYear, calMonth);
  const total = daysInMonth(calYear, calMonth);
  const cells = [];
  for (let i = 0; i < leading; i++) cells.push(null);
  for (let d = 1; d <= total; d++) cells.push(d);

  return (
    <div className="space-y-5">
      {/* ---- Scope + Period controls ---- */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          {/* Scope type */}
          <div className="inline-flex bg-zinc-100/80 p-1 rounded-md shrink-0 self-start">
            {[['all', 'All Users'], ['role', 'By Role'], ['user', 'Individual']].map(([k, lbl]) => (
              <button key={k} onClick={() => setScopeType(k)}
                className={`px-3 py-1.5 rounded text-[11px] font-semibold uppercase tracking-wider transition-colors whitespace-nowrap ${
                  scopeType === k ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
                }`}>{lbl}</button>
            ))}
          </div>

          {scopeType === 'role' && (
            <div className="relative w-full sm:w-52">
              <select value={scopeRole} onChange={e => setScopeRole(e.target.value)}
                className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm">
                <option value="">All roles</option>
                {roles.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
              <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          )}

          {scopeType === 'user' && (
            <div className="relative w-full sm:w-72">
              <Search className="size-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input value={userQuery} onChange={e => setUserQuery(e.target.value)} placeholder="Search a user..."
                className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm" />
              {userQuery && (
                <div className="absolute z-20 mt-1 w-full max-h-56 overflow-y-auto custom-scrollbar bg-white ring-1 ring-black/5 rounded-md shadow-lg">
                  {filteredUsers.length ? filteredUsers.map(u => (
                    <button key={u.id} onClick={() => { setScopeUserId(String(u.id)); setUserQuery(''); }}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-zinc-50 flex items-center justify-between gap-2">
                      <span className="font-medium text-zinc-800 truncate">{u.name}</span>
                      <span className="text-[10px] text-zinc-400 shrink-0">{u.role}</span>
                    </button>
                  )) : <p className="px-3 py-2 text-xs text-zinc-400 italic">No match.</p>}
                </div>
              )}
            </div>
          )}

          <div className="lg:ml-auto inline-flex bg-zinc-100/80 p-1 rounded-md shrink-0 self-start">
            {[['daily', 'Daily'], ['monthly', 'Monthly'], ['yearly', 'Yearly'], ['custom', 'Custom']].map(([k, lbl]) => (
              <button key={k} onClick={() => setPeriod(k)}
                className={`px-3 py-1.5 rounded text-[11px] font-semibold uppercase tracking-wider transition-colors ${
                  period === k ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
                }`}>{lbl}</button>
            ))}
          </div>
        </div>

        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">Range</span>
            <input type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)}
              className="h-9 bg-white border border-zinc-200 rounded-md px-3 text-sm shadow-sm outline-none focus:ring-2 focus:ring-primary/20" />
            <span className="text-zinc-400">to</span>
            <input type="date" value={customTo} onChange={e => setCustomTo(e.target.value)}
              className="h-9 bg-white border border-zinc-200 rounded-md px-3 text-sm shadow-sm outline-none focus:ring-2 focus:ring-primary/20" />
          </div>
        )}
      </div>

      {/* ---- Summary cards ---- */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card icon={Wifi} tone="emerald" label="Online now" value={loadingCards ? '—' : t.online_now} sub={`${scopeLabel}`} />
        <Card icon={LogIn} tone="primary" label="Logins" value={loadingCards ? '—' : t.logins} sub="in this period" />
        <Card icon={Clock} tone="amber" label="Time in app" value={loadingCards ? '—' : fmtDur(t.active_seconds)} sub="total across users" />
        <Card icon={UsersIcon} tone="zinc" label="Active users" value={loadingCards ? '—' : t.users} sub="with a session" />
      </div>

      {/* ---- Calendar (left) + Day detail (right) ---- */}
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
            <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded bg-emerald-500 inline-block" /> Activity</span>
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

        {/* Day detail */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
              <Activity className="size-4 text-primary" /> {fmtDateLong(selectedDate)}
            </h3>
            <span className="text-[11px] text-zinc-400">{scopeLabel}</span>
          </div>

          {loadingDay ? (
            <div className="h-40 flex items-center justify-center bg-white rounded-lg ring-1 ring-black/5"><Loader2 className="animate-spin size-6 text-primary" /></div>
          ) : (
            <>
              {/* Sessions on this day */}
              <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-hidden">
                <div className="px-4 py-2.5 border-b border-zinc-100 bg-zinc-50/50 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">
                  Sessions ({dayDetail.sessions.length})
                </div>
                {dayDetail.sessions.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-zinc-400 italic">No logins on this day.</p>
                ) : (
                  <div className="divide-y divide-zinc-100 max-h-72 overflow-y-auto custom-scrollbar">
                    {dayDetail.sessions.map(s => (
                      <div key={s.id} className="px-4 py-3 flex items-center gap-3">
                        <div className="size-9 rounded-full bg-zinc-100 ring-1 ring-black/5 overflow-hidden shrink-0 flex items-center justify-center text-zinc-400">
                          {s.profile_pic ? <img src={s.profile_pic} alt="" className="size-full object-cover" /> : <User className="size-4" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-zinc-900 truncate">{s.user_name}</span>
                            <span className="text-[10px] text-zinc-400 shrink-0">{s.role}</span>
                            {s.online && <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600"><Circle className="size-2 fill-emerald-500 text-emerald-500" /> online</span>}
                          </div>
                          <div className="text-[11px] text-zinc-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                            <span className="inline-flex items-center gap-1"><LogIn className="size-3 text-emerald-500" /> {fmtTime(s.started_at)}</span>
                            <span className="inline-flex items-center gap-1"><LogOut className="size-3 text-red-400" /> {s.ended_at ? fmtTime(s.ended_at) : (s.online ? 'active now' : fmtTime(s.last_seen))}</span>
                            <span className="text-zinc-300">·</span>
                            <span className="inline-flex items-center gap-1"><Clock className="size-3" /> {fmtDur(s.active_seconds)}</span>
                            <span className="text-zinc-300">·</span>
                            <span className="text-zinc-400">{deviceOf(s.user_agent)}</span>
                            {s.end_reason === 'idle' && <span className="text-[10px] text-amber-500">(auto-closed)</span>}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Action feed on this day */}
              <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-hidden">
                <div className="px-4 py-2.5 border-b border-zinc-100 bg-zinc-50/50 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">
                  What they did ({dayDetail.activities.length})
                </div>
                {dayDetail.activities.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-zinc-400 italic">No actions recorded on this day.</p>
                ) : (
                  <div className="divide-y divide-zinc-100 max-h-96 overflow-y-auto custom-scrollbar">
                    {dayDetail.activities.map(a => (
                      <div key={a.id} className="px-4 py-2.5 flex items-center gap-3">
                        <span className="text-[11px] text-zinc-400 tabular-nums w-16 shrink-0">{fmtTime(a.created_at)}</span>
                        <span className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded ring-1 ${verbColor(a.verb)} shrink-0`}>{a.verb}</span>
                        <span className="text-sm text-zinc-700 font-medium truncate">{a.module}</span>
                        <span className="text-[11px] text-zinc-400 ml-auto truncate hidden sm:block">{a.user_name}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* ---- Per-user breakdown for the period (All / Role views) ---- */}
      {scopeType !== 'user' && (
        <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-x-auto custom-scrollbar">
          <div className="px-4 py-2.5 border-b border-zinc-100 bg-zinc-50/50 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">
            Users in this period ({summary.users.length})
          </div>
          {summary.users.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-zinc-400 italic">No activity in this period.</p>
          ) : (
            <table className="w-full text-left border-collapse min-w-[560px]">
              <thead className="bg-white">
                <tr>
                  <th className="px-4 py-2.5 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">User</th>
                  <th className="px-4 py-2.5 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Role</th>
                  <th className="px-4 py-2.5 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Logins</th>
                  <th className="px-4 py-2.5 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Time in app</th>
                  <th className="px-4 py-2.5 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {summary.users.map(u => (
                  <tr key={u.user_id} className="hover:bg-zinc-50/60 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="size-8 rounded-full bg-zinc-100 ring-1 ring-black/5 overflow-hidden shrink-0 flex items-center justify-center text-zinc-400">
                          {u.profile_pic ? <img src={u.profile_pic} alt="" className="size-full object-cover" /> : <User className="size-4" />}
                        </div>
                        <span className="text-sm font-medium text-zinc-900">{u.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">{u.role}</td>
                    <td className="px-4 py-3 text-sm font-semibold text-zinc-800 tabular-nums">{u.logins}</td>
                    <td className="px-4 py-3 text-sm text-zinc-700 tabular-nums">{fmtDur(u.active_seconds)}</td>
                    <td className="px-4 py-3 text-right">
                      {u.online
                        ? <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600"><Circle className="size-2 fill-emerald-500 text-emerald-500" /> Online</span>
                        : <span className="text-[11px] text-zinc-400">{u.last_seen ? `Seen ${fmtTime(u.last_seen)}` : '—'}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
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