import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { usePermissions } from '../../Screens/PermissionsContext';
import { API_BASE_URL } from '../../apiConfig';
import { CalendarDays, Clock, LayoutGrid, Plus, Trash2, Save, Download, Coffee, AlertCircle, ChevronDown, Users, Search, GraduationCap, CalendarRange, HelpCircle, X, ShieldCheck } from 'lucide-react';

// =====================================================================
//  HOW THIS MODULE WORKS
//  ---------------------------------------------------------------------
//  The whole timetable is anchored to the institution's ACTIVE academic
//  year. The backend resolves it via resolveYearId(); every read/write
//  is scoped to that year, so switching the active year under Academics
//  switches the timetable everyone sees.
//
//  Roles:
//   • Student / Teacher        -> read-only "My Timetable" (own schedule).
//   • Edit OR Delete perm      -> full manager view with three tabs:
//        [ Class Timetable ] [ Teachers Timetable ] [ Days & Periods ]
//   • Read-only (view perm)    -> "Class Timetable" tab only (disabled).
//
//  Setup flow (Days & Periods tab — now the LAST tab):
//   1. Tick the working days.
//   2. Define the bell schedule (periods + breaks). Times are entered
//      MANUALLY as HH:MM with an AM / PM dropdown — no native time
//      picker. Internally everything is stored in 24-hour "HH:MM" form
//      so it stays compatible with the grids and the personal view.
//   3. ONE "Save Days & Periods" button persists BOTH the working days
//      and the bell schedule together. Once saved the data is read back
//      from the backend, so it survives a page refresh.
//
//  Filling grids:
//   • Class Timetable   -> per class, pick subject + teacher (+ room).
//   • Teachers Timetable-> per teacher, pick class + subject (+ room).
//  Both write to the SAME shared timetable_entries table and warn on
//  teacher / class clashes before saving.
// =====================================================================

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Natural, number-aware compare so "Class 2" sorts before "Class 10".
const _natCmp = (a, b) =>
  String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

// Pattern B helper: group the flat classes list by class name, preserving the
// incoming order (the backend already returns them naturally sorted).
function groupClassRows(classes = []) {
  const map = new Map();
  (classes || []).forEach(c => {
    if (!map.has(c.className)) map.set(c.className, []);
    map.get(c.className).push(c);
  });
  return Array.from(map.entries()).map(([className, rows]) => ({
    className,
    rows: [...rows].sort((x, y) => _natCmp(x.section || '', y.section || '')),
    hasSections: rows.some(r => r.section)
  }));
}

const fmtTime = (t) => {
  if (!t) return '';
  const [h, m] = t.split(':');
  const hh = parseInt(h, 10);
  const mm = m || '00';
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const h12 = ((hh + 11) % 12) + 1;
  return `${h12}:${mm} ${ampm}`;
};

// Render a UTC audit timestamp (Railway stores UTC) as an IST date + time.
const fmtIST = (val) => {
  if (!val) return '';
  let d;
  if (typeof val === 'string' && !val.includes('T') && !val.endsWith('Z')) {
    d = new Date(val.replace(' ', 'T') + 'Z');
  } else {
    d = new Date(val);
  }
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true
  });
};

// --- 12h <-> 24h helpers for the manual time inputs -----------------
// 24h "HH:MM"  ->  { t12: "hh:mm", ap: "AM"|"PM" }
const split24 = (t) => {
  if (!t) return { t12: '', ap: 'AM' };
  const [h, m] = t.split(':');
  const hh = parseInt(h, 10);
  if (isNaN(hh)) return { t12: '', ap: 'AM' };
  const mm = String(m || '00').padStart(2, '0').slice(0, 2);
  const ap = hh >= 12 ? 'PM' : 'AM';
  const h12 = ((hh + 11) % 12) + 1;
  return { t12: `${String(h12).padStart(2, '0')}:${mm}`, ap };
};

// "hh:mm" (12h) + ap  ->  24h "HH:MM", or '' when invalid
const join24 = (t12, ap) => {
  if (!t12) return '';
  const m = String(t12).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  let hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (hh < 1 || hh > 12 || mm < 0 || mm > 59) return '';
  if (ap === 'PM' && hh !== 12) hh += 12;
  if (ap === 'AM' && hh === 12) hh = 0;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};

// =====================================================================
//  ACTIVE-YEAR BADGE — read-only context chip, identical to Attendance.
// =====================================================================
function YearBadge({ name, known }) {
  if (!known) return null;
  // No active year: say so. Naming a year the timetable isn't actually
  // stored against would be worse than showing nothing.
  if (!name) {
    return (
      <div className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-red-50 ring-1 ring-red-500/20 text-red-700 text-xs font-semibold whitespace-nowrap self-start sm:self-auto"
        title="Set a year active under Manage Logins → Academics Year">
        <AlertCircle className="size-3.5" /> No active academic year
      </div>
    );
  }
  return (
    <div className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary/5 ring-1 ring-primary/15 text-primary text-xs font-semibold whitespace-nowrap self-start sm:self-auto">
      <CalendarRange className="size-3.5" /> Academic Year: {name}
    </div>
  );
}

// Shared hook: fetch the institution's ACTIVE academic year name (for the badge).
function useActiveYearName(user) {
  const [activeYearName, setActiveYearName] = useState('');
  const [known, setKnown] = useState(false);
  useEffect(() => {
    if (!user?.institutionId) return;
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/admin/data/${user.institutionId}`);
        const data = await res.json();
        const list = data.academicYears || [];
        // ACTIVE only — no fallback to list[0].
        const active = list.find(y => y.isActive);
        setActiveYearName(active ? (active.name || '') : '');
      } catch (e) { console.error('academic year load:', e); }
      setKnown(true);
    })();
  }, [user]);
  return { activeYearName, known };
}

// =====================================================================
//  ENTRY POINT
// =====================================================================
export default function Timetable() {
  const { user } = useAuth();
  const { can, loading: permsLoading, isAllAccess } = usePermissions();

  const role = (user?.role || '').toLowerCase();
  const isStudent = role.includes('student');
  const isTeacher = role.includes('teacher');
  const canEdit   = can('Timetable', 'edit');
  const canDelete = can('Timetable', 'delete');
  const canRead   = can('Timetable', 'read');

  const isManager = canEdit || canDelete;   // edit OR delete => can configure
  // The setup guide is written for whoever actually builds the timetable.
  const fullAccess = !!isAllAccess || (canEdit && canDelete);

  if (permsLoading) {
    return (
      <div className="h-96 flex items-center justify-center">
        <div className="size-8 border-4 border-zinc-200 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  // Students and teachers always get their own personal, read-only timetable.
  if (isStudent || isTeacher) {
    return <PersonalTimetable user={user} mode={isStudent ? 'student' : 'teacher'} />;
  }

  // Everyone else needs at least read access to view anything.
  if (!isManager && !canRead) {
    return (
      <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12">
        <div className="ring-1 ring-black/5 bg-white rounded-lg p-6 sm:p-10 text-center max-w-2xl mx-auto flex flex-col items-center">
          <AlertCircle className="text-accent mb-3 size-10 shrink-0" />
          <h2 className="text-lg font-semibold text-zinc-900">No Access</h2>
          <p className="text-sm text-zinc-500 mt-1">You don't have permission to view the timetable.</p>
        </div>
      </div>
    );
  }

  return <AdminTimetable user={user} canEdit={canEdit} canDelete={canDelete} isManager={isManager} fullAccess={fullAccess} />;
}

// =====================================================================
//  ADMIN / MANAGER + READ-ONLY VIEWER VIEW
// =====================================================================
function AdminTimetable({ user, canEdit, canDelete, isManager, fullAccess }) {
  const [data, setData] = useState({
    academic_year_id: null,
    days: [], periods: [], entries: [],
    classes: [], teachers: [], subjects: [],
    teacherSubjects: {}, metaByClass: {}
  });
  const [loading, setLoading] = useState(true);

  // Class Timetable is the default tab for everyone (managers included).
  const [activeTab, setActiveTab] = useState('grid');
  const [help, setHelp] = useState(false);
  // Active academic year name — shown as a read-only badge (like Attendance).
  const { activeYearName, known: yearKnown } = useActiveYearName(user);

  const fetchData = useCallback(async () => {
    if (!user?.institutionId) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/timetable/${user.institutionId}`);
      const json = await res.json();
      setData(json);
    } catch (e) { console.error('Timetable fetch error:', e); }
    setLoading(false);
  }, [user]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Per subject-class TIMETABLE scope: a subject is offered in a class's
  // timetable only when its link says in_timetable = 1 (a subject with no
  // class links at all is treated as available to every class).
  const [ttScope, setTtScope] = useState({ any: {}, tt: {} });
  useEffect(() => {
    if (!user?.institutionId) return;
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/admin/subject-classes/${user.institutionId}`);
        const rows = await res.json();
        const any = {}, tt = {};
        (Array.isArray(rows) ? rows : []).forEach(r => {
          (any[r.subject_id] = any[r.subject_id] || new Set()).add(Number(r.class_id));
          if (Number(r.in_timetable) === 1) (tt[r.subject_id] = tt[r.subject_id] || new Set()).add(Number(r.class_id));
        });
        setTtScope({ any, tt });
      } catch (e) { console.error('subject scope load:', e); }
    })();
  }, [user]);
  const ttAllowed = useCallback((subjectId, classId) => {
    const all = ttScope.any[subjectId];
    if (!all || all.size === 0) return true;                 // unlinked → every class
    return (ttScope.tt[subjectId] || new Set()).has(Number(classId));
  }, [ttScope]);

  if (loading) {
    return (
      <div className="h-96 flex items-center justify-center">
        <div className="size-8 border-4 border-zinc-200 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  if (!data.academic_year_id) {
    return (
      <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12">
        <div className="ring-1 ring-black/5 bg-white rounded-lg p-6 sm:p-10 text-center max-w-2xl mx-auto flex flex-col items-center">
          <AlertCircle className="text-accent mb-3 size-10 shrink-0" />
          <h2 className="text-lg font-semibold text-zinc-900">No Active Academic Year</h2>
          <p className="text-sm text-zinc-500 mt-1 max-w-[50ch] leading-relaxed">
            The timetable belongs to an academic year. Open <strong>Manage Logins → Academics</strong>,
            create a year and click <em>Set as Active</em>, then come back.
          </p>
        </div>
      </div>
    );
  }

  // Build the tab set from permissions.
  //  • Class Timetable    -> everyone with view access (read-only sees disabled inputs)
  //  • Teachers Timetable -> managers only (edit/delete)
  //  • Days & Periods     -> managers only (edit/delete) — kept LAST.
  const tabs = [];
  tabs.push({ id: 'grid', label: 'Class Timetable', icon: LayoutGrid });
  if (isManager) tabs.push({ id: 'teachers', label: 'Teachers Timetable', icon: Users });
  if (isManager) tabs.push({ id: 'setup',    label: 'Days & Periods',     icon: Clock });

  const tabIds = tabs.map(t => t.id);
  const current = tabIds.includes(activeTab) ? activeTab : tabIds[0];
  const tabProps = { data, fetchData, user, canEdit, ttAllowed, yearName: activeYearName };

  return (
    <div className="w-full pt-3 lg:pt-4 pb-6 lg:pb-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12">
      {/* 1. Page Header */}
      <header className="mb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight">Timetable</h1>
          <p className="text-sm text-zinc-500 max-w-[56ch]">
            Configure the school's weekly schedule once, then fill in each class's grid.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          {fullAccess && (
            <button onClick={() => setHelp(true)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 hover:text-primary ring-1 ring-zinc-200 px-2.5 py-1.5 rounded-md hover:bg-zinc-50 transition-colors">
              <HelpCircle className="size-3.5" /> User Guide
            </button>
          )}
          <YearBadge name={activeYearName} known={yearKnown} />
        </div>
      </header>

      {/* Segmented Tabs - Horizontally Scrollable on Mobile */}
      <div className="flex items-center gap-2 mb-5 sm:mb-6 border-b border-zinc-200 pb-3 overflow-x-auto custom-scrollbar w-full">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              current === t.id
                ? 'bg-primary text-white'
                : 'text-zinc-600 hover:bg-zinc-50 border border-zinc-200'
            }`}
          >
            <t.icon className="size-3.5 shrink-0" /> {t.label}
          </button>
        ))}
      </div>

      <div className="min-h-[500px]">
        {current === 'setup'    && isManager && <SetupTab    {...tabProps} />}
        {current === 'grid'     &&              <GridTab     {...tabProps} />}
        {current === 'teachers' && isManager && <TeachersTimetableTab {...tabProps} />}
      </div>

      {help && fullAccess && <HelpModal tab={current} onClose={() => setHelp(false)} />}
    </div>
  );
}

// =====================================================================
//  SUB-COMPONENT 1: SetupTab — Days + Periods (ONE save button)
//  Times are entered manually as HH:MM with an AM / PM dropdown.
//  Saving persists working days AND periods together, then refetches,
//  so the data is read back from the backend and survives a refresh.
// =====================================================================
function SetupTab({ data, fetchData, user, canEdit }) {
  const [days, setDays] = useState(() => {
    return DAY_NAMES.map((name, idx) => {
      const existing = data.days.find(d => d.day_index === idx);
      return {
        day_index: idx,
        day_name:  existing?.day_name || name,
        is_working: existing ? !!existing.is_working : (idx < 5)
      };
    });
  });

  const [periods, setPeriods] = useState(() => {
    if (data.periods.length > 0) {
      return data.periods.map(p => {
        const s = split24((p.start_time || '').slice(0, 5));
        const e = split24((p.end_time   || '').slice(0, 5));
        return {
          id: p.id,                       // keep the DB row id so a save edits
          period_index: p.period_index,   // this period in place (entries survive)
          name: p.name,
          start12: s.t12, start_ap: s.ap,
          end12:   e.t12, end_ap:   e.ap,
          is_break: !!p.is_break
        };
      });
    }
    return [{ period_index: 1, name: 'Period 1', start12: '09:00', start_ap: 'AM', end12: '09:45', end_ap: 'AM', is_break: false }];
  });

  const [saving, setSaving] = useState(false);

  const toggleDay = (idx) => {
    if (!canEdit) return;
    setDays(prev => prev.map(d => d.day_index === idx ? { ...d, is_working: !d.is_working } : d));
  };

  const addPeriod = (isBreak = false) => {
    const last = periods[periods.length - 1];
    setPeriods([...periods, {
      period_index: periods.length + 1,
      name: isBreak ? 'Lunch Break' : `Period ${periods.length + 1}`,
      start12: last?.end12 || '09:00',
      start_ap: last?.end_ap || 'AM',
      end12: '',
      end_ap: last?.end_ap || 'AM',
      is_break: isBreak
    }]);
  };

  const updatePeriod = (idx, key, val) => {
    setPeriods(prev => prev.map((p, i) => i === idx ? { ...p, [key]: val } : p));
  };

  const removePeriod = (idx) => {
    setPeriods(prev => prev
      .filter((_, i) => i !== idx)
      .map((p, i) => ({ ...p, period_index: i + 1 })));
  };

  // --- ONE button: saves working days AND periods together ----------
  const saveAll = async () => {
    // Validate + build the periods payload in 24h form.
    const prepared = [];
    for (const p of periods) {
      if (!p.name?.trim()) return alert('Every period needs a name.');
      const start_time = join24(p.start12, p.start_ap);
      const end_time   = join24(p.end12, p.end_ap);

      if (!start_time || !end_time) return alert(`"${p.name}" needs a valid start and end time. Enter as HH:MM (e.g. 09:00) and pick AM/PM.`);
      if (start_time >= end_time)   return alert(`"${p.name}" end time must be after start time.`);

      prepared.push({ id: p.id ?? null, period_index: prepared.length + 1, name: p.name, start_time, end_time, is_break: p.is_break });
    }

    if (prepared.length === 0) return alert('Add at least one period.');
    if (!window.confirm('Saving will update the working days and the bell schedule. Your existing class timetables are kept — only a period you removed clears its own entries. Continue?')) return;

    setSaving(true);
    try {
      // 1) Working days
      const daysRes = await fetch(`${API_BASE_URL}/admin/timetable/days`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ institutionId: user.institutionId, academic_year_id: data.academic_year_id, days })
      });
      if (!daysRes.ok) throw new Error('days');

      // 2) Periods / breaks
      const periodsRes = await fetch(`${API_BASE_URL}/admin/timetable/periods`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ institutionId: user.institutionId, academic_year_id: data.academic_year_id, periods: prepared })
      });
      if (!periodsRes.ok) throw new Error('periods');

      alert('Days & periods saved.');
      fetchData();   // read back from backend -> survives refresh
    } catch (e) {
      alert('Failed to save. Please try again.');
    }
    setSaving(false);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Column 1: Working Days */}
        <div className="lg:col-span-5 ring-1 ring-black/5 bg-white rounded-lg flex flex-col">
          <div className="px-5 py-4 border-b border-zinc-100 flex items-center gap-2">
            <CalendarDays className="size-4 text-primary shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">Working Days</h2>
              <p className="text-[11px] text-zinc-500 mt-0.5">Tick the days your school operates.</p>
            </div>
          </div>
          <div className="p-5 flex flex-col gap-2">
            {days.map(d => (
              <label key={d.day_index}
                className={`flex items-center gap-3 p-3 rounded-md ring-1 transition-all cursor-pointer ${
                  d.is_working ? 'bg-primary/5 ring-primary/30' : 'bg-zinc-50 ring-black/5 hover:ring-zinc-200'
                } ${!canEdit ? 'opacity-60 cursor-not-allowed' : ''}`}>
                <input
                  type="checkbox"
                  checked={d.is_working}
                  onChange={() => toggleDay(d.day_index)}
                  disabled={!canEdit}
                  className="size-4 accent-primary cursor-pointer rounded border-zinc-300 text-primary focus:ring-primary"
                />
                <span className="text-sm font-medium text-zinc-700">{d.day_name}</span>
                {d.is_working && <span className="ml-auto text-[10px] font-semibold text-primary uppercase tracking-wider">Working</span>}
              </label>
            ))}
          </div>
        </div>

        {/* Column 2: Periods */}
        <div className="lg:col-span-7 ring-1 ring-black/5 bg-white rounded-lg flex flex-col">
          <div className="px-5 py-4 border-b border-zinc-100 flex items-center gap-2">
            <Clock className="size-4 text-primary shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">Periods & Breaks</h2>
              <p className="text-[11px] text-zinc-500 mt-0.5">The bell schedule — applied globally to all classes. Type the time as HH:MM and pick AM / PM.</p>
            </div>
          </div>

          <div className="p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex flex-col gap-3">
              {periods.map((p, idx) => (
                <div key={idx} className={`flex flex-col gap-3 p-3 rounded-md ring-1 ${
                  p.is_break ? 'bg-amber-50 ring-amber-200' : 'bg-white ring-zinc-200'
                }`}>
                  {/* Row 1: index/label + name + delete */}
                  <div className="flex items-center gap-3 w-full">
                    <div className="flex items-center gap-2 shrink-0 text-zinc-400">
                      {p.is_break ? <Coffee className="size-4 text-amber-600" /> : <span className="text-sm font-semibold tabular-nums text-zinc-500 w-4 text-center">{idx + 1}</span>}
                      <span className="sm:hidden text-xs font-semibold uppercase text-zinc-500 tracking-wider">
                        {p.is_break ? 'Break' : 'Period'}
                      </span>
                    </div>
                    <input
                      placeholder="Name" disabled={!canEdit}
                      value={p.name}
                      onChange={e => updatePeriod(idx, 'name', e.target.value)}
                      className="h-9 flex-1 rounded border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:opacity-60"
                    />
                    {canEdit && (
                      <button onClick={() => removePeriod(idx)} className="text-zinc-400 hover:text-accent p-1 transition-colors shrink-0">
                        <Trash2 className="size-4 shrink-0" />
                      </button>
                    )}
                  </div>

                  {/* Row 2: manual time entry — start / end, each HH:MM + AM-PM */}
                  <div className="flex flex-wrap items-center gap-2 sm:pl-9">
                    {/* Start */}
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase text-zinc-400 tracking-wider w-8">From</span>
                      <input
                        type="text" inputMode="numeric" maxLength={5} disabled={!canEdit}
                        placeholder="HH:MM" value={p.start12}
                        onChange={e => updatePeriod(idx, 'start12', e.target.value)}
                        className="h-9 w-20 rounded border border-zinc-200 bg-white px-2 text-sm tabular-nums text-center text-zinc-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:opacity-60"
                      />
                      <div className="relative">
                        <select
                          disabled={!canEdit} value={p.start_ap}
                          onChange={e => updatePeriod(idx, 'start_ap', e.target.value)}
                          className="h-9 rounded border border-zinc-200 bg-white pl-2 pr-6 text-sm text-zinc-900 appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:opacity-60">
                          <option value="AM">AM</option>
                          <option value="PM">PM</option>
                        </select>
                        <ChevronDown className="size-3 text-zinc-400 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>

                    {/* End */}
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase text-zinc-400 tracking-wider w-8 text-right sm:text-left">To</span>
                      <input
                        type="text" inputMode="numeric" maxLength={5} disabled={!canEdit}
                        placeholder="HH:MM" value={p.end12}
                        onChange={e => updatePeriod(idx, 'end12', e.target.value)}
                        className="h-9 w-20 rounded border border-zinc-200 bg-white px-2 text-sm tabular-nums text-center text-zinc-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:opacity-60"
                      />
                      <div className="relative">
                        <select
                          disabled={!canEdit} value={p.end_ap}
                          onChange={e => updatePeriod(idx, 'end_ap', e.target.value)}
                          className="h-9 rounded border border-zinc-200 bg-white pl-2 pr-6 text-sm text-zinc-900 appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:opacity-60">
                          <option value="AM">AM</option>
                          <option value="PM">PM</option>
                        </select>
                        <ChevronDown className="size-3 text-zinc-400 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {canEdit && (
              <div className="flex gap-2 w-full pt-4 border-t border-zinc-100">
                <button onClick={() => addPeriod(false)}
                  className="flex-1 text-zinc-700 h-9 border border-zinc-200 rounded-md text-xs font-medium hover:bg-zinc-50 flex items-center justify-center gap-1.5 transition-colors">
                  <Plus className="size-3.5 shrink-0" /> Add Period
                </button>
                <button onClick={() => addPeriod(true)}
                  className="flex-1 text-amber-700 bg-amber-50 h-9 border border-amber-200 rounded-md text-xs font-medium hover:bg-amber-100 flex items-center justify-center gap-1.5 transition-colors">
                  <Coffee className="size-3.5 shrink-0" /> Add Break
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SINGLE save button for BOTH working days and periods */}
      {canEdit && (
        <div className="flex justify-end">
          <button onClick={saveAll} disabled={saving}
            className="bg-primary text-white h-10 px-8 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 w-full sm:w-auto shadow-sm">
            <Save className="size-4 shrink-0" /> {saving ? 'Saving...' : 'Save Days & Periods'}
          </button>
        </div>
      )}
    </div>
  );
}

// =====================================================================
//  TIMETABLE -> PNG  (board-ready image, drawn on a canvas — no library)
//  The on-screen grid lives in a horizontal-scroll container with sticky
//  columns, which screen-capture libraries handle badly. Instead we draw
//  the whole timetable fresh onto a high-DPI canvas, so the saved image is
//  crisp, complete and sized exactly to the grid — ready to print and
//  stick on a classroom board.
// =====================================================================
function buildTimetableImage({ title, subtitle, days, periods, getCell }) {
  // A4 LANDSCAPE at 300 DPI — the standard printable sheet (297mm x 210mm).
  // The whole grid is laid out to FILL the page, so "Fit to page" prints
  // edge-to-edge with only a small margin: big, sharp and board-ready.
  const PAGE_W = 3508, PAGE_H = 2480;
  const M = 110;                                  // page margin
  const cols = Math.max(periods.length, 1);
  const rows = Math.max(days.length, 1);

  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'middle';

  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  const INK = '#111827', SUB = '#6b7280', FAINT = '#9ca3af';
  const LINE = '#e5e7eb', HEADBG = '#f1f5f9', BRAND = '#3284c7';
  const BREAK_BG = '#fffbeb', BREAK_INK = '#b45309';

  const truncate = (text, maxW, font) => {
    let t = String(text == null ? '' : text);
    ctx.font = font;
    if (!t || ctx.measureText(t).width <= maxW) return t;
    while (t.length > 1 && ctx.measureText(t + '\u2026').width > maxW) t = t.slice(0, -1);
    return t + '\u2026';
  };
  // Wrap to at most maxLines, truncating the last line if it still overflows.
  const wrapLines = (text, maxW, font, maxLines) => {
    let t = String(text == null ? '' : text).trim();
    if (!t) return [];
    ctx.font = font;
    if (maxLines <= 1 || ctx.measureText(t).width <= maxW) return [truncate(t, maxW, font)];
    const words = t.split(/\s+/);
    const lines = [];
    let cur = '';
    for (const word of words) {
      const test = cur ? cur + ' ' + word : word;
      if (!cur || ctx.measureText(test).width <= maxW) { cur = test; }
      else { lines.push(cur); cur = word; if (lines.length === maxLines) break; }
    }
    if (lines.length < maxLines && cur) lines.push(cur);
    return lines.slice(0, maxLines).map(l => truncate(l, maxW, font));
  };

  // white page
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  // --- layout bands ---
  const TITLE_H = subtitle ? 150 : 110;
  const FOOT_H = 70;
  const HEAD_H = 160;
  const tableTop = M + TITLE_H;
  const tableW = PAGE_W - M * 2;
  const tableBottom = PAGE_H - M - FOOT_H;
  const DAY_W = Math.min(430, Math.max(300, Math.round(tableW * 0.12)));
  const COL_W = (tableW - DAY_W) / cols;
  const ROW_H = (tableBottom - tableTop - HEAD_H) / rows;
  const x0 = M;
  const colX = (i) => x0 + DAY_W + i * COL_W;
  const CW = COL_W - 28;                          // usable text width in a cell
  // Font scale: shrink a little when columns are narrow (many periods).
  const k = Math.min(1, Math.max(0.72, COL_W / 300));
  const px = (n) => Math.round(n * k);
  const lh = (fs) => Math.round(fs * 1.26);

  // --- title ---
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = `700 54px ${FONT}`;
  ctx.fillText(truncate(title, tableW, `700 54px ${FONT}`), M, M + 32);
  if (subtitle) {
    ctx.fillStyle = SUB;
    ctx.font = `500 30px ${FONT}`;
    ctx.fillText(subtitle, M, M + 88);
  }
  ctx.fillStyle = BRAND;
  ctx.fillRect(M, tableTop - 28, 120, 7);

  // --- header ---
  ctx.fillStyle = HEADBG;
  ctx.fillRect(x0, tableTop, tableW, HEAD_H);
  ctx.textAlign = 'left';
  ctx.fillStyle = SUB;
  ctx.font = `700 26px ${FONT}`;
  ctx.fillText('DAY / PERIOD', x0 + 28, tableTop + HEAD_H / 2);
  periods.forEach((p, i) => {
    const cx = colX(i) + COL_W / 2;
    const nf = `700 ${px(28)}px ${FONT}`;
    const nameLines = wrapLines((p.name || '').toUpperCase(), CW, nf, 2);
    const timeStr = `${fmtTime(p.start_time)} - ${fmtTime(p.end_time)}`;
    const nlh = lh(px(28));
    const blockH = nameLines.length * nlh + 30;
    let ty = tableTop + HEAD_H / 2 - blockH / 2 + nlh / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = p.is_break ? BREAK_INK : '#334155';
    ctx.font = nf;
    nameLines.forEach(nl => { ctx.fillText(nl, cx, ty); ty += nlh; });
    ctx.fillStyle = FAINT;
    ctx.font = `500 22px ${FONT}`;
    ctx.fillText(timeStr, cx, ty + 2);
  });

  // --- body ---
  const bodyTop = tableTop + HEAD_H;
  days.forEach((d, r) => {
    const ry = bodyTop + r * ROW_H;
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    ctx.font = `600 34px ${FONT}`;
    ctx.fillText(truncate(d.day_name, DAY_W - 44, `600 34px ${FONT}`), x0 + 28, ry + ROW_H / 2);

    periods.forEach((p, i) => {
      const cx = colX(i);
      const info = getCell(d, p) || {};
      if (info.isBreak) {
        ctx.fillStyle = BREAK_BG;
        ctx.fillRect(cx, ry, COL_W, ROW_H);
        ctx.fillStyle = BREAK_INK;
        ctx.textAlign = 'center';
        ctx.font = `600 ${px(30)}px ${FONT}`;
        ctx.fillText('Break', cx + COL_W / 2, ry + ROW_H / 2);
      } else if (info.line1 || info.line2 || info.room) {
        const midX = cx + COL_W / 2;
        const f1 = `700 ${px(32)}px ${FONT}`;
        const f2 = `500 ${px(29)}px ${FONT}`;
        const fr = `500 ${px(25)}px ${FONT}`;
        const segs = [];
        wrapLines(info.line1, CW, f1, 2).forEach(t => segs.push([f1, INK, t, lh(px(32))]));
        wrapLines(info.line2, CW, f2, 1).forEach(t => segs.push([f2, SUB, t, lh(px(29))]));
        if (info.room) wrapLines('Room ' + info.room, CW, fr, 1).forEach(t => segs.push([fr, FAINT, t, lh(px(25))]));
        const totalH = segs.reduce((a, sg) => a + sg[3], 0);
        let ty = ry + ROW_H / 2 - totalH / 2;
        ctx.textAlign = 'center';
        segs.forEach(([f, color, txt, h]) => {
          ctx.font = f; ctx.fillStyle = color;
          ctx.fillText(txt, midX, ty + h / 2);
          ty += h;
        });
      } else {
        ctx.fillStyle = '#d1d5db';
        ctx.textAlign = 'center';
        ctx.font = `500 34px ${FONT}`;
        ctx.fillText('\u2014', cx + COL_W / 2, ry + ROW_H / 2);
      }
    });
  });

  // --- grid lines ---
  const tableH = HEAD_H + rows * ROW_H;
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= cols; i++) { const vx = x0 + DAY_W + i * COL_W; ctx.moveTo(vx, tableTop); ctx.lineTo(vx, tableTop + tableH); }
  ctx.moveTo(x0, tableTop); ctx.lineTo(x0, tableTop + tableH);
  for (let r = 0; r <= rows; r++) { const hy = bodyTop + r * ROW_H; ctx.moveTo(x0, hy); ctx.lineTo(x0 + tableW, hy); }
  ctx.moveTo(x0, tableTop); ctx.lineTo(x0 + tableW, tableTop);
  ctx.stroke();

  // --- footer ---
  ctx.fillStyle = FAINT;
  ctx.textAlign = 'left';
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText('Generated ' + fmtIST(new Date().toISOString()), M, tableBottom + 40);

  return canvas;
}

function downloadTimetablePNG(opts, filename) {
  try {
    const canvas = buildTimetableImage(opts);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
  } catch (e) {
    console.error('[timetable image]', e);
    alert('Could not generate the image. Please try again.');
  }
}

// =====================================================================
//  SUB-COMPONENT 2: GridTab — Class Timetable
// =====================================================================
function GridTab({ data, fetchData, user, canEdit, ttAllowed, yearName }) {
  const workingDays = useMemo(
    () => data.days.filter(d => d.is_working).sort((a, b) => a.day_index - b.day_index),
    [data.days]
  );
  const sortedPeriods = useMemo(
    () => [...data.periods].sort((a, b) => a.period_index - b.period_index),
    [data.periods]
  );

  const [selectedClassId, setSelectedClassId] = useState(data.classes[0]?.id || '');

  // ---- Pattern B (class, then section) for the Target Class picker ----
  // selectedClassId still holds a single class_id, so the grid, save and
  // download are unchanged.
  const classGroups = useMemo(() => groupClassRows(data.classes), [data.classes]);
  const selectedRow = useMemo(
    () => (data.classes || []).find(c => String(c.id) === String(selectedClassId)) || null,
    [data.classes, selectedClassId]
  );
  const selectedGroup = useMemo(
    () => (selectedRow ? classGroups.find(g => g.className === selectedRow.className) || null : null),
    [classGroups, selectedRow]
  );
  const pickClassName = (name) => {
    const g = classGroups.find(x => x.className === name);
    if (g) setSelectedClassId(g.rows[0].id);
  };

  const initialMap = useMemo(() => {
    const map = {};
    data.entries
      .filter(e => String(e.class_id) === String(selectedClassId))
      .forEach(e => {
        map[`${e.day_id}-${e.period_id}`] = {
          subject_id: e.subject_id || '',
          teacher_id: e.teacher_id || '',
          room_no: e.room_no || ''
        };
      });
    return map;
  }, [data.entries, selectedClassId]);

   const [cells, setCells] = useState(initialMap);
  const [syncedMap, setSyncedMap] = useState(initialMap);
  // Swap to the new class's cells in the SAME render that selectedClassId
  // changes, so the grid is never evaluated with the previous class's
  // values. That one-frame mismatch is what flashed the red
  // "teacher already assigned" note. Replaces the post-render effect sync.
  if (syncedMap !== initialMap) {
    setSyncedMap(initialMap);
    setCells(initialMap);
  }

  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Created/updated audit for the currently-selected class. "Updated by" is
  // shown only once a later save has moved updated_at past created_at.
  const classMeta = data.metaByClass?.[selectedClassId] || null;
  const metaWasUpdated = classMeta && classMeta.updated_at && classMeta.updated_by_name &&
    (!classMeta.created_at || new Date(classMeta.updated_at) - new Date(classMeta.created_at) > 1000);

  const teachersForSubject = useCallback((subjectId) => {
    if (!subjectId) return data.teachers;
    const sid = parseInt(subjectId, 10);
    return data.teachers.filter(t => {
      const subs = data.teacherSubjects?.[t.id] || [];
      return subs.includes(sid);
    });
  }, [data.teachers, data.teacherSubjects]);

  // Does this teacher already teach a DIFFERENT class at this day/period?
  const teacherClash = useCallback((dayId, periodId, teacherId) => {
    if (!teacherId) return null;
    const hit = data.entries.find(e =>
      String(e.day_id) === String(dayId) &&
      String(e.period_id) === String(periodId) &&
      String(e.teacher_id) === String(teacherId) &&
      String(e.class_id) !== String(selectedClassId)
    );
    if (!hit) return null;
    const cls = data.classes.find(c => String(c.id) === String(hit.class_id));
    return cls ? `${cls.className}${cls.section ? ' - ' + cls.section : ''}` : 'another class';
  }, [data.entries, data.classes, selectedClassId]);

  const updateCell = (dayId, periodId, key, val) => {
    if (!canEdit) return;
    const k = `${dayId}-${periodId}`;
    setCells(prev => {
      const current = prev[k] || { subject_id: '', teacher_id: '', room_no: '' };
      const next = { ...current, [key]: val };

      if (key === 'subject_id' && next.teacher_id) {
        const sid = parseInt(val, 10);
        const subs = data.teacherSubjects?.[parseInt(next.teacher_id, 10)] || [];
        if (sid && !subs.includes(sid)) next.teacher_id = '';
      }
      return { ...prev, [k]: next };
    });
  };

  const handleSave = async () => {
    if (!selectedClassId) return;
    const entries = Object.entries(cells).map(([k, v]) => {
      const [day_id, period_id] = k.split('-').map(Number);
      return {
        day_id, period_id,
        subject_id: v.subject_id || null,
        teacher_id: v.teacher_id || null,
        room_no: v.room_no || null
      };
    });

    setSaving(true);
    const res = await fetch(`${API_BASE_URL}/admin/timetable/entries/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ institutionId: user.institutionId, academic_year_id: data.academic_year_id, class_id: selectedClassId, entries })
    });
    if (res.ok) { alert('Timetable saved.'); fetchData(); }
    else alert('Failed to save.');
    setSaving(false);
  };

  const classLabel = (c) => `${c.className}${c.section ? ' - ' + c.section : ''}`;

  const handleDownload = () => {
    if (!selectedClassId) return;
    const cls = data.classes.find(c => String(c.id) === String(selectedClassId));
    const label = cls ? classLabel(cls) : 'Class';
    setDownloading(true);
    try {
      downloadTimetablePNG({
        title: `${label} \u2014 Timetable`,
        subtitle: yearName ? `Academic Year: ${yearName}` : '',
        days: workingDays,
        periods: sortedPeriods,
        getCell: (d, p) => {
          if (p.is_break) return { isBreak: true };
          const c = cells[`${d.id}-${p.id}`] || {};
          const subj = data.subjects.find(s => String(s.id) === String(c.subject_id));
          const tea  = data.teachers.find(t => String(t.id) === String(c.teacher_id));
          return { line1: subj?.name || '', line2: tea?.name || '', room: c.room_no || '' };
        }
      }, `Timetable_${label}_${yearName || ''}.png`.replace(/[^a-z0-9._-]+/gi, '_'));
    } finally { setDownloading(false); }
  };

  if (workingDays.length === 0 || sortedPeriods.length === 0) {
    return (
      <div className="ring-1 ring-black/5 bg-white rounded-lg p-6 sm:p-10 text-center flex flex-col items-center">
        <AlertCircle className="text-accent mb-3 size-10 shrink-0" />
        <h2 className="text-sm font-semibold text-zinc-900">Set Up the Schedule First</h2>
        <p className="text-xs text-zinc-500 mt-1 max-w-[50ch]">
          Go to <strong>Days & Periods</strong> and configure the working days and bell schedule before filling in class timetables.
        </p>
      </div>
    );
  }

  if (data.classes.length === 0) {
    return (
      <div className="ring-1 ring-black/5 bg-white rounded-lg p-6 sm:p-10 text-center flex flex-col items-center">
        <AlertCircle className="text-accent mb-3 size-10 shrink-0" />
        <h2 className="text-sm font-semibold text-zinc-900">No Classes Created</h2>
        <p className="text-xs text-zinc-500 mt-1 max-w-[50ch]">
          Create classes first in <strong>Manage Logins → Classes</strong>, then return here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top action bar */}
      <div className="flex flex-col sm:flex-row gap-4 justify-between sm:items-end">
        <div className="flex flex-col gap-1.5 w-full sm:w-auto">
          <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Target Class</label>
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            {/* Class */}
            <div className="relative w-full sm:w-44">
              <select
                value={selectedRow ? selectedRow.className : ''}
                onChange={e => pickClassName(e.target.value)}
                className="h-9 w-full rounded-md border border-zinc-200 bg-white pl-3 pr-8 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 appearance-none transition-colors">
                {classGroups.map(g => (
                  <option key={g.className} value={g.className}>{g.className}</option>
                ))}
              </select>
              <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            {/* Section - only when the chosen class has sections */}
            {selectedGroup?.hasSections && (
              <div className="relative w-full sm:w-36">
                <select
                  value={String(selectedClassId)}
                  onChange={e => setSelectedClassId(e.target.value)}
                  className="h-9 w-full rounded-md border border-zinc-200 bg-white pl-3 pr-8 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 appearance-none transition-colors">
                  {selectedGroup.rows.map(r => (
                    <option key={r.id} value={r.id}>Section {r.section}</option>
                  ))}
                </select>
                <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            )}
          </div>

          {/* Per-class created / updated audit */}
          {classMeta && (classMeta.created_by_name || metaWasUpdated) ? (
            <div className="mt-1 flex flex-col gap-0.5 text-[11px] text-zinc-500">
              {classMeta.created_by_name && (
                <span>
                  <span className="font-semibold text-zinc-600">Created by</span> {classMeta.created_by_name}
                  {classMeta.created_at && <span className="text-zinc-400"> · {fmtIST(classMeta.created_at)}</span>}
                </span>
              )}
              {metaWasUpdated && (
                <span>
                  <span className="font-semibold text-zinc-600">Updated by</span> {classMeta.updated_by_name}
                  {classMeta.updated_at && <span className="text-zinc-400"> · {fmtIST(classMeta.updated_at)}</span>}
                </span>
              )}
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-zinc-400 italic">Not saved yet for this class.</p>
          )}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {canEdit && (
            <button onClick={handleSave} disabled={saving}
              className="bg-primary text-white h-9 px-6 rounded-md text-xs font-medium hover:bg-primary/90 transition-colors flex items-center justify-center gap-1.5 flex-1 sm:flex-none shadow-sm">
              <Save className="size-3.5 shrink-0" /> {saving ? 'Saving...' : 'Save Timetable'}
            </button>
          )}
          <button onClick={handleDownload} disabled={downloading}
            className="bg-white text-zinc-700 border border-zinc-200 h-9 px-6 rounded-md text-xs font-medium hover:bg-zinc-50 hover:text-primary hover:border-primary/30 transition-colors flex items-center justify-center gap-1.5 flex-1 sm:flex-none shadow-sm">
            <Download className="size-3.5 shrink-0" /> {downloading ? 'Preparing...' : 'Download'}
          </button>
        </div>
      </div>

      <div className="ring-1 ring-black/5 rounded-lg bg-white overflow-x-auto custom-scrollbar flex flex-col">
        <table className="w-full text-left border-collapse min-w-[880px]">
          <thead>
            <tr className="bg-white">
              <th className="px-5 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider border-b border-r border-zinc-100 sticky left-0 bg-white z-20 w-32 shadow-[1px_0_0_0_rgba(0,0,0,0.05)]">
                Day / Period
              </th>
              {sortedPeriods.map(p => (
                <th key={p.id} className="px-3 py-3 border-b border-r border-zinc-100 text-center min-w-[160px] bg-zinc-50/50">
                  <div className={`text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${p.is_break ? 'text-amber-600' : 'text-zinc-700'}`}>
                    {p.name}
                  </div>
                  <div className="text-[9px] font-medium text-zinc-400 mt-0.5 tabular-nums whitespace-nowrap">
                    {fmtTime(p.start_time)} – {fmtTime(p.end_time)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {workingDays.map(d => (
              <tr key={d.id} className="hover:bg-zinc-50/60 transition-colors">
                <td className="px-5 py-4 text-sm font-medium text-zinc-900 sticky left-0 bg-white z-10 border-r border-zinc-100 shadow-[1px_0_0_0_rgba(0,0,0,0.05)]">
                  {d.day_name}
                </td>
                {sortedPeriods.map(p => {
                  const key = `${d.id}-${p.id}`;
                  const cell = cells[key] || { subject_id: '', teacher_id: '', room_no: '' };

                  if (p.is_break) {
                    return (
                      <td key={p.id} className="p-4 bg-amber-50/50 text-center border-r border-zinc-100">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700 ring-1 ring-amber-600/10 whitespace-nowrap">
                          <Coffee className="size-3 shrink-0" /> Break
                        </span>
                      </td>
                    );
                  }

                  // Subjects offered in THIS class's timetable (keep any already-set one).
                  let subjectOptions = data.subjects.filter(s => ttAllowed(s.id, selectedClassId));
                  if (cell.subject_id && !subjectOptions.some(s => String(s.id) === String(cell.subject_id))) {
                    const cur = data.subjects.find(s => String(s.id) === String(cell.subject_id));
                    if (cur) subjectOptions = [cur, ...subjectOptions];
                  }

                  // Teachers eligible for the chosen subject...
                  let teacherOptions = teachersForSubject(cell.subject_id);
                  // ...but ALWAYS keep the already-assigned teacher in the list.
                  if (cell.teacher_id && !teacherOptions.some(t => String(t.id) === String(cell.teacher_id))) {
                    const assigned = data.teachers.find(t => String(t.id) === String(cell.teacher_id));
                    if (assigned) teacherOptions = [assigned, ...teacherOptions];
                  }

                  const clashClass = teacherClash(d.id, p.id, cell.teacher_id);

                  return (
                    <td key={p.id} className="p-2 sm:p-3 border-r border-zinc-100 align-top">
                      <div className="flex flex-col gap-1.5">
                        <div className="relative">
                          <select
                            disabled={!canEdit}
                            value={cell.subject_id}
                            onChange={e => updateCell(d.id, p.id, 'subject_id', e.target.value)}
                            className="h-8 w-full rounded border border-zinc-200 bg-zinc-50 pl-2 pr-6 text-[11px] text-zinc-900 focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 disabled:opacity-60 appearance-none cursor-pointer">
                            <option value="">Select Subject</option>
                            {subjectOptions.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </select>
                          <ChevronDown className="size-3 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>

                        <div className="relative">
                          <select
                            disabled={!canEdit}
                            value={cell.teacher_id}
                            onChange={e => updateCell(d.id, p.id, 'teacher_id', e.target.value)}
                            className={`h-8 w-full rounded border bg-zinc-50 pl-2 pr-6 text-[11px] text-zinc-900 focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 disabled:opacity-60 appearance-none cursor-pointer ${
                              clashClass ? 'border-red-300 bg-red-50/40' : 'border-zinc-200'
                            }`}>
                            <option value="">
                              {cell.subject_id ? (teacherOptions.length ? 'Select Teacher' : 'No teacher') : 'Select Teacher'}
                            </option>
                            {teacherOptions.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                          </select>
                          <ChevronDown className="size-3 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>

                        {clashClass && (
                          <p className="text-[10px] font-medium text-red-600 leading-snug flex items-start gap-1">
                            <AlertCircle className="size-3 shrink-0 mt-0.5" />
                            <span>This teacher is already assigned to <strong className="font-semibold">{clashClass}</strong> during this period. Pick a different teacher, or move that class to another slot.</span>
                          </p>
                        )}

                        <input
                          disabled={!canEdit}
                          placeholder="Room (e.g. 101)"
                          value={cell.room_no}
                          onChange={e => updateCell(d.id, p.id, 'room_no', e.target.value)}
                          className="h-8 w-full rounded border border-zinc-200 bg-white px-2 text-[11px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 disabled:opacity-60"
                        />
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// =====================================================================
//  SUB-COMPONENT 3: TeachersTimetableTab — managers only
// =====================================================================
function TeachersTimetableTab({ data, fetchData, user, canEdit, ttAllowed, yearName }) {
  const workingDays = useMemo(
    () => data.days.filter(d => d.is_working).sort((a, b) => a.day_index - b.day_index),
    [data.days]
  );
  const sortedPeriods = useMemo(
    () => [...data.periods].sort((a, b) => a.period_index - b.period_index),
    [data.periods]
  );

  const teachers = data.teachers || [];
  const [search, setSearch] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState(teachers[0]?.id || '');
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const visibleTeachers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = !q ? teachers : teachers.filter(t =>
      (t.name || '').toLowerCase().includes(q) || (t.email || '').toLowerCase().includes(q));
    return [...list].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [teachers, search]);

  // Prefill the grid from this teacher's existing entries.
  const initialCells = useMemo(() => {
    const map = {};
    data.entries
      .filter(e => String(e.teacher_id) === String(selectedTeacherId))
      .forEach(e => {
        map[`${e.day_id}-${e.period_id}`] = {
          class_id: e.class_id || '',
          subject_id: e.subject_id || '',
          room_no: e.room_no || ''
        };
      });
    return map;
  }, [data.entries, selectedTeacherId]);

   const [cells, setCells] = useState(initialCells);
  const [syncedCells, setSyncedCells] = useState(initialCells);
  // Same fix as GridTab: swap cells in-render when the selected teacher
  // changes, so the clash note never flashes for one frame on a switch.
  if (syncedCells !== initialCells) {
    setSyncedCells(initialCells);
    setCells(initialCells);
  }

  const classLabel = (c) => `${c.className}${c.section ? ' - ' + c.section : ''}`;

  // Subjects this teacher is qualified for (falls back to all if none set).
  const eligibleSubjects = useMemo(() => {
    const ids = (data.teacherSubjects?.[selectedTeacherId] || []).map(String);
    if (!ids.length) return data.subjects;
    return data.subjects.filter(s => ids.includes(String(s.id)));
  }, [data.subjects, data.teacherSubjects, selectedTeacherId]);

  const updateCell = (dayId, periodId, key, val) => {
    if (!canEdit) return;
    const k = `${dayId}-${periodId}`;
    setCells(prev => {
      const cur = prev[k] || { class_id: '', subject_id: '', room_no: '' };
      const next = { ...cur, [key]: val };

      // Clearing the class empties the whole cell.
      if (key === 'class_id' && !val) { next.subject_id = ''; next.room_no = ''; }
      return { ...prev, [k]: next };
    });
  };

  // Is the chosen class+period already taken by ANOTHER teacher?
  const classSlotClash = useCallback((dayId, periodId, classId) => {
    if (!classId) return null;
    const hit = data.entries.find(e =>
      String(e.day_id) === String(dayId) &&
      String(e.period_id) === String(periodId) &&
      String(e.class_id) === String(classId) &&
      e.teacher_id && String(e.teacher_id) !== String(selectedTeacherId)
    );
    if (!hit) return null;
    const t = data.teachers.find(x => String(x.id) === String(hit.teacher_id));
    const s = data.subjects.find(x => String(x.id) === String(hit.subject_id));
    return { teacher: t?.name || 'another teacher', subject: s?.name || '' };
  }, [data.entries, data.teachers, data.subjects, selectedTeacherId]);

  const handleSave = async () => {
    if (!selectedTeacherId) return;
    const entries = Object.entries(cells)
      .filter(([, v]) => v.class_id)
      .map(([k, v]) => {
        const [day_id, period_id] = k.split('-').map(Number);
        return {
          class_id: Number(v.class_id),
          day_id, period_id,
          subject_id: v.subject_id || null,
          room_no: v.room_no || null
        };
      });

    // Client-side pre-check so the admin sees clashes before the round-trip.
    const clashLines = [];
    for (const e of entries) {
      const c = classSlotClash(e.day_id, e.period_id, e.class_id);
      if (c) clashLines.push(`• ${c.teacher}${c.subject ? ` (teaching ${c.subject})` : ''}`);
    }
    if (clashLines.length) {
      return alert('This timetable cannot be saved yet. The following periods are already taken by another teacher:\n\n' + clashLines.join('\n') + '\n\nPlease choose a different period or class, then save again.');
    }

    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/timetable/teacher-entries/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          institutionId: user.institutionId,
          academic_year_id: data.academic_year_id,
          teacher_id: selectedTeacherId,
          entries
        })
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) { alert('Teacher timetable saved.'); fetchData(); }
      else if (res.status === 409 && Array.isArray(d.conflicts)) {
        const lines = d.conflicts.map(c => `• ${c.teacher_name || 'Another teacher'}${c.subject_name ? ` (teaching ${c.subject_name})` : ''}`);
        alert((d.error || 'Some periods are already taken by another teacher.') + '\n\n' + lines.join('\n') + '\n\nPlease choose a different period or class, then save again.');
      } else alert(d.error || 'Failed to save.');
    } catch (e) { alert('Network error.'); }
    setSaving(false);
  };

  const handleDownload = () => {
    if (!selectedTeacherId) return;
    const tea = teachers.find(t => String(t.id) === String(selectedTeacherId));
    const label = tea?.name || 'Teacher';
    setDownloading(true);
    try {
      downloadTimetablePNG({
        title: `${label} \u2014 Timetable`,
        subtitle: yearName ? `Academic Year: ${yearName}` : '',
        days: workingDays,
        periods: sortedPeriods,
        getCell: (d, p) => {
          if (p.is_break) return { isBreak: true };
          const c = cells[`${d.id}-${p.id}`] || {};
          if (!c.class_id) return {};
          const cls  = data.classes.find(x => String(x.id) === String(c.class_id));
          const subj = data.subjects.find(s => String(s.id) === String(c.subject_id));
          return { line1: cls ? classLabel(cls) : '', line2: subj?.name || '', room: c.room_no || '' };
        }
      }, `Timetable_${label}_${yearName || ''}.png`.replace(/[^a-z0-9._-]+/gi, '_'));
    } finally { setDownloading(false); }
  };

  if (workingDays.length === 0 || sortedPeriods.length === 0) {
    return (
      <div className="ring-1 ring-black/5 bg-white rounded-lg p-6 sm:p-10 text-center flex flex-col items-center">
        <AlertCircle className="text-accent mb-3 size-10 shrink-0" />
        <h2 className="text-sm font-semibold text-zinc-900">Set Up the Schedule First</h2>
        <p className="text-xs text-zinc-500 mt-1 max-w-[50ch]">
          Configure <strong>Days & Periods</strong> before assigning teacher timetables.
        </p>
      </div>
    );
  }

  if (teachers.length === 0) {
    return (
      <div className="ring-1 ring-black/5 bg-white rounded-lg p-6 sm:p-10 text-center flex flex-col items-center">
        <AlertCircle className="text-accent mb-3 size-10 shrink-0" />
        <h2 className="text-sm font-semibold text-zinc-900">No Teachers Found</h2>
        <p className="text-xs text-zinc-500 mt-1 max-w-[50ch]">
          Add teacher users in <strong>Manage Logins → Users</strong>, then return here.
        </p>
      </div>
    );
  }

  const selectedTeacher = teachers.find(t => String(t.id) === String(selectedTeacherId));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* LEFT — teacher list */}
      <div className="lg:col-span-3 ring-1 ring-black/5 rounded-lg bg-white flex flex-col">
        <div className="px-4 py-4 border-b border-zinc-100 flex items-center gap-2">
          <Users className="size-4 text-primary shrink-0" />
          <h2 className="text-sm font-semibold text-zinc-900">Teachers</h2>
        </div>
        <div className="p-3 border-b border-zinc-100">
          <div className="relative">
            <Search className="size-4 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              placeholder="Search name or email..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="h-9 w-full rounded-md border border-zinc-200 bg-white pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto max-h-[520px] p-2 space-y-1 custom-scrollbar">
          {visibleTeachers.length > 0 ? visibleTeachers.map(t => {
            const isOn = String(t.id) === String(selectedTeacherId);
            return (
              <button
                key={t.id}
                onClick={() => setSelectedTeacherId(t.id)}
                className={`w-full text-left px-3 py-2.5 rounded-md ring-1 transition-colors ${
                  isOn
                    ? 'bg-primary/5 ring-primary/20'
                    : 'bg-white ring-transparent hover:bg-zinc-50 hover:ring-zinc-200'
                }`}>
                <div className={`text-sm font-semibold leading-tight ${isOn ? 'text-primary' : 'text-zinc-900'}`}>
                  {t.name}
                </div>
                <div className="text-[9px] text-zinc-400 mt-0.5 truncate">{t.email || '—'}</div>
              </button>
            );
          }) : (
            <p className="text-zinc-400 italic text-center py-10 text-xs">No teachers match this search.</p>
          )}
        </div>
      </div>

      {/* RIGHT — selected teacher's grid */}
      <div className="lg:col-span-9 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between sm:items-center">
          <div>
            <p className="text-[10px] font-semibold uppercase text-zinc-500 tracking-wider">Assigning Timetable For</p>
            <p className="text-sm font-semibold text-zinc-900 mt-0.5">
              {selectedTeacher?.name || '—'}
              {selectedTeacher?.email && <span className="ml-2 text-[10px] font-normal text-zinc-400">{selectedTeacher.email}</span>}
            </p>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
            {canEdit && (
              <button onClick={handleSave} disabled={saving}
                className="bg-primary text-white h-9 px-6 rounded-md text-xs font-medium hover:bg-primary/90 transition-colors flex items-center justify-center gap-1.5 flex-1 sm:flex-none shadow-sm">
                <Save className="size-3.5 shrink-0" /> {saving ? 'Saving...' : 'Save Teacher Timetable'}
              </button>
            )}
            <button onClick={handleDownload} disabled={downloading}
              className="bg-white text-zinc-700 border border-zinc-200 h-9 px-6 rounded-md text-xs font-medium hover:bg-zinc-50 hover:text-primary hover:border-primary/30 transition-colors flex items-center justify-center gap-1.5 flex-1 sm:flex-none shadow-sm">
              <Download className="size-3.5 shrink-0" /> {downloading ? 'Preparing...' : 'Download'}
            </button>
          </div>
        </div>

        <div className="ring-1 ring-black/5 rounded-lg bg-white overflow-x-auto custom-scrollbar flex flex-col">
          <table className="w-full text-left border-collapse min-w-[880px]">
            <thead>
              <tr className="bg-white">
                <th className="px-5 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider border-b border-r border-zinc-100 sticky left-0 bg-white z-20 w-32 shadow-[1px_0_0_0_rgba(0,0,0,0.05)]">
                  Day / Period
                </th>
                {sortedPeriods.map(p => (
                  <th key={p.id} className="px-3 py-3 border-b border-r border-zinc-100 text-center min-w-[170px] bg-zinc-50/50">
                    <div className={`text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${p.is_break ? 'text-amber-600' : 'text-zinc-700'}`}>
                      {p.name}
                    </div>
                    <div className="text-[9px] font-medium text-zinc-400 mt-0.5 tabular-nums whitespace-nowrap">
                      {fmtTime(p.start_time)} – {fmtTime(p.end_time)}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {workingDays.map(d => (
                <tr key={d.id} className="hover:bg-zinc-50/60 transition-colors">
                  <td className="px-5 py-4 text-sm font-medium text-zinc-900 sticky left-0 bg-white z-10 border-r border-zinc-100 shadow-[1px_0_0_0_rgba(0,0,0,0.05)]">
                    {d.day_name}
                  </td>
                  {sortedPeriods.map(p => {
                    const key = `${d.id}-${p.id}`;
                    const cell = cells[key] || { class_id: '', subject_id: '', room_no: '' };

                    if (p.is_break) {
                      return (
                        <td key={p.id} className="p-4 bg-amber-50/50 text-center border-r border-zinc-100">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700 ring-1 ring-amber-600/10 whitespace-nowrap">
                            <Coffee className="size-3 shrink-0" /> Break
                          </span>
                        </td>
                      );
                    }

                    const clash = classSlotClash(d.id, p.id, cell.class_id);

                    // Subjects offered in the CHOSEN class's timetable (keep any already-set one).
                    let subjOpts = eligibleSubjects.filter(s => ttAllowed(s.id, cell.class_id));
                    if (cell.subject_id && !subjOpts.some(s => String(s.id) === String(cell.subject_id))) {
                      const cur = eligibleSubjects.find(s => String(s.id) === String(cell.subject_id))
                        || data.subjects.find(s => String(s.id) === String(cell.subject_id));
                      if (cur) subjOpts = [cur, ...subjOpts];
                    }

                    return (
                      <td key={p.id} className="p-2 sm:p-3 border-r border-zinc-100 align-top">
                        <div className="flex flex-col gap-1.5">
                          <div className="relative">
                            <select
                              disabled={!canEdit}
                              value={cell.class_id}
                              onChange={e => updateCell(d.id, p.id, 'class_id', e.target.value)}
                              className={`h-8 w-full rounded border bg-zinc-50 pl-2 pr-6 text-[11px] text-zinc-900 focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 disabled:opacity-60 appearance-none cursor-pointer ${
                                clash ? 'border-red-300 bg-red-50/40' : 'border-zinc-200'
                              }`}>
                              <option value="">Free / No Class</option>
                              {data.classes.map(c => <option key={c.id} value={c.id}>{classLabel(c)}</option>)}
                            </select>
                            <ChevronDown className="size-3 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>

                          {cell.class_id && (
                            <div className="relative">
                              <select
                                disabled={!canEdit}
                                value={cell.subject_id}
                                onChange={e => updateCell(d.id, p.id, 'subject_id', e.target.value)}
                                className="h-8 w-full rounded border border-zinc-200 bg-zinc-50 pl-2 pr-6 text-[11px] text-zinc-900 focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 disabled:opacity-60 appearance-none cursor-pointer">
                                <option value="">Select Subject</option>
                                {subjOpts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                              </select>
                              <ChevronDown className="size-3 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                            </div>
                          )}

                          {clash && (
                            <p className="text-[10px] font-medium text-red-600 leading-snug flex items-start gap-1">
                              <AlertCircle className="size-3 shrink-0 mt-0.5" />
                              <span>This period is already taken by <strong className="font-semibold">{clash.teacher}</strong>{clash.subject ? <> (teaching <strong className="font-semibold">{clash.subject}</strong>)</> : null}. Choose another period or class.</span>
                            </p>
                          )}

                          {cell.class_id && (
                            <input
                              disabled={!canEdit}
                              placeholder="Room (e.g. 101)"
                              value={cell.room_no}
                              onChange={e => updateCell(d.id, p.id, 'room_no', e.target.value)}
                              className="h-8 w-full rounded border border-zinc-200 bg-white px-2 text-[11px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 disabled:opacity-60"
                            />
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-blue-50/50 border border-blue-100 rounded-md p-4 flex gap-3 text-[11px] text-blue-700 leading-relaxed">
          <AlertCircle className="size-4 shrink-0 text-blue-500 mt-0.5" />
          <p>
            <strong className="font-semibold text-blue-900">How this works:</strong> Pick the class (and subject) this teacher takes each period.
            If a class period is already taken by another teacher, a red note appears and the save is blocked until you resolve it.
            Saving here updates the same shared timetable used by the Class Timetable tab.
          </p>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
//  SUB-COMPONENT 4: PersonalTimetable — read-only "My Timetable"
// =====================================================================
function PersonalTimetable({ user, mode }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [help, setHelp] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const { activeYearName, known: yearKnown } = useActiveYearName(user);

  const fetchMine = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/timetable/my/${user.id}`);
      const json = await res.json();
      setData(json);
    } catch (e) { console.error('My timetable fetch error:', e); }
    setLoading(false);
  }, [user]);

  useEffect(() => { fetchMine(); }, [fetchMine]);

  if (loading) {
    return (
      <div className="h-96 flex items-center justify-center">
        <div className="size-8 border-4 border-zinc-200 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  if (!data || !data.academic_year_id) {
    return (
      <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12">
        <div className="ring-1 ring-black/5 bg-white rounded-lg p-6 sm:p-10 text-center max-w-2xl mx-auto flex flex-col items-center">
          <AlertCircle className="text-accent mb-3 size-10 shrink-0" />
          <h2 className="text-lg font-semibold text-zinc-900">No Timetable Yet</h2>
          <p className="text-sm text-zinc-500 mt-1 max-w-[50ch]">
            Your timetable hasn't been published yet. Please check back once the school sets it up.
          </p>
        </div>
      </div>
    );
  }

  const workingDays = [...(data.days || [])].filter(d => d.is_working).sort((a, b) => a.day_index - b.day_index);
  const sortedPeriods = [...(data.periods || [])].sort((a, b) => a.period_index - b.period_index);

  const cellMap = {};
  (data.entries || []).forEach(e => { cellMap[`${e.day_id}-${e.period_id}`] = e; });

  // Created / updated audit for this timetable (student: their class; teacher:
  // aggregated across their classes). "Updated by" shows only once it's moved
  // meaningfully past creation.
  const ptMeta = data.meta || null;
  const ptMetaWasUpdated = ptMeta && ptMeta.updated_at && ptMeta.updated_by_name &&
    (!ptMeta.created_at || new Date(ptMeta.updated_at) - new Date(ptMeta.created_at) > 1000);

  if (workingDays.length === 0 || sortedPeriods.length === 0) {
    return (
      <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12">
        <div className="ring-1 ring-black/5 bg-white rounded-lg p-6 sm:p-10 text-center max-w-2xl mx-auto flex flex-col items-center">
          <AlertCircle className="text-accent mb-3 size-10 shrink-0" />
          <h2 className="text-lg font-semibold text-zinc-900">No Timetable Yet</h2>
          <p className="text-sm text-zinc-500 mt-1 max-w-[50ch]">
            The weekly schedule hasn't been configured yet. Please check back later.
          </p>
        </div>
      </div>
    );
  }

  // Download the personal timetable as the same board-ready A4 PNG the
  // managers get — students see subject + teacher, teachers see class + subject.
  const handleDownloadMine = () => {
    const label = mode === 'student'
      ? (data.class_label || 'My Class')
      : (user?.name || 'My');
    setDownloading(true);
    try {
      downloadTimetablePNG({
        title: `${label} \u2014 Timetable`,
        subtitle: activeYearName ? `Academic Year: ${activeYearName}` : '',
        days: workingDays,
        periods: sortedPeriods,
        getCell: (d, p) => {
          if (p.is_break) return { isBreak: true };
          const c = cellMap[`${d.id}-${p.id}`];
          if (!c) return {};
          if (mode === 'student') {
            return { line1: c.subject_name || '', line2: c.teacher_name || '', room: c.room_no || '' };
          }
          return {
            line1: c.className ? `${c.className}${c.section ? ' - ' + c.section : ''}` : '',
            line2: c.subject_name || '',
            room: c.room_no || ''
          };
        }
      }, `Timetable_${label}_${activeYearName || ''}.png`.replace(/[^a-z0-9._-]+/gi, '_'));
    } finally { setDownloading(false); }
  };

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12">
      <header className="mb-6 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight flex items-center gap-2">
            <GraduationCap className="size-5 text-primary" /> My Timetable
          </h1>
          <p className="text-sm text-zinc-500">
            {mode === 'student'
              ? <>Your class schedule{data.class_label ? <> for <strong className="text-zinc-700">{data.class_label}</strong></> : ''}.</>
              : <>Your weekly teaching schedule across all your classes.</>}
          </p>
          {ptMeta && (ptMeta.created_by_name || ptMetaWasUpdated) && (
            <div className="flex flex-col gap-0.5 text-[11px] text-zinc-500">
              {ptMeta.created_by_name && (
                <span>
                  <span className="font-semibold text-zinc-600">Created by</span> {ptMeta.created_by_name}
                  {ptMeta.created_at && <span className="text-zinc-400"> · {fmtIST(ptMeta.created_at)}</span>}
                </span>
              )}
              {ptMetaWasUpdated && (
                <span>
                  <span className="font-semibold text-zinc-600">Updated by</span> {ptMeta.updated_by_name}
                  {ptMeta.updated_at && <span className="text-zinc-400"> · {fmtIST(ptMeta.updated_at)}</span>}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <button onClick={handleDownloadMine} disabled={downloading}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-700 bg-white hover:text-primary hover:border-primary/30 ring-1 ring-zinc-200 px-2.5 py-1.5 rounded-md hover:bg-zinc-50 transition-colors disabled:opacity-60 shadow-sm">
            <Download className="size-3.5" /> {downloading ? 'Preparing...' : 'Download'}
          </button>
          <button onClick={() => setHelp(true)}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 hover:text-primary ring-1 ring-zinc-200 px-2.5 py-1.5 rounded-md hover:bg-zinc-50 transition-colors">
            <HelpCircle className="size-3.5" /> User Guide
          </button>
          <YearBadge name={activeYearName} known={yearKnown} />
        </div>
      </header>

      <div className="ring-1 ring-black/5 rounded-lg bg-white overflow-x-auto custom-scrollbar flex flex-col">
        <table className="w-full text-left border-collapse min-w-[880px]">
          <thead>
            <tr className="bg-white">
              <th className="px-5 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider border-b border-r border-zinc-100 sticky left-0 bg-white z-20 w-32 shadow-[1px_0_0_0_rgba(0,0,0,0.05)]">
                Day / Period
              </th>
              {sortedPeriods.map(p => (
                <th key={p.id} className="px-3 py-3 border-b border-r border-zinc-100 text-center min-w-[150px] bg-zinc-50/50">
                  <div className={`text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${p.is_break ? 'text-amber-600' : 'text-zinc-700'}`}>
                    {p.name}
                  </div>
                  <div className="text-[9px] font-medium text-zinc-400 mt-0.5 tabular-nums whitespace-nowrap">
                    {fmtTime(p.start_time)} – {fmtTime(p.end_time)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {workingDays.map(d => (
              <tr key={d.id} className="hover:bg-zinc-50/60 transition-colors">
                <td className="px-5 py-4 text-sm font-medium text-zinc-900 sticky left-0 bg-white z-10 border-r border-zinc-100 shadow-[1px_0_0_0_rgba(0,0,0,0.05)]">
                  {d.day_name}
                </td>
                {sortedPeriods.map(p => {
                  if (p.is_break) {
                    return (
                      <td key={p.id} className="p-4 bg-amber-50/50 text-center border-r border-zinc-100">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-700 ring-1 ring-amber-600/10 whitespace-nowrap">
                          <Coffee className="size-3 shrink-0" /> Break
                        </span>
                      </td>
                    );
                  }
                  const cell = cellMap[`${d.id}-${p.id}`];
                  if (!cell) {
                    return (
                      <td key={p.id} className="p-3 border-r border-zinc-100 text-center text-[11px] text-zinc-300">—</td>
                    );
                  }
                  return (
                    <td key={p.id} className="p-3 border-r border-zinc-100 align-top">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-semibold text-zinc-900 leading-tight">
                          {mode === 'student'
                            ? (cell.subject_name || '—')
                            : (cell.className ? `${cell.className}${cell.section ? ' - ' + cell.section : ''}` : '—')}
                        </span>
                        <span className="text-[10px] text-zinc-500 leading-tight">
                          {mode === 'student'
                            ? (cell.teacher_name || '')
                            : (cell.subject_name || '')}
                        </span>
                        {cell.room_no && (
                          <span className="text-[9px] font-medium text-zinc-400 mt-0.5">Room {cell.room_no}</span>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {help && <HelpModal tab={mode === 'student' ? 'my-student' : 'my-teacher'} onClose={() => setHelp(false)} />}
    </div>
  );
}

// =====================================================================
//  How-to-use notes — the guide follows the tab you're standing on, so
//  it always answers "what do I do on THIS screen?". Same shell as the
//  Transport module guide.
// =====================================================================
const GUIDES = {
  setup: {
    title: 'Days & periods',
    steps: [
      ['1 \u00b7 Do this first', 'Nothing else works until the bell schedule exists — the Class and Teachers grids stay locked until there is at least one working day and one period.'],
      ['2 \u00b7 Working days', 'Tick the days your school runs. Only ticked days become rows on every grid, so a school that runs Monday to Saturday just ticks Saturday too.'],
      ['3 \u00b7 Periods & breaks', 'Add Period for a teaching slot, Add Break for lunch or interval. Breaks show as an amber "Break" cell on every grid and can never be filled with a subject.'],
      ['4 \u00b7 Typing the times', 'Type the time as HH:MM (e.g. 09:00) and pick AM or PM — there is no clock picker, so it is quick on a keyboard. End must be after start, or the save stops and tells you which period is wrong.'],
      ['5 \u00b7 One Save for both', 'Save Days & Periods writes the working days AND the bell schedule together, then reads them back from the server, so a refresh keeps them.'],
      ['6 \u00b7 The warning is real', 'Changing the period list clears any timetable entry that no longer matches it. Set the schedule before you fill the grids, and change it as rarely as you can mid-year.'],
    ],
    note: 'This schedule is global: every class in the school shares the same bell times. It belongs to the ACTIVE academic year — switching the active year under Manage Logins \u2192 Academics Year switches the whole timetable everyone sees.'
  },
  grid: {
    title: 'Class timetable',
    steps: [
      ['1 \u00b7 Pick the class', 'Target Class chooses whose grid you are filling. Days come from your working days, columns from the bell schedule.'],
      ['2 \u00b7 Subject first, then teacher', 'Choose the subject and the teacher list narrows to teachers actually assigned to it in Manage Logins \u2192 Subjects. If a teacher shows "No teacher", nobody is mapped to that subject yet.'],
      ['3 \u00b7 Watch for the red note', 'If the teacher already has another class in that period, a red warning names the clashing class. Change teacher, or move the other class.'],
      ['4 \u00b7 Room is optional', 'Fill it when your school rotates rooms; students and teachers see it on their own timetable.'],
      ['5 \u00b7 Save', 'Save Timetable writes the whole grid for that class at once. The line under Target Class records who created it and who last edited it, in IST.'],
    ],
    note: 'The Class and Teachers grids are two views of the SAME timetable — fill it wherever suits you and the other updates. Breaks can\'t be filled in; change them under Days & Periods.'
  },
  teachers: {
    title: 'Teachers timetable',
    steps: [
      ['1 \u00b7 When to use this', 'Same timetable as the Class tab, entered from the other direction. Use it when you think in terms of "what does this teacher do all week?" rather than "what does Class 10 do?".'],
      ['2 \u00b7 Pick the teacher', 'Search by name or email on the left. The grid fills with everything already assigned to them.'],
      ['3 \u00b7 Fill the week', 'Per period, choose the class they take — leave it on "Free / No Class" for a free period. Then the subject, narrowed to what they are qualified for, and a room if needed.'],
      ['4 \u00b7 Clashes block the save', 'If a class period already belongs to another teacher, a red note names them and Save is refused until you resolve it. The server checks again on save, so two admins working at once can\'t double-book a class.'],
      ['5 \u00b7 Save', 'Save Teacher Timetable writes their whole week. The Class Timetable tab shows the same entries immediately.'],
    ],
    note: 'A teacher\'s subjects come from Manage Logins \u2192 Subjects. If the subject list looks wrong or too long, that mapping is where to fix it \u2014 with no mapping at all, every subject is offered.'
  },
  'my-student': {
    title: 'Your timetable',
    steps: [
      ['Your week', 'Every working day down the side, every period across the top, with the times each one starts and ends.'],
      ['Each period', 'The subject in bold with your teacher underneath, and the room number when your school uses one.'],
      ['Breaks', 'Amber "Break" cells are your lunch or interval. A dash means no class is scheduled in that slot.'],
    ],
    note: 'This is set by your school and is read-only. If something looks wrong, tell your class teacher or the office.'
  },
  'my-teacher': {
    title: 'Your teaching schedule',
    steps: [
      ['Your week', 'Every working day down the side, every period across the top, across all the classes you take.'],
      ['Each period', 'The class in bold with the subject underneath, and the room number when your school uses one.'],
      ['Free periods', 'A dash means you have nothing scheduled. Amber "Break" cells are the school\'s lunch or interval.'],
    ],
    note: 'This is set by your school and is read-only. If a period looks wrong, ask the office to check it under Timetable \u2192 Teachers Timetable.'
  }
};

function HelpModal({ tab, onClose }) {
  const content = GUIDES[tab] || GUIDES.grid;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-900/50 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-lg max-h-[85vh] overflow-y-auto shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="bg-primary text-white px-5 py-3 flex items-center justify-between sticky top-0">
          <span className="text-sm font-bold flex items-center gap-2"><HelpCircle className="size-4" /> {content.title}</span>
          <button onClick={onClose} className="text-white/80 hover:text-white"><X className="size-5" /></button>
        </div>
        <div className="p-5 space-y-3">
          {content.steps.map(([t, d], i) => (
            <div key={i} className="rounded-md ring-1 ring-zinc-100 bg-zinc-50/60 p-3">
              <p className="text-xs font-semibold text-zinc-800">{t}</p>
              <p className="text-[11px] text-zinc-600 leading-relaxed mt-1">{d}</p>
            </div>
          ))}
          <div className="rounded-md bg-blue-50/60 ring-1 ring-blue-100 p-3 flex gap-2">
            <ShieldCheck className="size-4 text-blue-500 shrink-0 mt-0.5" />
            <p className="text-[11px] text-blue-800 leading-relaxed">{content.note}</p>
          </div>
        </div>
      </div>
    </div>
  );
}