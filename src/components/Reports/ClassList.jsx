import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE_URL } from '../../apiConfig';
import { Loader2, ChevronRight, ChevronDown, Star, BookOpen, Search, GraduationCap } from 'lucide-react';
import MarksEntry from './MarksEntry';
import ReportCards from './ReportCards';

// =====================================================================
//  ClassList - overview table of classes with performance summaries.
//  Clicking a class drills into MarksEntry or ReportCards depending
//  on `mode`. Summaries exclude alumni students (handled by the backend).
//
//  `academicYearId` (passed only for the Report Cards tab) scopes the
//  class summaries AND the drilled-in report cards to the chosen year, so
//  the whole cards view can show a past year. Marks Entry passes no year,
//  so it stays on the active year (where marks are written).
// =====================================================================

// Format a numeric mark without trailing decimals: 20.00 -> 20, 19.50 -> 19.5
const fmtNum = (v) => {
  if (v === null || v === undefined || v === '') return '0';
  const n = Number(v);
  if (isNaN(n)) return v;
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
};

// Natural, number-aware compare so "Class 2" sorts before "Class 10".
const _natCmp = (a, b) =>
  String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

// Split a "Class 11 - A" label into { className, section } as a fallback when
// the class metadata isn't available (the summary carries only class_group).
const splitGroup = (label) => {
  const str = String(label || '');
  const i = str.lastIndexOf(' - ');
  if (i === -1) return { className: str, section: '' };
  return { className: str.slice(0, i), section: str.slice(i + 3) };
};

export default function ClassList({ mode, canManage, academicYearId = null }) {
  const { user } = useAuth();
  const [summaries, setSummaries] = useState([]);
  const [metaById, setMetaById] = useState({});   // class_id -> { className, section }
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(null);   // {class_id, class_group}

  // Pattern B filter: classFilter holds a class NAME, sectionFilter a class_id.
  const [classFilter, setClassFilter] = useState('');     // class name ('' = all classes)
  const [sectionFilter, setSectionFilter] = useState(''); // class_id   ('' = all sections)

  // Scope the class summaries to the selected year (cards tab). Null → the
  // backend falls back to the active year, so Marks Entry is unchanged.
  const yq = academicYearId ? `?academic_year_id=${academicYearId}` : '';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, dRes] = await Promise.all([
        fetch(`${API_BASE_URL}/admin/reports/class-summaries/${user.institutionId}${yq}`),
        fetch(`${API_BASE_URL}/admin/data/${user.institutionId}`)
      ]);
      const data = await sRes.json();
      setSummaries(Array.isArray(data) ? data : []);
      // Authoritative class name/section per class_id (falls back to parsing).
      try {
        const d = await dRes.json();
        const map = {};
        (d.classes || []).forEach(c => { map[String(c.id)] = { className: c.className, section: c.section || '' }; });
        setMetaById(map);
      } catch (_) { /* keep parse fallback */ }
    } catch (e) { console.error(e); }
    setLoading(false);
  }, [user, yq]);

  useEffect(() => { load(); }, [load]);

  // The class name/section for a summary row (metadata first, else parsed).
  const rowMeta = useCallback((s) => {
    return metaById[String(s.class_id)] || splitGroup(s.class_group);
  }, [metaById]);

  // Pattern B: group the summary rows by class name.
  const classGroups = useMemo(() => {
    const byName = new Map();
    summaries.forEach(s => {
      const { className, section } = rowMeta(s);
      if (!byName.has(className)) byName.set(className, new Map());
      const rows = byName.get(className);
      const key = String(s.class_id);
      if (!rows.has(key)) rows.set(key, { id: key, section: section || '' });
    });
    const groups = [...byName.entries()].map(([className, rows]) => {
      const list = [...rows.values()].sort((a, b) => _natCmp(a.section, b.section));
      return { className, rows: list, hasSections: list.some(r => r.section) };
    });
    groups.sort((a, b) => _natCmp(a.className, b.className));
    return groups;
  }, [summaries, rowMeta]);

  const activeFilterGroup = useMemo(
    () => classGroups.find(g => g.className === classFilter) || null,
    [classGroups, classFilter]
  );
  const pickClassFilter = (name) => { setClassFilter(name); setSectionFilter(''); };

  // Drill-down
  if (picked && mode === 'marks') {
    return <MarksEntry classInfo={picked} canManage={canManage} onBack={() => setPicked(null)} />;
  }
  if (picked && mode === 'cards') {
    return <ReportCards classInfo={picked} academicYearId={academicYearId} onBack={() => setPicked(null)} />;
  }

  const filtered = summaries.filter(s => {
    if (classFilter) {
      const g = classGroups.find(x => x.className === classFilter);
      const ids = g ? g.rows.map(r => String(r.id)) : [];
      if (sectionFilter) { if (String(s.class_id) !== String(sectionFilter)) return false; }
      else if (!ids.includes(String(s.class_id))) return false;
    }
    return s.class_group.toLowerCase().includes(query.toLowerCase());
  });

  return (
    <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-300">

      {/* Control Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <p className="text-sm text-zinc-500 font-medium shrink-0">
            {mode === 'marks'
              ? 'Pick a class to enter or edit marks.'
              : 'Pick a class to view and print report cards.'}
          </p>
          {/* Pattern B filter: Class, then Section */}
          <div className="flex gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-44">
              <select value={classFilter} onChange={e => pickClassFilter(e.target.value)}
                className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
                <option value="">All classes</option>
                {classGroups.map(g => <option key={g.className} value={g.className}>{g.className}</option>)}
              </select>
              <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            {/* Section — only when the chosen class has sections */}
            {activeFilterGroup?.hasSections && (
              <div className="relative flex-1 sm:w-40">
                <select value={sectionFilter} onChange={e => setSectionFilter(e.target.value)}
                  className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
                  <option value="">All sections</option>
                  {activeFilterGroup.rows.map(r => <option key={r.id} value={String(r.id)}>Section {r.section}</option>)}
                </select>
                <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            )}
          </div>
        </div>
        <div className="relative w-full lg:w-72 shrink-0">
          <Search className="size-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search classes..."
            className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors shadow-sm"
          />
        </div>
      </div>

      {loading ? (
        <div className="h-64 flex items-center justify-center">
          <Loader2 className="animate-spin size-8 text-primary" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center">
          <GraduationCap className="size-10 text-zinc-300 mb-3" />
          <p className="text-zinc-500 text-sm font-medium">
            {summaries.length === 0 ? 'No classes found.' : 'No classes match your search.'}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-x-auto custom-scrollbar">
          <table className="w-full text-left border-collapse min-w-[600px]">
            <thead className="bg-zinc-50/80">
              <tr>
                <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 whitespace-nowrap">Class</th>
                <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 whitespace-nowrap">Total Marks</th>
                <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 whitespace-nowrap">Top Student</th>
                <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 whitespace-nowrap">Top Subject</th>
                <th className="px-5 py-3 border-b border-zinc-100 w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filtered.map(s => (
                <tr key={s.class_id}
                  onClick={() => setPicked({ class_id: s.class_id, class_group: s.class_group })}
                  className="hover:bg-zinc-50/60 transition-colors cursor-pointer group">

                  <td className="px-5 py-4 font-semibold text-zinc-900 whitespace-nowrap">
                    {s.class_group}
                  </td>

                  <td className="px-5 py-4 font-semibold text-primary tabular-nums whitespace-nowrap">
                    {fmtNum(s.totalClassMarks)}
                  </td>

                  <td className="px-5 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-2.5">
                      <div className="size-6 rounded-md bg-amber-50 ring-1 ring-amber-500/20 flex items-center justify-center shrink-0">
                        <Star className="size-3.5 text-amber-500" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-sm font-semibold text-zinc-800 leading-tight">{s.topStudent.name}</span>
                        <span className="text-[11px] font-medium text-zinc-500">{fmtNum(s.topStudent.marks)} marks</span>
                      </div>
                    </div>
                  </td>

                  <td className="px-5 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-2.5">
                      <div className="size-6 rounded-md bg-indigo-50 ring-1 ring-indigo-500/20 flex items-center justify-center shrink-0">
                        <BookOpen className="size-3.5 text-indigo-500" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-sm font-semibold text-zinc-800 leading-tight">{s.topSubject.name}</span>
                        <span className="text-[11px] font-medium text-zinc-500">{fmtNum(s.topSubject.marks)} marks</span>
                      </div>
                    </div>
                  </td>

                  <td className="px-5 py-4 text-right">
                    <ChevronRight className="size-4 text-zinc-300 group-hover:text-primary transition-colors ml-auto" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}