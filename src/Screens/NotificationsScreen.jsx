import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { API_BASE_URL } from '../apiConfig';
import {
  Bell, BookOpen, CalendarDays, Award, CheckCheck, Trash2, Loader2, Inbox,
  FlaskConical, BookMarked, Video, MessagesSquare, BookText, FileText,
  Users, Images, Utensils, ClipboardList, CalendarClock, ClipboardCheck,
  IndianRupee, Library, HelpCircle, X, Info
} from 'lucide-react';

// =====================================================================
//  NotificationsScreen
//  • Lists the logged-in user's notifications with All / Unread / Read
//    tabs (filtered client-side from a single fetch).
//  • A From/To date range filter sits on the right (no default dates).
//  • Clicking a row marks it read and jumps to the source module via
//    onNavigate(tabId). The `link` field holds the dashboard tab id
//    (the module `id` from Screens/Modules.js).
//  • Mark-all-read is supported. A row can be deleted only once it is
//    older than 30 days; recent ones are kept so fresh alerts are never
//    removed by accident. A bulk "delete older than 30 days" lives in
//    the User Guide, and any read/delete broadcasts a window event so
//    the header bell badge can refresh in real time.
//
//  Props: onNavigate(tabId) — switches the dashboard's active tab.
// =====================================================================

// Rows become individually deletable only after this many days.
const DELETE_AFTER_DAYS = 30;

// Broadcast so the header bell (unread badge) can refresh immediately,
// instead of waiting for its next poll.
const NOTIF_EVENT = 'smartedz:notifications-updated';
const pingBadge = (detail) => {
  try {
    window.dispatchEvent(detail != null ? new CustomEvent(NOTIF_EVENT, { detail }) : new CustomEvent(NOTIF_EVENT));
  } catch (e) { /* no-op */ }
};

// Per-type icon + colour. Unknown types fall back to a generic bell.
const TYPE_META = {
  homework:       { icon: BookOpen,      bg: 'bg-indigo-50',  text: 'text-indigo-600',  ring: 'ring-inset ring-indigo-600/20',  label: 'Homework' },
  event:          { icon: CalendarDays,  bg: 'bg-emerald-50', text: 'text-emerald-600', ring: 'ring-inset ring-emerald-600/20', label: 'Event' },
  timetable:      { icon: CalendarClock, bg: 'bg-lime-50',    text: 'text-lime-600',    ring: 'ring-inset ring-lime-600/20',    label: 'Timetable' },
  attendance:     { icon: ClipboardCheck,bg: 'bg-green-50',   text: 'text-green-700',   ring: 'ring-inset ring-green-600/20',   label: 'Attendance' },
  result:         { icon: Award,         bg: 'bg-amber-50',   text: 'text-amber-600',   ring: 'ring-inset ring-amber-600/20',   label: 'Result' },
  exam:           { icon: ClipboardList, bg: 'bg-red-50',     text: 'text-red-600',     ring: 'ring-inset ring-red-600/20',     label: 'Exam' },
  lab:            { icon: FlaskConical,  bg: 'bg-sky-50',     text: 'text-sky-600',     ring: 'ring-inset ring-sky-600/20',     label: 'Lab' },
  lesson_plan:    { icon: BookMarked,    bg: 'bg-violet-50',  text: 'text-violet-600',  ring: 'ring-inset ring-violet-600/20',  label: 'Lesson Plan' },
  online_class:   { icon: Video,         bg: 'bg-rose-50',    text: 'text-rose-600',    ring: 'ring-inset ring-rose-600/20',    label: 'Online Class' },
  group_chat:     { icon: MessagesSquare,bg: 'bg-teal-50',    text: 'text-teal-600',    ring: 'ring-inset ring-teal-600/20',    label: 'Group' },
  syllabus:       { icon: BookText,      bg: 'bg-blue-50',    text: 'text-blue-600',    ring: 'ring-inset ring-blue-600/20',    label: 'Syllabus' },
  study_material: { icon: FileText,      bg: 'bg-cyan-50',    text: 'text-cyan-600',    ring: 'ring-inset ring-cyan-600/20',    label: 'Study Material' },
  ptm:            { icon: Users,         bg: 'bg-fuchsia-50', text: 'text-fuchsia-600', ring: 'ring-inset ring-fuchsia-600/20', label: 'PTM' },
  gallery:        { icon: Images,        bg: 'bg-pink-50',    text: 'text-pink-600',    ring: 'ring-inset ring-pink-600/20',    label: 'Gallery' },
  meals:          { icon: Utensils,      bg: 'bg-orange-50',  text: 'text-orange-600',  ring: 'ring-inset ring-orange-600/20',  label: 'Food Menu' },
  fee:            { icon: IndianRupee,   bg: 'bg-amber-50',   text: 'text-amber-600',   ring: 'ring-inset ring-amber-600/20',   label: 'Fee Reminder' },
  library:        { icon: Library,       bg: 'bg-rose-50',    text: 'text-rose-600',    ring: 'ring-inset ring-rose-600/20',    label: 'Library' }
};
const FALLBACK_META = { icon: Bell, bg: 'bg-zinc-100', text: 'text-zinc-600', ring: 'ring-inset ring-zinc-200', label: 'Notification' };

// The notification `link` must be a module `id` from Modules.js for
// onNavigate to switch tabs. A few modules have a lower/kebab-case id but
// a capitalised module_name (Attendance->attendance, Timetable->timetable,
// Reports->reports, etc.), and some older notifications were stored with
// the module_name. Normalise those here so navigation always lands —
// anything already matching an id falls through unchanged.
const LINK_ALIASES = {
  attendance:           'attendance',
  timetable:            'timetable',
  reports:              'reports',
  overview:             'overview',
  'manage logins':      'manage-login',
  'academic calendar':  'academic-calendar',
  profile:              'profile',
  notifications:        'notifications',
  // Fee reminders: new ones already send 'FeeManagement'; this also catches
  // any earlier ones that were stored with 'fees' so they navigate too.
  fees:                 'FeeManagement',
  fee:                  'FeeManagement'
};
const resolveLink = (link) => {
  if (!link) return link;
  return LINK_ALIASES[String(link).trim().toLowerCase()] || link;
};

// created_at comes back as a naive UTC string (server runs UTC). Tag it as
// UTC so the browser localises it correctly. Shared by timeAgo + the age
// check + the date-range filter.
const toDateObj = (s) => {
  if (!s) return null;
  let v = String(s);
  const hasTz = /[zZ]$/.test(v) || /[+-]\d\d:?\d\d$/.test(v);
  if (!hasTz) v = v.replace(' ', 'T') + 'Z';
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};

const timeAgo = (s) => {
  const d = toDateObj(s);
  if (!d) return '';
  const sec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (sec < 60) return 'just now';
  const min = Math.floor(sec / 60); if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);  if (hr < 24)  return `${hr}h ago`;
  const day = Math.floor(hr / 24);  if (day < 7)  return `${day}d ago`;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

// Local YYYY-MM-DD, for comparing against the date-range inputs.
const ymdLocal = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// A row may be removed by the user only once it is older than 30 days.
const isDeletable = (n) => {
  const d = toDateObj(n.created_at);
  if (!d) return false;
  return (Date.now() - d.getTime()) > DELETE_AFTER_DAYS * 86400000;
};

// User-Guide content — same shape/style as the other module guides.
const GUIDE_STEPS = [
  ['1 · What this is', 'Every school activity that concerns you — homework, events, results, fee reminders, gallery albums and more — lands here, newest first. The red number on the bell is how many you have not yet opened.'],
  ['2 · All / Unread / Read', 'Use the three tabs to switch between everything, only the ones you have not read, or only the ones you have. The count under the title always shows how many are still unread.'],
  ['3 · Filter by date', 'Use the From and To boxes on the right to narrow the list to a date range — handy for finding an older notice. Leave them empty to see everything; use Clear to reset them.'],
  ['4 · Open a notification', 'Tap any row to mark it read and jump straight to the screen it came from (a homework alert opens Homework, a fee reminder opens Fees, and so on).'],
  ['5 · Mark all read', 'The Mark all read button clears every unread dot at once, so the bell badge goes back to zero.'],
  ['6 · Removing notifications', 'Recent notifications (the last 30 days) cannot be deleted — this keeps fresh alerts from being lost by accident. Once a notification is more than 30 days old, a small bin icon appears on its row so you can remove it.'],
];
const GUIDE_NOTE = 'Tidy up in one go: whenever you have notifications older than 30 days, a "Delete older than 30 days" button appears at the top next to User Guide — it clears all of them at once. Anything newer is always kept. (Schools can also turn on automatic cleanup so very old notifications are removed on their own.)';

export default function NotificationsScreen({ onNavigate }) {
  const { user } = useAuth();
  const [items, setItems]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all'); // 'all' | 'unread' | 'read'
  const [busy, setBusy]     = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [fromDate, setFromDate]   = useState(''); // no default date
  const [toDate, setToDate]       = useState(''); // no default date

  // Fetch the user's notifications once; the tabs + date range filter in-memory.
  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/notifications/${user.id}?limit=100`);
      const d = await res.json();
      setItems(Array.isArray(d) ? d : []);
    } catch (e) { console.error(e); setItems([]); }
    setLoading(false);
  }, [user]);

  useEffect(() => { load(); }, [load]);

  // Keep the list fresh when the user comes back to the tab/window.
  useEffect(() => {
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  const unreadCount = items.filter(n => !n.is_read).length;
  const dateActive = !!(fromDate || toDate);
  // Is there anything older than 30 days? Drives the bulk-delete button.
  const hasOld = items.some(isDeletable);

  // Visible list for the active tab + date range.
  const visible = items.filter(n => {
    const tabOk =
      filter === 'unread' ? !n.is_read :
      filter === 'read'   ? !!n.is_read :
      true;
    if (!tabOk) return false;

    if (dateActive) {
      const d = toDateObj(n.created_at);
      if (!d) return false;
      const day = ymdLocal(d);
      if (fromDate && day < fromDate) return false;
      if (toDate && day > toDate) return false;
    }
    return true;
  });

  const markRead = async (id) => {
    const wasUnread = items.some(n => n.id === id && !n.is_read);
    if (!wasUnread) return;
    const newUnread = Math.max(0, unreadCount - 1);
    setItems(prev => prev.map(n => n.id === id ? { ...n, is_read: 1 } : n));
    pingBadge({ unreadCount: newUnread });   // instant: badge drops right away
    try {
      await fetch(`${API_BASE_URL}/notifications/${id}/read`, { method: 'PUT' });
      pingBadge({ unreadCount: newUnread }); // confirm once the server agrees (accurate)
    } catch (e) { console.error(e); }
  };

  const handleClick = async (n) => {
    if (!n.is_read) await markRead(n.id);
    const target = resolveLink(n.link);
    if (target && typeof onNavigate === 'function') onNavigate(target);
  };

  const markAll = async () => {
    if (!user?.id) return;
    setBusy(true);
    setItems(prev => prev.map(n => ({ ...n, is_read: 1 })));
    pingBadge({ unreadCount: 0 });
    try {
      await fetch(`${API_BASE_URL}/notifications/${user.id}/read-all`, { method: 'PUT' });
      pingBadge({ unreadCount: 0 });
    } catch (e) { console.error(e); }
    setBusy(false);
  };

  const remove = async (e, id) => {
    e.stopPropagation();
    const wasUnread = items.some(n => n.id === id && !n.is_read);
    const newUnread = wasUnread ? Math.max(0, unreadCount - 1) : unreadCount;
    setItems(prev => prev.filter(n => n.id !== id));
    pingBadge({ unreadCount: newUnread });
    try {
      await fetch(`${API_BASE_URL}/notifications/${id}`, { method: 'DELETE' });
      pingBadge({ unreadCount: newUnread });
    } catch (err) { console.error(err); }
  };

  // Bulk delete everything older than 30 days (alternative to row-by-row).
  const clearOld = async () => {
    if (!user?.id) return;
    setBusy(true);
    try {
      await fetch(`${API_BASE_URL}/notifications/${user.id}/clear-old?days=${DELETE_AFTER_DAYS}`, { method: 'DELETE' });
      await load();
      pingBadge();
    } catch (e) { console.error(e); }
    setBusy(false);
    setShowGuide(false);
  };

  const emptyText = dateActive
    ? 'No notifications in this date range.'
    : filter === 'unread'
      ? 'No unread notifications.'
      : filter === 'read'
        ? 'No read notifications.'
        : 'No notifications yet.';

  const TABS = [
    { k: 'all',    label: 'All' },
    { k: 'unread', label: 'Unread' },
    { k: 'read',   label: 'Read' }
  ];

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-4 sm:space-y-6 animate-in fade-in duration-300">

      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="flex flex-col">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight flex items-center gap-2">
            <Bell className="text-primary size-5" /> Notifications
          </h1>
          <p className="text-sm text-zinc-500 mt-1 font-medium">
            {unreadCount > 0 ? `${unreadCount} unread` : 'You are all caught up.'}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button onClick={() => setShowGuide(true)}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 hover:text-primary ring-1 ring-zinc-200 px-2.5 py-1.5 rounded-md hover:bg-zinc-50 transition-colors shrink-0 self-start">
            <HelpCircle className="size-3.5" /> User Guide
          </button>
          {hasOld && (
            <button onClick={clearOld} disabled={busy}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-red-600 hover:text-red-700 ring-1 ring-red-200 px-2.5 py-1.5 rounded-md hover:bg-red-50 transition-colors shrink-0 self-start disabled:opacity-50">
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} Delete older than 30 days
            </button>
          )}
          {items.some(n => !n.is_read) && (
            <button onClick={markAll} disabled={busy}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-white border border-zinc-200 text-zinc-700 text-xs font-semibold hover:bg-zinc-50 transition-colors disabled:opacity-50 shadow-sm">
              <CheckCheck className="size-3.5" /> Mark all read
            </button>
          )}
        </div>
      </header>

      {/* Filter tabs (left) + date range (right) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex bg-zinc-100/80 p-1 rounded-md ring-1 ring-inset ring-black/5 w-fit">
          {TABS.map(t => (
            <button key={t.k} onClick={() => setFilter(t.k)}
              className={`px-3 py-1.5 rounded text-[11px] font-semibold uppercase tracking-wider transition-colors ${
                filter === t.k ? 'bg-white text-zinc-900 shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
              }`}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">From</span>
          <div className="inline-flex items-center gap-2 bg-white ring-1 ring-zinc-200 rounded-md px-3 py-1.5 shadow-sm">
            <input type="date" value={fromDate} max={toDate || undefined}
              onChange={e => setFromDate(e.target.value)}
              className="text-xs font-medium text-zinc-700 bg-transparent outline-none [color-scheme:light] cursor-pointer" />
          </div>
          <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">To</span>
          <div className="inline-flex items-center gap-2 bg-white ring-1 ring-zinc-200 rounded-md px-3 py-1.5 shadow-sm">
            <input type="date" value={toDate} min={fromDate || undefined}
              onChange={e => setToDate(e.target.value)}
              className="text-xs font-medium text-zinc-700 bg-transparent outline-none [color-scheme:light] cursor-pointer" />
          </div>
          {dateActive && (
            <button onClick={() => { setFromDate(''); setToDate(''); }}
              className="text-[11px] font-semibold text-zinc-500 hover:text-red-500 transition-colors px-1.5">
              Clear
            </button>
          )}
        </div>
      </div>

      {/* List — full content width, same as every other module */}
      {loading ? (
        <div className="h-64 flex items-center justify-center">
          <Loader2 className="animate-spin size-8 text-primary" />
        </div>
      ) : visible.length === 0 ? (
        <div className="w-full bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center">
          <Inbox className="size-10 text-zinc-300 mb-3" />
          <p className="text-zinc-500 text-sm font-medium">{emptyText}</p>
          <p className="text-zinc-400 text-xs mt-1.5 font-medium">
            You'll be notified here about homework, labs, classes, results and more.
          </p>
        </div>
      ) : (
        <div className="w-full bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-hidden divide-y divide-zinc-100">
          {visible.map(n => {
            const meta = TYPE_META[n.type] || FALLBACK_META;
            const Icon = meta.icon;
            const deletable = isDeletable(n);
            return (
              <div key={n.id} onClick={() => handleClick(n)}
                className={`group flex items-start gap-3 sm:gap-4 p-4 sm:px-5 cursor-pointer transition-colors ${
                  n.is_read ? 'hover:bg-zinc-50/60' : 'bg-primary/[0.03] hover:bg-primary/[0.06]'
                }`}>
                <div className={`size-9 rounded-md ${meta.bg} ${meta.text} ring-1 ${meta.ring} flex items-center justify-center shrink-0`}>
                  <Icon className="size-4" />
                </div>

                {/* Title + body take the free space; meta sits on the right on wide screens */}
                <div className="flex-1 min-w-0 flex flex-col lg:flex-row lg:items-start lg:gap-6">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className={`text-sm truncate ${n.is_read ? 'font-medium text-zinc-700' : 'font-semibold text-zinc-900'}`}>
                        {n.title}
                      </p>
                      {!n.is_read && <span className="size-1.5 rounded-full bg-primary shrink-0" />}
                    </div>
                    {n.body && <p className="text-xs text-zinc-500 mt-0.5 line-clamp-2 font-medium">{n.body}</p>}
                    <span className="text-[10px] font-medium text-zinc-400 uppercase tracking-wider mt-1 inline-block lg:hidden">
                      {meta.label} · {timeAgo(n.created_at)}
                    </span>
                  </div>

                  <div className="hidden lg:flex items-center gap-2 shrink-0 pt-0.5">
                    <span className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ${meta.bg} ${meta.text} ring-1 ${meta.ring}`}>
                      {meta.label}
                    </span>
                    <span className="text-[10px] font-medium text-zinc-400 uppercase tracking-wider tabular-nums w-20 text-right">
                      {timeAgo(n.created_at)}
                    </span>
                  </div>
                </div>

                {/* Delete only appears once the notification is older than 30 days. */}
                {deletable ? (
                  <button onClick={(e) => remove(e, n.id)} title="Remove (older than 30 days)"
                    className="p-1.5 rounded-md text-zinc-400 hover:text-red-500 hover:bg-red-50 transition-colors opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 shrink-0">
                    <Trash2 className="size-3.5" />
                  </button>
                ) : (
                  <span className="p-1.5 size-7 shrink-0" aria-hidden="true" />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* User Guide modal — visible to everyone */}
      {showGuide && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-900/50 backdrop-blur-sm p-4" onClick={() => setShowGuide(false)}>
          <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-lg max-h-[85vh] overflow-y-auto shadow-xl" onClick={ev => ev.stopPropagation()}>
            <div className="bg-primary text-white px-5 py-3 flex items-center justify-between sticky top-0">
              <span className="text-sm font-bold flex items-center gap-2"><HelpCircle className="size-4" /> Using Notifications</span>
              <button onClick={() => setShowGuide(false)} className="text-white/80 hover:text-white"><X className="size-5" /></button>
            </div>
            <div className="p-5 space-y-3">
              {GUIDE_STEPS.map(([t, d], i) => (
                <div key={i} className="rounded-md ring-1 ring-zinc-100 bg-zinc-50/60 p-3">
                  <p className="text-xs font-semibold text-zinc-800">{t}</p>
                  <p className="text-[11px] text-zinc-600 leading-relaxed mt-1">{d}</p>
                </div>
              ))}
              <div className="rounded-md bg-blue-50/60 ring-1 ring-blue-100 p-3 flex gap-2">
                <Info className="size-4 text-blue-500 shrink-0 mt-0.5" />
                <p className="text-[11px] text-blue-800 leading-relaxed">{GUIDE_NOTE}</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}