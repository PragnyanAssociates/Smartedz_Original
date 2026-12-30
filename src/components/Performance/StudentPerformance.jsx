import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { usePermissions } from '../../Screens/PermissionsContext';
import { API_BASE_URL } from '../../apiConfig';
import {
  RefreshCw, Loader2, ChevronDown, ChevronUp, BarChart3,
  Trophy, GraduationCap, Search, X, User, Mail, ArrowUpDown, Star, TrendingUp
} from 'lucide-react';
import {
  roundPct, band, buildStudentTotals, studentExamBreakdown, sortRows, subjectClassTotal
} from './PerfUtils';
import { PerfBar, BarRow, ChartModal } from './PerfBar';

// Natural, number-aware compare so "Class 2" sorts before "Class 10".
const natCmp = (a, b) =>
  String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

// Split a "Class 11 - A" label into { className, section }.
const splitGroup = (label) => {
  const str = String(label || '');
  const i = str.lastIndexOf(' - ');
  if (i === -1) return { className: str, section: '' };
  return { className: str.slice(0, i), section: str.slice(i + 3) };
};

// Pattern B: group the class list ([{ id, class_group }]) by class name.
function buildClassGroups(classes = []) {
  const byName = new Map();
  (classes || []).forEach(c => {
    const { className, section } = splitGroup(c.class_group);
    if (!byName.has(className)) byName.set(className, new Map());
    const rows = byName.get(className);
    const key = String(c.id);
    if (!rows.has(key)) rows.set(key, { id: key, section: section || '' });
  });
  const groups = [...byName.entries()].map(([className, rows]) => {
    const list = [...rows.values()].sort((a, b) => natCmp(a.section, b.section));
    return { className, rows: list, hasSections: list.some(r => r.section) };
  });
  groups.sort((a, b) => natCmp(a.className, b.className));
  return groups;
}

// =====================================================================
//  StudentPerformance - ranked class list + graphical Analysis.
//   - Class / Exam / Subject filters + roll/high/low sort./
//   - Selecting a subject shows that subject's teacher (name + email).
//   - Analysis modal: Select Class / Criterion / Subject / Sort Order,
//     with a teacher-details banner when a single subject is chosen.
//  Bands: 100-80 green, 80-50 blue, 50-0 red. Active academic year only.
// =====================================================================

export default function StudentPerformance({ academicYearId = null }) {
  const { user } = useAuth();
  const { isAllAccess } = usePermissions();

  // Appended to the class-performance fetches so the whole view reflects the
  // year chosen in the Performance header. Null → backend uses the active year.
  const yq = academicYearId ? `?academic_year_id=${academicYearId}` : '';

  // A non-admin teacher only sees the classes they're assigned to.
  const restrictToTeacher = !isAllAccess && (user?.role || '').toLowerCase().includes('teacher');

  const [classes, setClasses]       = useState([]);
  const [classId, setClassId]       = useState('');
  const [dataset, setDataset]       = useState(null);
  const [loading, setLoading]       = useState(false);
  const [loadingClasses, setLC]     = useState(true);

  const [examTypeId, setExamTypeId] = useState('overall');
  const [subjectId, setSubjectId]   = useState('all');
  const [tab, setTab]               = useState('all');
  const [query, setQuery]           = useState('');
  const [sortMode, setSortMode]     = useState('roll');   // 'roll' | 'high' | 'low'
  const [expanded, setExpanded]     = useState(null);

  const [showAnalysis, setShowAnalysis] = useState(false);
  const [graphStudent, setGraphStudent] = useState(null);

  // --- Load class list -------------------------------------------
  useEffect(() => {
    if (!user?.institutionId) return;
    (async () => {
      setLC(true);
      try {
        const url = restrictToTeacher
          ? `${API_BASE_URL}/admin/performance/classes/${user.institutionId}?teacher_id=${user.id}`
          : `${API_BASE_URL}/admin/performance/classes/${user.institutionId}`;
        const res = await fetch(url);
        const d = await res.json();
        setClasses(d || []);
        if (d && d.length > 0) setClassId(String(d[0].id));
      } catch (e) { console.error(e); }
      setLC(false);
    })();
  }, [user]);

  // --- Load dataset for chosen class -----------------------------
  const loadClass = useCallback(async () => {
    if (!classId) return;
    setLoading(true);
    setExpanded(null);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/performance/class/${classId}${yq}`);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed to load');
      setDataset(d);
      setExamTypeId('overall');
      setSubjectId('all');
    } catch (e) { alert(e.message); setDataset(null); }
    setLoading(false);
  }, [classId, yq]);

  useEffect(() => { loadClass(); }, [loadClass]);

  // --- Computed ---------------------------------------------------
  const ranked = useMemo(
    () => buildStudentTotals(dataset, { examTypeId, subjectId }),
    [dataset, examTypeId, subjectId]
  );

  const counts = useMemo(() => {
    const c = { all: ranked.length, top: 0, avg: 0, low: 0 };
    ranked.forEach(r => {
      if (r.percentage >= 80) c.top++;
      else if (r.percentage >= 50) c.avg++;
      else c.low++;
    });
    return c;
  }, [ranked]);

  const visible = useMemo(() => {
    let list = ranked;
    if (tab === 'top') list = list.filter(r => r.percentage >= 80);
    else if (tab === 'avg') list = list.filter(r => r.percentage >= 50 && r.percentage < 80);
    else if (tab === 'low') list = list.filter(r => r.percentage < 50);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(r =>
        (r.name || '').toLowerCase().includes(q) ||
        String(r.roll_no || '').toLowerCase().includes(q));
    }
    return sortRows(list, sortMode);
  }, [ranked, tab, query, sortMode]);

  const topper = ranked[0] || null;

  // Teacher for the selected subject (name + email)
  const subjectTeacher = useMemo(() => {
    if (!dataset || subjectId === 'all') return null;
    const a = (dataset.assignments || []).find(x => String(x.subject_id) === String(subjectId));
    return a || null;
  }, [dataset, subjectId]);

  const classLabel = classes.find(c => String(c.id) === String(classId))?.class_group || '';
  const classGroups = useMemo(() => buildClassGroups(classes), [classes]);

  // ---------------------------------------------------------------
  if (loadingClasses) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[400px]">
        <Loader2 className="animate-spin size-8 text-primary" />
      </div>
    );
  }
  if (classes.length === 0) {
    return (
      <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center justify-center flex-1">
        <GraduationCap className="size-10 text-zinc-300 mx-auto mb-3" />
        <p className="text-zinc-500 font-medium text-sm">No classes found.</p>
        <p className="text-zinc-400 text-xs mt-1">Create classes first to view performance data.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 gap-4 sm:gap-6 animate-in fade-in duration-300">

      {/* Filter bar */}
      <div className="flex flex-wrap items-end gap-3 sm:gap-4">
        <ClassSectionSelect groups={classGroups} value={classId} onChange={setClassId} />
        <Selector label="Exam" value={examTypeId} onChange={setExamTypeId}
          options={[
            { value: 'overall', label: 'Overall' },
            ...((dataset?.examTypes || []).map(t => ({ value: String(t.id), label: t.name })))
          ]} />
        <Selector label="Subject" value={subjectId} onChange={setSubjectId}
          options={[
            { value: 'all', label: 'All Subjects' },
            ...((dataset?.subjects || []).map(s => ({ value: String(s.id), label: s.name })))
          ]} />

        <div className="flex-1 min-w-[120px]" />

        <div className="relative w-full sm:w-56 shrink-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 size-4" />
          <input value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search student..."
            className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-9 pr-8 text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors placeholder:text-zinc-400" />
          {query && (
            <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600 transition-colors">
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <button onClick={() => setShowAnalysis(true)} disabled={ranked.length === 0}
          className="h-9 px-4 inline-flex items-center justify-center gap-2 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 border border-emerald-200 disabled:opacity-50 rounded-md text-xs font-semibold shadow-sm transition-colors shrink-0 w-full sm:w-auto">
          <BarChart3 className="size-3.5" /> Analysis
        </button>

        <button onClick={loadClass} title="Refresh Data"
          className="h-9 px-3 bg-white border border-zinc-200 text-zinc-600 hover:text-primary hover:bg-zinc-50 rounded-md flex items-center justify-center transition-colors shadow-sm shrink-0 w-full sm:w-auto">
          <RefreshCw className="size-4" />
        </button>
      </div>

      {/* Legend */}
      <div className="bg-amber-50/50 border border-amber-200/60 rounded-md px-4 py-3 flex flex-wrap gap-4 sm:gap-6 items-center shrink-0">
        <span className="text-[10px] font-semibold text-amber-700 uppercase tracking-wider">Performance Index</span>
        <div className="flex flex-wrap gap-4">
          <Legend color="bg-emerald-500" text="80%+ Excellent" />
          <Legend color="bg-blue-500" text="50-80% Average" />
          <Legend color="bg-red-500" text="Below 50% Needs Work" />
        </div>
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center min-h-[300px]">
          <Loader2 className="animate-spin size-8 text-primary" />
        </div>
      ) : !dataset || (dataset.examTypes || []).length === 0 ? (
        <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center justify-center flex-1 min-h-[300px]">
          <BarChart3 className="size-10 text-zinc-300 mb-3" />
          <p className="text-zinc-500 font-medium text-sm">No exam marks for this class yet.</p>
          <p className="text-zinc-400 text-xs mt-1">
            Configure exam types and enter marks in <strong>Reports</strong> first.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4 sm:gap-6 flex-1">
          {/* Topper highlight */}
          {topper && (
            <div className="bg-gradient-to-r from-amber-50/80 to-white border border-amber-200/60 rounded-lg p-4 sm:p-5 flex items-center gap-4 shadow-sm shrink-0">
              <div className="size-10 sm:size-12 bg-amber-100 rounded-md flex items-center justify-center text-amber-600 shrink-0 ring-1 ring-amber-200/50">
                <Trophy className="size-5 sm:size-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-semibold text-amber-600 uppercase tracking-wider mb-0.5">Class Topper</div>
                <div className="font-semibold text-zinc-900 truncate text-sm sm:text-base">{topper.name}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg sm:text-2xl font-bold text-zinc-900 tabular-nums leading-none">{topper.percentage}%</div>
                <div className="text-[11px] font-medium text-zinc-500 mt-1 uppercase tracking-wider">
                  {Math.round(topper.obtained)} / {Math.round(topper.possible)}
                </div>
              </div>
            </div>
          )}

          {/* Subject-teacher banner (shows when a single subject is picked) */}
          {subjectTeacher && (
            <TeacherInfoBanner
              name={subjectTeacher.teacher_name}
              email={subjectTeacher.teacher_email}
              subjectLabel={(dataset.subjects || []).find(s => String(s.id) === String(subjectId))?.name} />
          )}

          {/* Category tabs + sort */}
          <div className="flex flex-col lg:flex-row lg:items-center gap-3 shrink-0">
            <div className="flex bg-zinc-100/80 p-1 rounded-md overflow-x-auto custom-scrollbar flex-1">
              {[
                { id: 'all', label: 'All' },
                { id: 'top', label: 'Above Average' },
                { id: 'avg', label: 'Average' },
                { id: 'low', label: 'Below Average' }
              ].map(t => (
                <button key={t.id} onClick={() => setTab(t.id)}
                  className={`flex-1 sm:flex-none px-4 py-1.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    tab === t.id ? 'bg-white text-zinc-900 shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700 hover:bg-zinc-50/50'
                  }`}>
                  {t.label} ({counts[t.id]})
                </button>
              ))}
            </div>
            <SortControl mode={sortMode} onChange={setSortMode} />
          </div>

          {/* Ranked list */}
          <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-x-auto custom-scrollbar flex-1">
            <table className="w-full text-left border-collapse min-w-[800px]">
              <thead className="bg-zinc-50/80 sticky top-0 z-10">
                <tr>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 w-16 text-center">Rank</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Student</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 w-24">Roll</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 w-1/3">Performance</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 text-right w-32">Marks</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {visible.length === 0 ? (
                  <tr><td colSpan={6} className="p-8 text-center text-zinc-400 text-sm font-medium">No students in this view.</td></tr>
                ) : visible.map(r => {
                  const b = band(r.percentage);
                  const isOpen = expanded === r.id;
                  return (
                    <React.Fragment key={r.id}>
                      <tr className="hover:bg-zinc-50/60 transition-colors cursor-pointer group"
                        onClick={() => setExpanded(isOpen ? null : r.id)}>
                        <td className="px-5 py-3 text-center">
                          <span className="inline-flex items-center justify-center size-7 rounded-full bg-zinc-100 text-[11px] font-semibold text-zinc-700 ring-1 ring-inset ring-black/5">
                            {r.rank}
                          </span>
                        </td>
                        <td className="px-5 py-3 font-semibold text-sm text-zinc-900">{r.name}</td>
                        <td className="px-5 py-3 text-sm font-medium text-zinc-500">{r.roll_no || '-'}</td>
                        <td className="px-5 py-3">
                          <div className="flex flex-col gap-1.5 justify-center w-full pr-4">
                            <span className={`text-[11px] font-semibold ${b.text}`}>{r.percentage}%</span>
                            <div className="w-full bg-zinc-100 rounded-full h-1.5 overflow-hidden">
                              <div className={`h-1.5 rounded-full ${b.bar}`} style={{ width: `${Math.min(r.percentage, 100)}%` }} />
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="text-sm font-bold text-zinc-900 tabular-nums">{Math.round(r.obtained)}</div>
                          <div className="text-[10px] text-zinc-400 font-medium uppercase tracking-wider mt-0.5">of {Math.round(r.possible)}</div>
                        </td>
                        <td className="px-5 py-3 text-zinc-300 group-hover:text-primary transition-colors text-center">
                          {isOpen ? <ChevronUp className="size-4 mx-auto" /> : <ChevronDown className="size-4 mx-auto" />}
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-zinc-50/50 border-t-0">
                          <td colSpan={6} className="p-4 sm:p-5">
                            <div className="flex items-center justify-between mb-4 bg-white p-3 rounded-md ring-1 ring-black/5 shadow-sm">
                              <h4 className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1.5">
                                <GraduationCap className="size-3.5" /> Exam Breakdown
                              </h4>
                              <button onClick={(e) => { e.stopPropagation(); setGraphStudent(r); }}
                                className="h-8 px-3 inline-flex items-center justify-center gap-1.5 rounded-md bg-orange-50 border border-orange-200 text-orange-600 hover:bg-orange-100 hover:text-orange-700 text-xs font-semibold transition-colors shadow-sm">
                                <BarChart3 className="size-3.5" /> Graph
                              </button>
                            </div>
                            <ExamBreakdown dataset={dataset} studentId={r.id} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ---- ANALYSIS MODAL: class comparison with full filters ---- */}
      {showAnalysis && (
        <StudentAnalysisModal
          classes={classes}
          initialClassId={classId}
          initialExam={examTypeId}
          initialSubject={subjectId}
          academicYearId={academicYearId}
          onClose={() => setShowAnalysis(false)} />
      )}

      {/* ---- EXAM GRAPH MODAL: one student's exams ---- */}
      {graphStudent && (
        <ChartModal
          title={`Exam Analysis - ${graphStudent.name}`}
          subtitle={`${classLabel} / exam-by-exam performance`}
          onClose={() => setGraphStudent(null)}>
          <BarRow empty="No exam-wise marks recorded.">
            {studentExamBreakdown(dataset, graphStudent.id).map(ex => (
              <PerfBar key={ex.exam_type_id}
                percentage={ex.percentage}
                label={ex.name}
                marks={`${Math.round(ex.obtained)}/${Math.round(ex.possible)}`} />
            ))}
          </BarRow>
        </ChartModal>
      )}
    </div>
  );
}


// =====================================================================
//  Analysis modal — its own Class / Criterion / Subject / Sort filters,
//  with a teacher-details banner when a single subject is selected.
// =====================================================================
function StudentAnalysisModal({ classes, initialClassId, initialExam, initialSubject, academicYearId = null, onClose }) {
  const [classId, setClassId]   = useState(String(initialClassId || (classes[0]?.id ?? '')));
  const classGroups = useMemo(() => buildClassGroups(classes), [classes]);
  const [criterion, setCriterion] = useState(initialExam || 'overall');
  const [subjectId, setSubjectId] = useState(initialSubject || 'all');
  const [sortOrder, setSortOrder] = useState('high');   // 'high' | 'low'
  const [dataset, setDataset]   = useState(null);
  const [loading, setLoading]   = useState(true);
  const yq = academicYearId ? `?academic_year_id=${academicYearId}` : '';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/admin/performance/class/${classId}${yq}`);
        const d = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(d.error || 'Failed to load');
        setDataset(d);
        // If the previously-selected subject/exam doesn't exist here, reset
        if (subjectId !== 'all' && !(d.subjects || []).some(s => String(s.id) === String(subjectId))) setSubjectId('all');
        if (criterion !== 'overall' && !(d.examTypes || []).some(t => String(t.id) === String(criterion))) setCriterion('overall');
      } catch (e) { if (!cancelled) { setDataset(null); } }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, yq]);

  const ranked = useMemo(
    () => sortRows(buildStudentTotals(dataset, { examTypeId: criterion, subjectId }), sortOrder),
    [dataset, criterion, subjectId, sortOrder]
  );

  const classLabel = classes.find(c => String(c.id) === String(classId))?.class_group || '';
  const criterionLabel = criterion === 'overall'
    ? 'Overall'
    : (dataset?.examTypes || []).find(t => String(t.id) === criterion)?.name || 'Overall';
  const subjectLabel = subjectId === 'all'
    ? 'All Subjects'
    : (dataset?.subjects || []).find(s => String(s.id) === subjectId)?.name || '';

  // Teacher banner when a single subject is chosen
  const teacher = useMemo(() => {
    if (!dataset || subjectId === 'all') return null;
    return (dataset.assignments || []).find(a => String(a.subject_id) === String(subjectId)) || null;
  }, [dataset, subjectId]);
  const subjectTotal = useMemo(
    () => subjectClassTotal(dataset, { examTypeId: criterion, subjectId }),
    [dataset, criterion, subjectId]
  );

  const filters = (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pb-4">
      <ClassSectionSelect groups={classGroups} value={classId} onChange={setClassId} classLabel="Select Class" />
      <Selector label="Criterion" value={criterion} onChange={setCriterion}
        options={[
          { value: 'overall', label: 'Overall' },
          ...((dataset?.examTypes || []).map(t => ({ value: String(t.id), label: t.name })))
        ]} />
      <Selector label="Subject" value={subjectId} onChange={setSubjectId}
        options={[
          { value: 'all', label: 'All Subjects' },
          ...((dataset?.subjects || []).map(s => ({ value: String(s.id), label: s.name })))
        ]} />
      <Selector label="Sort Order" value={sortOrder} onChange={setSortOrder}
        options={[
          { value: 'high', label: 'High -> Low' },
          { value: 'low', label: 'Low -> High' }
        ]} />
    </div>
  );

  const banner = (teacher && subjectTotal) ? (
    <div className="px-6 pb-2 bg-white">
      <div className="bg-amber-50/70 border border-amber-200/70 rounded-lg px-5 py-3 flex flex-wrap items-center gap-x-10 gap-y-3">
        <InfoCell icon={<User className="size-4 text-emerald-600" />} label="Teacher" value={teacher.teacher_name || '—'} sub={teacher.teacher_email || ''} />
        <InfoCell icon={<Star className="size-4 text-amber-500" />} label="Total Marks" value={`${Math.round(subjectTotal.obtained)} / ${Math.round(subjectTotal.possible)}`} />
        <InfoCell icon={<TrendingUp className="size-4 text-blue-500" />} label="Average" value={`${subjectTotal.percentage}%`} valueClass={band(subjectTotal.percentage).text} />
      </div>
    </div>
  ) : null;

  return (
    <ChartModal
      title={`Student Comparison - ${classLabel}`}
      subtitle={`Ranking by ${criterionLabel} (${subjectLabel})`}
      onClose={onClose}
      filters={filters}
      banner={banner}>
      {loading ? (
        <div className="h-[300px] flex items-center justify-center"><Loader2 className="animate-spin size-8 text-primary" /></div>
      ) : (
        <BarRow empty="No marks to chart for this selection.">
          {ranked.map(r => (
            <PerfBar key={r.id}
              percentage={r.percentage}
              label={r.name}
              subLabel={`Roll ${r.roll_no || '-'}`}
              marks={`${Math.round(r.obtained)}/${Math.round(r.possible)}`}
              highlight={r.rank === 1} />
          ))}
        </BarRow>
      )}
    </ChartModal>
  );
}


// --- Sub: a single student's exam-by-exam breakdown (cards) --------
function ExamBreakdown({ dataset, studentId }) {
  const rows = useMemo(() => studentExamBreakdown(dataset, studentId), [dataset, studentId]);
  if (rows.length === 0) {
    return <p className="text-sm text-zinc-400 font-medium italic p-4 text-center bg-white rounded-md ring-1 ring-black/5 border-dashed">No exam-wise marks recorded.</p>;
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
      {rows.map(ex => {
        const b = band(ex.percentage);
        return (
          <div key={ex.exam_type_id} className="bg-white border border-zinc-200 rounded-md p-3 flex justify-between items-center shadow-sm">
            <span className="text-xs font-semibold text-zinc-700 truncate mr-2">{ex.name}</span>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-medium text-zinc-400 tabular-nums uppercase tracking-wider">{Math.round(ex.obtained)}/{Math.round(ex.possible)}</span>
              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ring-1 ring-inset ${b.bg} ${b.text}`}>
                {ex.percentage}%
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// --- Subject-teacher info banner (page) ----------------------------
function TeacherInfoBanner({ name, email, subjectLabel }) {
  return (
    <div className="bg-white border border-zinc-200 rounded-lg px-4 sm:px-5 py-3 flex flex-wrap items-center gap-x-8 gap-y-2 shadow-sm shrink-0">
      <div className="flex items-center gap-2.5">
        <div className="size-9 rounded-md bg-emerald-50 ring-1 ring-emerald-500/20 flex items-center justify-center shrink-0">
          <User className="size-4 text-emerald-600" />
        </div>
        <div className="flex flex-col">
          <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">{subjectLabel ? `${subjectLabel} Teacher` : 'Teacher'}</span>
          <span className="text-sm font-semibold text-zinc-900 leading-tight">{name || '—'}</span>
        </div>
      </div>
      {email && (
        <div className="flex items-center gap-2 text-sm text-zinc-600">
          <Mail className="size-4 text-zinc-400 shrink-0" />
          <span className="truncate">{email}</span>
        </div>
      )}
    </div>
  );
}

function InfoCell({ icon, label, value, sub, valueClass }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="shrink-0">{icon}</div>
      <div className="flex flex-col">
        <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">{label}</span>
        <span className={`text-sm font-bold text-zinc-900 ${valueClass || ''}`}>{value}</span>
        {sub && <span className="text-[11px] text-zinc-500 truncate max-w-[220px]">{sub}</span>}
      </div>
    </div>
  );
}

// --- Sort segmented control (roll / high / low) --------------------
function SortControl({ mode, onChange }) {
  const opts = [
    { id: 'roll', label: 'Roll wise' },
    { id: 'high', label: 'High -> Low' },
    { id: 'low',  label: 'Low -> High' }
  ];
  return (
    <div className="flex items-center gap-2 shrink-0">
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
        <ArrowUpDown className="size-3.5" /> Sort
      </span>
      <div className="inline-flex items-center bg-white border border-zinc-200 rounded-md p-0.5 shadow-sm">
        {opts.map(o => (
          <button key={o.id} onClick={() => onChange(o.id)}
            className={`px-3 h-7 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === o.id ? 'bg-primary text-white shadow-sm' : 'text-zinc-600 hover:bg-zinc-50'
            }`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Selector({ label, value, onChange, options }) {
  return (
    <div className="space-y-1.5 w-full sm:w-auto min-w-[150px]">
      <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">{label}</label>
      <div className="relative">
        <select value={value} onChange={e => onChange(e.target.value)}
          className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 appearance-none shadow-sm transition-colors cursor-pointer truncate">
          {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      </div>
    </div>
  );
}

// Pattern B: a class-name Selector + a section Selector (shown only when the
// chosen class has sections). `value` is a class_id; `onChange` gets the
// resolved class_id. A class is always required here (no "all" option).
function ClassSectionSelect({ groups, value, onChange, classLabel = 'Class' }) {
  const meta = useMemo(() => {
    for (const g of groups) {
      const r = g.rows.find(x => String(x.id) === String(value));
      if (r) return { className: g.className };
    }
    return { className: '' };
  }, [groups, value]);
  const group = groups.find(g => g.className === meta.className) || null;
  const pickName = (nm) => {
    const g = groups.find(x => x.className === nm);
    if (g) onChange(String(g.rows[0].id));
  };
  return (
    <>
      <Selector label={classLabel} value={meta.className} onChange={pickName}
        options={groups.map(g => ({ value: g.className, label: g.className }))} />
      {group?.hasSections && (
        <Selector label="Section" value={String(value)} onChange={onChange}
          options={group.rows.map(r => ({ value: String(r.id), label: `Section ${r.section}` }))} />
      )}
    </>
  );
}

function Legend({ color, text }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`size-2.5 rounded-sm ${color} shadow-sm`} />
      <span className="text-[11px] font-semibold text-zinc-600 uppercase tracking-wider">{text}</span>
    </div>
  );
}