import React, { useState, useMemo, useEffect } from 'react';
import { Users, CircleArrowUp, Search, GraduationCap, ChevronDown, CheckCircle2, X } from 'lucide-react';
import { API_BASE_URL } from '../apiConfig';
import { useAuth } from '../context/AuthContext';

// Sentinel value for the special "Alumni (Passout)" destination.
const ALUMNI_TARGET = 'ALUMNI';

// Natural, number-aware compare so "Class 2" sorts before "Class 10".
const _natCmp = (a, b) =>
  String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

// Pattern B helper: group the flat `classes` rows by class name. A no-section
// class is a single row with section null/empty. `hasSections` drives whether
// a section dropdown is shown.
function groupClassRows(classes = []) {
  const map = new Map();
  (classes || []).forEach(c => {
    if (!map.has(c.className)) map.set(c.className, []);
    map.get(c.className).push(c);
  });
  const groups = Array.from(map.entries()).map(([className, rows]) => ({
    className,
    rows: [...rows].sort((x, y) => _natCmp(x.section || '', y.section || '')),
    hasSections: rows.some(r => r.section)
  }));
  groups.sort((a, b) => _natCmp(a.className, b.className));
  return groups;
}

export default function PromotionTab({ data, fetchData }) {
  const { user } = useAuth();
  const [sourceClassId, setSourceClassId]       = useState('');
  const [target, setTarget]                     = useState({ classId: '', section: '' });
  const [selectedStudents, setSelectedStudents] = useState([]);
  const [search, setSearch]                     = useState('');
  const [promoResult, setPromoResult]           = useState(null);   // { moved, renumbered:[{id,name,from,to}] }

  // No more "All Classes" option - each class promotes to a different
  // target, so a single real class must always be the source. We default
  // to the first available class once the class list has loaded, and
  // guard the list until that default lands (prevents a flash of every
  // student before the source class is chosen).
  const classesLoaded = Array.isArray(data.classes) && data.classes.length > 0;
  const awaitingClass = classesLoaded && !sourceClassId;

  useEffect(() => {
    if (classesLoaded && !sourceClassId) {
      setSourceClassId(String(data.classes[0].id));
    }
  }, [classesLoaded, sourceClassId, data.classes]);

  // Show only ACTIVE students - role-student AND not already passed out.
  const allStudents = useMemo(
    () => data.users.filter(u =>
      (u.role || '').toLowerCase().includes('student') &&
      (u.status || '').toLowerCase() !== 'alumni'
    ),
    [data.users]
  );

  const visibleStudents = useMemo(() => {
    // Until the source class is resolved, show nothing rather than every
    // student in the institution.
    if (awaitingClass) return [];

    let list = allStudents;
    if (sourceClassId) list = list.filter(s => String(s.class_id) === String(sourceClassId));
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(s => (s.name || '').toLowerCase().includes(q));
    }

    // Order roll-wise: 1, 2, 3 ...  Students without a numeric roll fall
    // to the end, then sort alphabetically by name.
    const rollVal = (s) => {
      const n = parseInt(s.roll_no, 10);
      return isNaN(n) ? Number.POSITIVE_INFINITY : n;
    };
    return [...list].sort((a, b) => {
      const ra = rollVal(a), rb = rollVal(b);
      if (ra !== rb) return ra - rb;
      return (a.name || '').localeCompare(b.name || '');
    });
  }, [allStudents, sourceClassId, search, awaitingClass]);

  const allVisibleIds = visibleStudents.map(s => s.id);
  const allSelected   = allVisibleIds.length > 0 && allVisibleIds.every(id => selectedStudents.includes(id));

  const isAlumniTarget = target.classId === ALUMNI_TARGET;

  const toggleAll = () => {
    if (allSelected) {
      setSelectedStudents(prev => prev.filter(id => !allVisibleIds.includes(id)));
    } else {
      setSelectedStudents(prev => Array.from(new Set([...prev, ...allVisibleIds])));
    }
  };

  const toggleOne = (id) => {
    setSelectedStudents(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  // Resolve the ACTIVE academic year. The academic_years table uses
  // `isActive` (tinyint) - earlier this looked for `is_active` and so
  // always fell back to the newest year. Check both to be safe.
  const activeYear = useMemo(() => {
    const years = data.academicYears || data.academic_years || [];
    return years.find(y => y.isActive || y.is_active) || years[0] || null;
  }, [data]);

  // Display name for the active year (academic_years.name, e.g. "2026-2027")
  const activeYearName = activeYear ? (activeYear.name || activeYear.year_name || '') : '';

  const classLabel = (c) => `${c.className}${c.section ? ` - ${c.section}` : ''}`;

  // ---- Pattern B (class, then section) --------------------------------
  // Source and destination both still resolve to a single class_id, so the
  // promotion / alumni logic below is untouched. This only changes HOW the
  // class is chosen (class dropdown + a section dropdown that appears only
  // when the chosen class has sections). The destination keeps its special
  // "Alumni (Passout)" option.
  const classGroups = useMemo(() => groupClassRows(data.classes), [data.classes]);

  // Source
  const sourceMeta = useMemo(() => {
    const c = (data.classes || []).find(x => String(x.id) === String(sourceClassId));
    return c ? { className: c.className, section: c.section || '' } : { className: '', section: '' };
  }, [data.classes, sourceClassId]);
  const sourceGroup = useMemo(
    () => classGroups.find(g => g.className === sourceMeta.className) || null,
    [classGroups, sourceMeta]
  );
  const pickSourceClassName = (name) => {
    const g = classGroups.find(x => x.className === name);
    if (g) { setSourceClassId(String(g.rows[0].id)); setSelectedStudents([]); }
  };

  // Destination (may also be the Alumni sentinel)
  const targetMeta = useMemo(() => {
    if (target.classId === ALUMNI_TARGET) return { className: ALUMNI_TARGET, section: '' };
    const c = (data.classes || []).find(x => String(x.id) === String(target.classId));
    return c ? { className: c.className, section: c.section || '' } : { className: '', section: '' };
  }, [data.classes, target.classId]);
  const targetGroup = useMemo(
    () => (target.classId === ALUMNI_TARGET ? null : classGroups.find(g => g.className === targetMeta.className) || null),
    [classGroups, targetMeta, target.classId]
  );
  const pickTargetClassName = (name) => {
    if (name === ALUMNI_TARGET) { setTarget({ classId: ALUMNI_TARGET, section: '' }); return; }
    if (!name) { setTarget({ classId: '', section: '' }); return; }
    const g = classGroups.find(x => x.className === name);
    if (g) setTarget({ classId: String(g.rows[0].id), section: '' });
  };

  // --- Normal class promotion -------------------------------------
  //  The backend keeps roll numbers unique within the destination class:
  //  if a promoted student's roll is already taken there, it assigns the
  //  next free roll and reports it back in `renumbered`, which we surface
  //  so the admin can see exactly what changed.
  const promoteToClass = async () => {
    setPromoResult(null);
    // The destination class already carries its own section (e.g. "Class 11 - B"),
    // so the section comes straight from the class picked - no separate field.
    const tCls = data.classes.find(c => String(c.id) === String(target.classId));
    const res = await fetch(`${API_BASE_URL}/admin/promote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentIds: selectedStudents,
        targetClassId: target.classId,
        targetSection: tCls ? (tCls.section || null) : null
      })
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok && d.success) {
      setPromoResult({
        moved: d.moved ?? selectedStudents.length,
        renumbered: Array.isArray(d.renumbered) ? d.renumbered : []
      });
      setSelectedStudents([]);
      fetchData();
    } else {
      alert(d.error || 'Failed to promote students.');
    }
  };

  // --- Passout -> Alumni -------------------------------------------
  // We still send the active year as a hint, but the BACKEND anchors the
  // passout to the institution's active academic year authoritatively.
  const promoteToAlumni = async () => {
    const srcClass = data.classes.find(c => String(c.id) === String(sourceClassId));
    const finalClass = srcClass ? classLabel(srcClass) : null;

    const institutionId = user?.institutionId ?? data?.institutionId ?? data?.institution?.id ?? data?.users?.[0]?.institutionId ?? null;

    if (!institutionId) {
      return alert('Could not determine the institution. Please reload and try again.');
    }

    const res = await fetch(`${API_BASE_URL}/admin/alumni/promote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        institutionId,
        student_ids: selectedStudents,
        academic_year_id: activeYear?.id ?? null,
        passout_year: activeYearName || null,
        final_class: finalClass ?? null
      })
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      alert(`${d.added ?? selectedStudents.length} student(s) moved to Alumni${d.passout_year ? ` (${d.passout_year})` : ''}.`);
      setSelectedStudents([]);
      fetchData();
    } else {
      alert(d.error || 'Failed to move students to Alumni.');
    }
  };

  const handlePromote = async () => {
    if (selectedStudents.length === 0) return alert('Select at least one student.');
    if (!target.classId) return alert('Select a target class.');

    if (isAlumniTarget) {
      if (!activeYear) {
        return alert('No active academic year is set. Set one active in the Academics tab before moving students to Alumni.');
      }
      if (!window.confirm(`Move ${selectedStudents.length} student(s) to Alumni for ${activeYearName}? They will be marked as passed out.`)) return;
      return promoteToAlumni();
    }

    // Warning for normal class promotion
    const warningMsg =
      `Warning: Once promoted, the student will NOT come back to the same class. ` +
      `This action is final and cannot be undone.\n\n` +
      `If a roll number is already taken in the destination class, that student ` +
      `will automatically get the next free roll.\n\n` +
      `Are you sure you want to promote ${selectedStudents.length} student(s) to the selected class?`;

    if (!window.confirm(warningMsg)) return;
    return promoteToClass();
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-zinc-900 tracking-tight">Student Promotion Engine</h3>
        <p className="text-[11px] text-zinc-500 mt-1 leading-relaxed">
          Filter by source class, tick the students who passed (or use Select All), pick the destination
          class and section, then execute. Students who failed simply stay unchecked - they remain in their current class.
          To graduate a final-year class, pick <strong className="text-zinc-700 font-semibold">Alumni (Passout)</strong> as the destination.
        </p>
        {/* Ordering note: switch/activate the new academic year FIRST, then
            promote - so the promotion lands in the new year and the previous
            year keeps its own classes instead of overlapping. */}
        <div className="mt-3 rounded-md ring-1 ring-inset ring-blue-500/15 bg-blue-50/60 px-3 py-2.5 space-y-1.5">
          <p className="text-[11px] text-blue-800 leading-relaxed">
            <span className="font-semibold">Important:</span> Change and set the next <strong>Academic Year</strong> active <strong>first</strong>, then promote the students - only then does it work correctly. If you promote before switching the year, the previous year and the new year can end up showing the same classes.
          </p>
          <p className="text-[11px] text-blue-800 leading-relaxed">
            <span className="font-semibold">Roll numbers may change:</span> if a promoted student's roll number is already used in the destination class, they are automatically given the next free roll (so no two students in a class ever share a roll). After promoting, review and align the roll numbers in the <strong>Users</strong> tab if you want specific ones.
          </p>
        </div>
      </div>

      {/* Result of the last class promotion: how many moved + any auto-renumbering. */}
      {promoResult && (
        <div className="rounded-lg ring-1 ring-inset ring-emerald-500/20 bg-emerald-50/60 p-4 relative">
          <button onClick={() => setPromoResult(null)} aria-label="Dismiss"
            className="absolute top-3 right-3 text-zinc-400 hover:text-zinc-700 transition-colors">
            <X className="size-4" />
          </button>
          <div className="flex items-start gap-2.5 pr-6">
            <CheckCircle2 className="size-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-emerald-800">
                {promoResult.moved} student{promoResult.moved === 1 ? '' : 's'} promoted successfully.
              </p>
              {promoResult.renumbered.length > 0 ? (
                <div className="mt-2">
                  <p className="text-[11px] font-semibold text-amber-700">
                    {promoResult.renumbered.length} student{promoResult.renumbered.length === 1 ? ' was' : 's were'} given a new roll number to avoid a clash in the destination class:
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {promoResult.renumbered.map(rn => (
                      <li key={rn.id} className="text-[11px] text-zinc-600">
                        <span className="font-semibold text-zinc-800">{rn.name}</span>
                        {' '}— Roll {rn.from} <span className="text-zinc-400">→</span>{' '}
                        <span className="font-semibold text-emerald-700">{rn.to}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[10px] text-zinc-500 italic">
                    Review these in the Users tab and adjust if you want specific roll numbers.
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500 mt-0.5">All roll numbers carried over — no clashes in the destination class.</p>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* LEFT - student list */}
        <div className="ring-1 ring-black/5 rounded-lg bg-white p-6 flex flex-col h-full">
          <h4 className="text-[11px] font-semibold text-zinc-500 uppercase mb-5 tracking-wider flex items-center gap-2">
            <Users className="size-4 text-primary" /> Select Students to Move
          </h4>

          <div className="space-y-3 mb-5 shrink-0">
            <div className="flex flex-col sm:flex-row gap-2">
              {/* Source class */}
              <div className="relative flex-1 min-w-0">
                <select
                  value={sourceMeta.className}
                  onChange={e => pickSourceClassName(e.target.value)}
                  className="h-9 w-full rounded-md border border-zinc-200 bg-white pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none transition-colors">
                  {classGroups.length === 0 && <option value="">No classes available</option>}
                  {classGroups.map(g => (
                    <option key={g.className} value={g.className}>{g.className}</option>
                  ))}
                </select>
                <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
              {/* Source section - only when the class has sections */}
              {sourceGroup?.hasSections && (
                <div className="relative flex-1 min-w-0 sm:max-w-[46%]">
                  <select
                    value={String(sourceClassId)}
                    onChange={e => { setSourceClassId(e.target.value); setSelectedStudents([]); }}
                    className="h-9 w-full rounded-md border border-zinc-200 bg-white pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none transition-colors">
                    {sourceGroup.rows.map(r => (
                      <option key={r.id} value={r.id}>Section {r.section}</option>
                    ))}
                  </select>
                  <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              )}
            </div>

            <div className="relative">
              <Search className="size-4 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                placeholder="Search by name..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="h-9 w-full rounded-md border border-zinc-200 bg-white pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors"
              />
            </div>

            {visibleStudents.length > 0 && (
              <label className="flex items-center gap-2.5 px-3 py-2 bg-zinc-50 rounded-md cursor-pointer ring-1 ring-black/5 hover:bg-zinc-100/50 transition-colors">
                <input
                  type="checkbox"
                  className="size-4 accent-primary cursor-pointer rounded border-zinc-300"
                  checked={allSelected}
                  onChange={toggleAll}
                />
                <span className="text-[10px] font-semibold text-zinc-700 uppercase tracking-wider">
                  {allSelected ? 'Deselect All Visible' : 'Select All Visible'}
                </span>
                <span className="ml-auto text-[10px] font-semibold text-zinc-400">
                  ({visibleStudents.length})
                </span>
              </label>
            )}
          </div>

          <div className="flex-1 overflow-y-auto max-h-[400px] space-y-2 pr-1 custom-scrollbar">
            {awaitingClass ? (
              <div className="flex items-center justify-center py-10">
                <div className="size-6 border-4 border-zinc-200 border-t-primary rounded-full animate-spin" />
              </div>
            ) : visibleStudents.length > 0 ? visibleStudents.map(s => {
              const cls = data.classes.find(c => c.id === s.class_id);
              const isOn = selectedStudents.includes(s.id);
              return (
                <label key={s.id} className={`flex items-center gap-3 p-3 rounded-md transition-colors cursor-pointer ring-1 ${
                  isOn
                    ? 'bg-primary/5 ring-primary/20'
                    : 'bg-zinc-50/50 ring-black/5 hover:bg-zinc-50 hover:ring-zinc-200'
                }`}>
                  <input type="checkbox"
                    className="size-4 accent-primary cursor-pointer rounded border-zinc-300"
                    checked={isOn}
                    onChange={() => toggleOne(s.id)} />
                  <div className="flex flex-col">
                    <span className="font-semibold text-zinc-900 text-sm">{s.name}</span>
                    <span className="text-[10px] font-medium text-zinc-500 mt-0.5 uppercase tracking-wider">
                      {cls ? classLabel(cls) : 'Unassigned'}{s.roll_no ? ` - Roll ${s.roll_no}` : ''}
                    </span>
                  </div>
                </label>
              );
            }) : (
              <p className="text-zinc-400 italic text-center py-10 text-xs">
                No students match this filter.
              </p>
            )}
          </div>
        </div>

        {/* RIGHT - destination */}
        <div className="ring-1 ring-black/5 rounded-lg bg-white p-6 h-fit flex flex-col">
          <h4 className="text-[11px] font-semibold text-zinc-500 uppercase mb-5 tracking-wider flex items-center gap-2">
            <CircleArrowUp className="size-4 text-primary" /> Destination Settings
          </h4>

          <div className="space-y-4 mb-8">
            <div>
              <label className="text-xs font-medium text-zinc-600 mb-1.5 block">
                Target Class <span className="text-accent">*</span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                {/* Destination class (or Alumni) */}
                <div className="relative flex-1 min-w-0">
                  <select
                    className="h-9 w-full rounded-md border border-zinc-200 bg-white pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none transition-colors"
                    value={targetMeta.className}
                    onChange={e => pickTargetClassName(e.target.value)}>
                    <option value="">Select Target Class...</option>
                    {classGroups.map(g => (
                      <option key={g.className} value={g.className}>{g.className}</option>
                    ))}
                    <option value={ALUMNI_TARGET}>Alumni (Passout)</option>
                  </select>
                  <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                {/* Destination section - only when the class has sections */}
                {targetGroup?.hasSections && (
                  <div className="relative flex-1 min-w-0 sm:max-w-[46%]">
                    <select
                      className="h-9 w-full rounded-md border border-zinc-200 bg-white pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none transition-colors"
                      value={String(target.classId)}
                      onChange={e => setTarget({ ...target, classId: e.target.value })}>
                      {targetGroup.rows.map(r => (
                        <option key={r.id} value={r.id}>Section {r.section}</option>
                      ))}
                    </select>
                    <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                )}
              </div>
            </div>

            {/* NOTE :- shown for normal class promotion */}
            {!isAlumniTarget && (
              <p className="text-[11px] font-medium text-red-600 leading-relaxed">
                <span className="font-semibold uppercase tracking-wider">Note:</span>{' '}
               Once promoted, the student will NOT come back to the same class. This action is final and cannot be undone. If their roll is already taken in the destination class, they'll be given the next free roll.
              </p>
            )}

            {isAlumniTarget && (
              <div className="flex items-start gap-3 bg-accent/5 ring-1 ring-accent/20 rounded-md p-4">
                <GraduationCap className="size-5 text-accent shrink-0 mt-0.5" />
                <p className="text-[11px] font-medium text-zinc-700 leading-relaxed">
                  These students will be snapshotted into <strong className="font-semibold text-accent">Alumni</strong> as passed out
                  {activeYearName ? <> for <strong className="font-semibold">{activeYearName}</strong> (the current academic year)</> : <> - <strong className="font-semibold text-red-600">no active academic year is set</strong></>}
                  , and removed from the active student roster. This action cannot be auto-undone.
                </p>
              </div>
            )}
          </div>

          <div className="pt-5 border-t border-zinc-100 mt-auto">
            <div className="flex justify-between items-center mb-5">
              <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Selected Students</span>
              <span className="text-2xl font-semibold text-zinc-900 tabular-nums">{selectedStudents.length}</span>
            </div>

            <button
              onClick={handlePromote}
              disabled={selectedStudents.length === 0 || !target.classId}
              className={`w-full py-2.5 rounded-md text-xs font-medium transition-colors disabled:bg-zinc-200 disabled:text-zinc-400 disabled:cursor-not-allowed ${
                isAlumniTarget
                  ? 'bg-accent text-white hover:bg-accent/90'
                  : 'bg-primary text-white hover:bg-primary/90'
              }`}>
              {isAlumniTarget ? 'Move to Alumni' : 'Execute Batch Promotion'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}