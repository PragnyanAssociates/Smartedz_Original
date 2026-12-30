import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE_URL } from '../../apiConfig';
import {
  Video, PlayCircle, Plus, Edit, Trash2, X, Search,
  Loader2, Calendar as CalIcon, Clock, FileVideo, ChevronDown, Save, Link as LinkIcon,
  HelpCircle, ShieldCheck, LayoutGrid, List
} from 'lucide-react';

// Render a UTC datetime (Railway stores UTC) as IST for display. Handles
// both bare "YYYY-MM-DD HH:MM:SS" strings and ISO strings / Date objects.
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

// Format a scheduled class date as "31 Dec 2026" (matches the rest of the
// app). class_datetime is a wall-clock value shown as entered, so we format
// the already-parsed Date directly — no timezone conversion, no value shift.
const fmtDate = (dt) => {
  if (!dt || isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

// ---------------------------------------------------------------------
//  openAuthedMedia - open a file served behind the /api auth gate (an
//  UPLOADED recorded video at /admin/online-classes/video/:id) in a new
//  tab. A plain window.open(url) is a navigation that sends NO token, so
//  the backend replies "Please sign in to continue." (401). We fetch the
//  bytes (the auth interceptor attaches the token) and point a pre-opened
//  tab at the blob. External links (YouTube, Meet) don't hit our gate and
//  open directly.
// ---------------------------------------------------------------------
async function openAuthedMedia(url) {
  // Open the tab synchronously (inside the click) so the popup blocker
  // allows it, then redirect it once the blob is ready.
  const win = window.open('', '_blank');
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
    const blob = await r.blob();
    const obj = URL.createObjectURL(blob);
    if (win) win.location.href = obj;
    else window.open(obj, '_blank');
    setTimeout(() => URL.revokeObjectURL(obj), 120000);
  } catch (e) {
    if (win) win.close();
    alert('Could not open the video. Please try again.');
  }
}

// Natural, number-aware compare so "Class 2" sorts before "Class 10".
const _natCmp = (a, b) =>
  String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

// Pattern B helper: group the flat classes list by class name.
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

// --- Helpers for 12h Time Logic ---
const parseDateTimeToParts = (dtString) => {
  if (!dtString) {
    const now = new Date();
    return { date: now.toISOString().split('T')[0], time: '09:00', period: 'AM' };
  }
  const dt = new Date(dtString.replace(' ', 'T'));
  const date = dt.toISOString().split('T')[0];
  let hh = dt.getHours();
  const mm = String(dt.getMinutes()).padStart(2, '0');
  const period = hh >= 12 ? 'PM' : 'AM';
  hh = hh % 12 || 12;
  const time = `${String(hh).padStart(2, '0')}:${mm}`;
  return { date, time, period };
};
const joinPartsToDateTime = (date, time, period) => {
  if (!date || !time) return '';
  let [h, m] = time.split(':');
  let hh = parseInt(h, 10) || 0;
  if (period === 'PM' && hh < 12) hh += 12;
  if (period === 'AM' && hh === 12) hh = 0;
  return `${date} ${String(hh).padStart(2, '0')}:${(m || '00').padEnd(2, '0').slice(0, 2)}:00`;
};

export default function TeacherOnlineClasses({ canEdit = false, canDelete = false }) {
  const { user } = useAuth();
  const [classesList, setClassesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [view, setView] = useState('live');
  // List filters (client-side, over the already-loaded classes). '' = All.
  // Pattern B: classFilter holds a class NAME, sectionFilter a class_id.
  const [classFilter, setClassFilter]     = useState('');  // class name ('' = all classes)
  const [sectionFilter, setSectionFilter] = useState('');  // class_id   ('' = all sections)
  const [subjectFilter, setSubjectFilter] = useState('');
  const [teacherFilter, setTeacherFilter] = useState('');
  const [dbClasses, setDbClasses] = useState([]);
  const [dbSubjects, setDbSubjects] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [teacherSubjects, setTeacherSubjects] = useState({});
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [videoSource, setVideoSource] = useState('upload');
  const [selectedVideo, setSelectedVideo] = useState(null);
  const [removeVideo, setRemoveVideo] = useState(false);
  // Card is the default layout; the choice is remembered per browser.
  const [viewMode, setViewMode] = useState(() => {
    try { return localStorage.getItem('smartedz:ocView') || 'card'; } catch (_) { return 'card'; }
  });
  const setLayoutView = (m) => { setViewMode(m); try { localStorage.setItem('smartedz:ocView', m); } catch (_) {} };
  const [viewing, setViewing] = useState(null);
  const [form, setForm] = useState({
    title: '', class_type: 'live', class_id: '', subject_id: '',
    teacher_id: '', date: '', time: '', period: '',
    meet_link: '', topic: '', description: ''
  });

  const loadData = useCallback(async () => {
    if (!user?.institutionId) return;
    setLoading(true);
    try {
      const [clsRes, dbRes, tsRes] = await Promise.all([
        fetch(`${API_BASE_URL}/admin/online-classes/${user.institutionId}?userId=${user.id}`),
        fetch(`${API_BASE_URL}/admin/data/${user.institutionId}`),
        fetch(`${API_BASE_URL}/admin/online-classes/teacher-subjects/${user.institutionId}`)
      ]);
      const clsData = await clsRes.json();
      const dbData = await dbRes.json();
      let tsData = {};
      try { tsData = await tsRes.json(); } catch (_) { tsData = {}; }
      setClassesList(Array.isArray(clsData) ? clsData : []);
      setDbClasses(dbData.classes || []);
      setDbSubjects(dbData.subjects || []);
      setTeachers((dbData.users || []).filter(u => (u.role || '').toLowerCase().includes('teacher')));
      setTeacherSubjects(tsData && typeof tsData === 'object' && !Array.isArray(tsData) ? tsData : {});
    } catch (e) { console.error(e); }
    setLoading(false);
  }, [user]);

  useEffect(() => { loadData(); }, [loadData]);

  // ---- Pattern B (class, then section) for the list filter ----------
  const classGroups = useMemo(() => groupClassRows(dbClasses), [dbClasses]);
  const activeFilterGroup = useMemo(
    () => classGroups.find(g => g.className === classFilter) || null,
    [classGroups, classFilter]
  );
  const pickClassFilter = (name) => { setClassFilter(name); setSectionFilter(''); };

  const filtered = useMemo(() => {
    let list = classesList.filter(c => c.class_type === view);
    if (classFilter) {
      const g = classGroups.find(x => x.className === classFilter);
      const ids = g ? g.rows.map(r => String(r.id)) : [];
      if (sectionFilter) list = list.filter(c => String(c.class_id) === String(sectionFilter));
      else               list = list.filter(c => ids.includes(String(c.class_id)));
    }
    if (subjectFilter) list = list.filter(c => String(c.subject_id) === String(subjectFilter));
    if (teacherFilter) list = list.filter(c => String(c.teacher_id) === String(teacherFilter));
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(c =>
        (c.title || '').toLowerCase().includes(q) ||
        (c.subject_name || '').toLowerCase().includes(q) ||
        (c.teacher_name || '').toLowerCase().includes(q) ||
        (c.created_by_name || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [classesList, view, query, classFilter, sectionFilter, subjectFilter, teacherFilter, classGroups]);

  // Teachers narrowed to the chosen subject in the form — same rule as the
  // Timetable: offered only if that subject is in their teaching assignments.
  // No subject picked yet -> all teachers. An already-assigned teacher stays.
  const formTeacherOptions = useMemo(() => {
    const base = teachers || [];
    const sid = parseInt(form.subject_id, 10);
    let list = !form.subject_id ? base : base.filter(t => (teacherSubjects?.[t.id] || []).includes(sid));
    if (form.teacher_id && form.teacher_id !== 'none' && !list.some(t => String(t.id) === String(form.teacher_id))) {
      const assigned = base.find(t => String(t.id) === String(form.teacher_id));
      if (assigned) list = [assigned, ...list];
    }
    return list;
  }, [teachers, teacherSubjects, form.subject_id, form.teacher_id]);

  const hasActiveFilter = Boolean(query.trim() || classFilter || sectionFilter || subjectFilter || teacherFilter);
  const classLabel = (c) => `${c.className}${c.section ? ` - ${c.section}` : ''}`;

  // ---- Pattern B for the create/edit modal's Class Group field ------
  // form.class_id holds a single class_id, or '' for "All Classes".
  const formClassMeta = useMemo(() => {
    const c = (dbClasses || []).find(x => String(x.id) === String(form.class_id));
    return c ? { className: c.className, section: c.section || '' } : { className: '', section: '' };
  }, [dbClasses, form.class_id]);
  const formClassGroup = useMemo(
    () => classGroups.find(g => g.className === formClassMeta.className) || null,
    [classGroups, formClassMeta]
  );
  const pickFormClassName = (name) => {
    if (!name) { setForm(f => ({ ...f, class_id: '' })); return; }   // All Classes
    const g = classGroups.find(x => x.className === name);
    setForm(f => ({ ...f, class_id: g ? String(g.rows[0].id) : '' }));
  };

  const openCreate = () => {
    setEditingItem(null);
    const parts = parseDateTimeToParts(null);
    setForm({
      title: '', class_type: view, class_id: '', subject_id: '',
      teacher_id: '', date: parts.date, time: parts.time, period: parts.period,
      meet_link: '', topic: '', description: ''
    });
    setSelectedVideo(null);
    setRemoveVideo(false);
    setVideoSource('upload');
    setIsModalOpen(true);
  };

  const openEdit = (c) => {
    setEditingItem(c);
    const parts = parseDateTimeToParts(c.class_datetime);
    setForm({
      title: c.title, class_type: c.class_type, class_id: c.class_id ? String(c.class_id) : '',
      subject_id: c.subject_id ? String(c.subject_id) : '', teacher_id: c.teacher_id ? String(c.teacher_id) : 'none',
      date: parts.date, time: parts.time, period: parts.period,
      meet_link: c.meet_link || '', topic: c.topic || '', description: c.description || ''
    });
    setSelectedVideo(null);
    setRemoveVideo(false);
    if (c.class_type === 'recorded') { setVideoSource(c.has_video_data ? 'upload' : 'link'); }
    setIsModalOpen(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this online class?")) return;
    try {
      const res = await fetch(`${API_BASE_URL}/admin/online-classes/${id}`, { method: 'DELETE' });
      if (res.ok) loadData();
    } catch (e) { alert('Delete failed'); }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.title || !form.subject_id || !form.teacher_id || !form.date || !form.time) {
      return alert("Required fields missing.");
    }
    if (form.class_type === 'live' && !form.meet_link) return alert("Meeting link required.");
    if (form.class_type === 'recorded') {
        if (videoSource === 'upload' && !selectedVideo && (removeVideo || !editingItem?.has_video_data)) return alert("Video file required.");
        if (videoSource === 'link' && !form.meet_link) return alert("Video link required.");
    }
    setSaving(true);
    try {
      const fullDateTime = joinPartsToDateTime(form.date, form.time, form.period);
      const fd = new FormData();
      fd.append('institutionId', user.institutionId); fd.append('title', form.title);
      fd.append('class_type', form.class_type); if (form.class_id) fd.append('class_id', form.class_id);
      fd.append('subject_id', form.subject_id); fd.append('teacher_id', form.teacher_id === 'none' ? '' : form.teacher_id);
      fd.append('class_datetime', fullDateTime); if (form.topic) fd.append('topic', form.topic);
      if (form.description) fd.append('description', form.description); fd.append('created_by', user.id);
      if (form.class_type === 'live') { fd.append('meet_link', form.meet_link); }
      else if (form.class_type === 'recorded') {
        if (videoSource === 'link') { fd.append('meet_link', form.meet_link); fd.append('clear_video', 'true'); }
        else if (videoSource === 'upload') {
          if (selectedVideo) fd.append('videoFile', selectedVideo);
          else if (removeVideo) fd.append('clear_video', 'true');
        }
      }
      const url = editingItem ? `${API_BASE_URL}/admin/online-classes/${editingItem.id}` : `${API_BASE_URL}/admin/online-classes`;
      const res = await fetch(url, { method: editingItem ? 'PUT' : 'POST', body: fd });
      if (res.ok) { setIsModalOpen(false); loadData(); }
      else { const err = await res.json(); alert(err.error || 'Save failed.'); }
    } catch (e) { alert('Error saving class.'); }
    setSaving(false);
  };

  const handleJoinOrWatch = (c) => {
    if (c.class_type === 'live' && c.meet_link) {
      window.open(c.meet_link, '_blank', 'noopener,noreferrer');
    } else if (c.class_type === 'recorded') {
        // Uploaded video is served behind the auth gate -> fetch as a blob so
        // it doesn't 401. An external video link opens directly.
        if (c.has_video_data) openAuthedMedia(`${API_BASE_URL}/admin/online-classes/video/${c.id}`);
        else if (c.meet_link) window.open(c.meet_link, '_blank', 'noopener,noreferrer');
    }
  };

  const openView = (c) => setViewing(c);

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-4 sm:space-y-6 animate-in fade-in duration-300 flex flex-col flex-1 min-h-[calc(100vh-64px)]">
      
      {/* Header: title + guide */}
      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="flex flex-col shrink-0">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight flex items-center gap-2">
            <Video className="text-primary size-5" /> Online Classes
          </h1>
          <p className="text-sm text-zinc-500 mt-1 font-medium">Manage and join sessions.</p>
        </div>
        <OnlineClassesHelp canEdit={canEdit} />
      </header>

      {/* Segmented Tabs Component styled consistently with the rest of the app */}
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 pb-4">
        {['live', 'recorded'].map(t => (
          <button key={t} onClick={() => setView(t)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors ${
              view === t ? 'bg-primary text-white border border-primary shadow-sm' : 'bg-white text-zinc-600 hover:bg-zinc-50 border border-zinc-200 shadow-sm'
            }`}>
            {t === 'live' ? <Video className="size-3.5 shrink-0" /> : <PlayCircle className="size-3.5 shrink-0" />}
            <span className="capitalize">{t} Classes</span>
          </button>
        ))}
      </div>

      {/* Controls row — moved under the heading, like the other screens */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 size-4" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search classes..."
            className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-9 pr-4 text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors placeholder:text-zinc-400" />
        </div>

        {/* Class + Section + Subject filters (apply to the current tab) */}
        <div className="grid grid-cols-2 sm:flex sm:flex-row gap-3 w-full sm:w-auto">
          <div className="relative w-full sm:w-40">
            <select value={classFilter} onChange={e => pickClassFilter(e.target.value)}
              className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
              <option value="">All Classes</option>
              {classGroups.map(g => <option key={g.className} value={g.className}>{g.className}</option>)}
            </select>
            <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          {/* Section — only when the chosen class has sections */}
          {activeFilterGroup?.hasSections && (
            <div className="relative w-full sm:w-36">
              <select value={sectionFilter} onChange={e => setSectionFilter(e.target.value)}
                className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
                <option value="">All Sections</option>
                {activeFilterGroup.rows.map(r => <option key={r.id} value={String(r.id)}>Section {r.section}</option>)}
              </select>
              <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          )}
          <div className="relative w-full sm:w-40">
            <select value={subjectFilter} onChange={e => setSubjectFilter(e.target.value)}
              className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
              <option value="">All Subjects</option>
              {dbSubjects.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
            </select>
            <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          <div className="relative w-full sm:w-40">
            <select value={teacherFilter} onChange={e => setTeacherFilter(e.target.value)}
              className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
              <option value="">All Teachers</option>
              {(teachers || []).map(t => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
            </select>
            <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
          {/* Card / List view toggle — card is the default */}
          <div className="flex items-center gap-1 bg-zinc-100/80 p-1 rounded-md shrink-0">
            <button onClick={() => setLayoutView('card')} title="Card view"
              className={`size-7 flex items-center justify-center rounded transition-colors ${
                viewMode === 'card' ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
              }`}>
              <LayoutGrid className="size-4" />
            </button>
            <button onClick={() => setLayoutView('list')} title="List view"
              className={`size-7 flex items-center justify-center rounded transition-colors ${
                viewMode === 'list' ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
              }`}>
              <List className="size-4" />
            </button>
          </div>
          {canEdit && (
            <button onClick={openCreate} className="h-9 px-4 bg-primary hover:bg-primary/90 text-white rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm shrink-0 flex-1 sm:flex-none">
              <Plus className="size-3.5" /> Schedule Class
            </button>
          )}
        </div>
      </div>

      <div className="flex-1">
        {loading ? ( <div className="h-64 flex items-center justify-center"><Loader2 className="animate-spin size-8 text-primary" /></div>
        ) : filtered.length === 0 ? (
          <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center">
            <Video className="size-10 text-zinc-300 mb-3" /><p className="text-zinc-500 text-sm font-medium">{hasActiveFilter ? `No ${view} classes match your filters.` : `No ${view} classes found.`}</p>
          </div>
        ) : viewMode === 'card' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
            {filtered.map(c => {
              const dt = new Date(c.class_datetime);
              const isLive = c.class_type === 'live';
              const isExpired = isLive && (dt < new Date());
              const isJoinable = !isExpired;
              return (
                <div key={c.id} className="group bg-white rounded-lg ring-1 ring-black/5 shadow-sm flex flex-col hover:ring-primary/30 hover:shadow-md transition-all relative p-4">
                  {(canEdit || canDelete) && (
                    <div className="absolute top-3 right-3 flex gap-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-10">
                      {canEdit && <button onClick={() => openEdit(c)} title="Edit" className="size-7 bg-white hover:bg-zinc-50 text-zinc-500 hover:text-primary rounded-md shadow-sm ring-1 ring-black/5 flex items-center justify-center transition-colors"><Edit className="size-3.5" /></button>}
                      {canDelete && <button onClick={() => handleDelete(c.id)} title="Delete" className="size-7 bg-white hover:bg-zinc-50 text-zinc-500 hover:text-red-600 rounded-md shadow-sm ring-1 ring-black/5 flex items-center justify-center transition-colors"><Trash2 className="size-3.5" /></button>}
                    </div>
                  )}

                  <div onClick={() => openView(c)} className="cursor-pointer" title="View details">
                  <div className="flex items-start gap-3 pr-16">
                    <div className={`size-10 rounded-lg flex items-center justify-center shrink-0 ring-1 ring-inset ${isLive ? 'bg-emerald-50 text-emerald-600 ring-emerald-600/20' : 'bg-primary/10 text-primary ring-primary/20'}`}>
                      {isLive ? <Video className="size-5" /> : <PlayCircle className="size-5" />}
                    </div>
                    <div className="min-w-0 pt-0.5">
                      <h3 className="font-semibold text-zinc-900 text-sm leading-tight line-clamp-2">{c.title}</h3>
                      {c.topic && <span className="inline-block text-[10px] font-semibold text-primary uppercase tracking-wider mt-1 bg-primary/5 ring-1 ring-primary/20 px-2 py-0.5 rounded">{c.topic}</span>}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-2 text-xs font-medium text-zinc-600">
                    <span className="text-primary font-semibold">{fmtDate(dt)}</span>
                    <span className="inline-flex items-center gap-1 text-zinc-500"><Clock className="size-3" />{dt.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                    {isExpired && <span className="text-[10px] font-bold text-red-500 uppercase tracking-tight">Expired</span>}
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-600 px-2 py-1 rounded">{c.subject_name}</span>
                    <span className="text-[10px] font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-600 px-2 py-1 rounded">{c.className ? classLabel(c) : 'All Classes'}</span>
                  </div>

                  <div className="mt-2 space-y-0.5 text-[11px] text-zinc-500">
                    <div className="break-words"><span className="font-semibold text-zinc-600">Teacher:</span> {c.teacher_name}</div>
                    {c.created_by_name && (
                      <div className="break-words"><span className="font-semibold text-zinc-600">By</span> {c.created_by_name}{c.created_at ? ` \u00b7 ${fmtIST(c.created_at)}` : ''}</div>
                    )}
                  </div>

                  </div>
                  <div className="mt-auto pt-4">
                    <button disabled={!isJoinable} onClick={() => handleJoinOrWatch(c)}
                      className={`w-full h-9 rounded-md font-semibold text-xs text-white transition-colors flex items-center justify-center gap-1.5 shadow-sm ${!isJoinable ? 'bg-zinc-300 text-zinc-500 cursor-not-allowed opacity-60' : 'bg-primary hover:bg-primary/90'}`}>
                      {isLive ? <><Video className="size-3.5" /> Join</> : <><PlayCircle className="size-3.5" /> Watch</>}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse min-w-[1040px]">
              <thead className="bg-zinc-50/80">
                <tr>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 border-b border-zinc-100">Date & Time</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 border-b border-zinc-100">Class Details</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 border-b border-zinc-100">Audience</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 border-b border-zinc-100">Teacher</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 border-b border-zinc-100">Created By</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 border-b border-zinc-100 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filtered.map(c => {
                  const dt = new Date(c.class_datetime);
                  const isLive = c.class_type === 'live';
                  const isExpired = isLive && (dt < new Date());
                  const isJoinable = !isExpired;
                  return (
                    <tr key={c.id} className="hover:bg-zinc-50/60 transition-colors group">
                      <td className="px-5 py-4 whitespace-nowrap">
                        <span className="text-primary font-semibold text-sm block">{fmtDate(dt)}</span>
                        <span className="text-zinc-500 text-[11px] font-medium mt-0.5 block flex items-center gap-1"><Clock className="size-3" />{dt.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                      </td>
                      <td className="px-5 py-4">
                        <button type="button" onClick={() => openView(c)} title="View details" className="font-semibold text-zinc-900 text-sm mb-1.5 line-clamp-1 text-left hover:text-primary transition-colors">{c.title}</button>
                        <div className="flex flex-wrap gap-2">
                           {c.topic ? <span className="bg-primary/5 text-primary text-[10px] uppercase font-semibold tracking-wider px-2 py-0.5 rounded ring-1 ring-primary/20">{c.topic}</span> : null}
                           {isExpired && <span className="text-[10px] font-bold text-red-500 uppercase tracking-tight self-center">Date is Expired</span>}
                        </div>
                      </td>
                      <td className="px-5 py-4 text-sm font-medium text-zinc-600">
                        <div className="text-zinc-900 font-semibold">{c.subject_name}</div>
                        <div className="text-[11px] text-zinc-500 mt-0.5">{c.className ? classLabel(c) : 'All Classes'}</div>
                      </td>
                      <td className="px-5 py-4 text-sm font-medium text-zinc-700">{c.teacher_name}</td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="font-medium text-zinc-800 text-sm">{c.created_by_name || '-'}</div>
                        {c.created_at && (
                          <div className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-1">
                            <Clock className="size-3" /> {fmtIST(c.created_at)}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2">
                          <button disabled={!isJoinable} onClick={() => handleJoinOrWatch(c)} className={`h-8 px-3 rounded-md font-semibold text-xs text-white transition-colors flex items-center justify-center gap-1.5 shadow-sm ${!isJoinable ? 'bg-zinc-300 text-zinc-500 cursor-not-allowed opacity-60' : 'bg-primary hover:bg-primary/90'}`}>
                            {isLive ? <><Video className="size-3.5"/> Join</> : <><PlayCircle className="size-3.5"/> Watch</>}
                          </button>
                          {(canEdit || canDelete) && (
                            <div className="flex items-center gap-1 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity ml-2">
                              {canEdit && <button onClick={() => openEdit(c)} className="size-8 bg-white hover:bg-zinc-50 text-zinc-600 hover:text-primary rounded-md flex items-center justify-center shadow-sm ring-1 ring-black/5"><Edit className="size-3.5" /></button>}
                              {canDelete && <button onClick={() => handleDelete(c.id)} className="size-8 bg-white hover:bg-zinc-50 text-zinc-600 hover:text-red-600 rounded-md flex items-center justify-center shadow-sm ring-1 ring-black/5"><Trash2 className="size-3.5" /></button>}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-900/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-2xl shadow-xl relative max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-200">
            <div className="p-5 border-b border-zinc-100 flex justify-between items-center bg-zinc-50/50 rounded-t-lg shrink-0">
              <h2 className="text-lg font-semibold text-zinc-900">{editingItem ? 'Edit Class' : 'Schedule Class'}</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-zinc-400 hover:text-zinc-700 transition-colors p-1.5 hover:bg-zinc-100 rounded-md"><X className="size-4" /></button>
            </div>
            <form onSubmit={handleSave} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-5 sm:p-6 overflow-y-auto custom-scrollbar space-y-6">
                {!editingItem && <Field label="Class Type" type="select" value={form.class_type} onChange={v => setForm({...form, class_type: v})} options={[ {value: 'live', label: 'Live Class'}, {value: 'recorded', label: 'Recorded Class'} ]} />}
                <Field label="Class Title" required placeholder="e.g. Algebra Review" value={form.title} onChange={v => setForm({...form, title: v})} />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  <div className="space-y-1.5 w-full">
                    <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Class Group</label>
                    <div className="relative">
                      <select value={formClassMeta.className} onChange={e => pickFormClassName(e.target.value)}
                        className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer appearance-none shadow-sm transition-colors">
                        <option value="">All Classes</option>
                        {classGroups.map(g => <option key={g.className} value={g.className}>{g.className}</option>)}
                      </select>
                      <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                  {/* Section — only when the chosen class has sections */}
                  {formClassGroup?.hasSections && (
                    <div className="space-y-1.5 w-full">
                      <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Section <span className="text-red-500">*</span></label>
                      <div className="relative">
                        <select value={String(form.class_id)} onChange={e => setForm({...form, class_id: e.target.value})}
                          className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer appearance-none shadow-sm transition-colors">
                          {formClassGroup.rows.map(r => <option key={r.id} value={r.id}>Section {r.section}</option>)}
                        </select>
                        <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>
                  )}
                  <Field label="Subject" type="select" required value={form.subject_id}
                    onChange={v => setForm(prev => {
                      const next = { ...prev, subject_id: v };
                      if (prev.teacher_id && prev.teacher_id !== 'none' && v && !(teacherSubjects?.[parseInt(prev.teacher_id, 10)] || []).includes(parseInt(v, 10))) {
                        next.teacher_id = '';
                      }
                      return next;
                    })}
                    options={[ {value: '', label: 'Select Subject'}, ...dbSubjects.map(s => ({value: String(s.id), label: s.name})) ]} />
                  <Field label="Teacher" type="select" required value={form.teacher_id} onChange={v => setForm({...form, teacher_id: v})} options={[ {value: '', label: 'Select Teacher'}, {value: 'none', label: 'No Teacher'}, ...formTeacherOptions.map(t => ({value: String(t.id), label: t.name})) ]} />
                  <div className="space-y-1.5"><label className="text-[10px] font-semibold text-zinc-500 uppercase">Date & Time <span className="text-red-500">*</span></label>
                    <div className="flex flex-col gap-2"><input type="date" value={form.date} required onChange={e => setForm({ ...form, date: e.target.value })} className="h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm" />
                      <div className="flex items-center gap-2"><input type="text" value={form.time} placeholder="09:00" required onChange={e => setForm({ ...form, time: e.target.value })} className="h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-center tabular-nums" />
                        <div className="relative shrink-0"><select value={form.period} onChange={e => setForm({ ...form, period: e.target.value })} className="h-9 w-20 pl-3 pr-8 bg-white border border-zinc-200 rounded-md text-xs font-bold appearance-none cursor-pointer"><option value="AM">AM</option><option value="PM">PM</option></select><ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 size-3 text-zinc-400 pointer-events-none" /></div>
                      </div>
                    </div>
                  </div>
                </div>
                <Field label="Topic" placeholder="e.g. Linear Equations" value={form.topic} onChange={v => setForm({...form, topic: v})} />
                {form.class_type === 'live' ? <Field label="Meeting Link" type="url" required placeholder="https://meet.google.com/..." value={form.meet_link} onChange={v => setForm({...form, meet_link: v})} /> : (
                  <div className="space-y-3 p-4 bg-zinc-50 rounded-lg border border-zinc-100">
                    <label className="text-[10px] font-semibold text-zinc-500 uppercase">Video Source</label>
                    <div className="flex bg-zinc-200/50 p-1 rounded-md max-w-fit">
                      <button type="button" onClick={() => setVideoSource('upload')} className={`px-4 py-1.5 rounded text-[11px] font-semibold transition-colors flex items-center gap-1.5 ${videoSource === 'upload' ? 'bg-white shadow-sm text-zinc-900' : 'text-zinc-500'}`}><FileVideo className="size-3.5" /> Upload File</button>
                      <button type="button" onClick={() => setVideoSource('link')} className={`px-4 py-1.5 rounded text-[11px] font-semibold transition-colors flex items-center gap-1.5 ${videoSource === 'link' ? 'bg-white shadow-sm text-zinc-900' : 'text-zinc-500'}`}><LinkIcon className="size-3.5" /> External Link</button>
                    </div>
                    <div className="mt-2">
                      {videoSource === 'upload' ? (
                        <div className="space-y-2">
                          <input type="file" accept="video/*" onChange={e => { setSelectedVideo(e.target.files[0]); setRemoveVideo(false); }}
                            className="block w-full text-sm text-zinc-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-zinc-100 cursor-pointer border border-zinc-200 rounded-md bg-white h-9 leading-9" />
                          {selectedVideo && (
                            <div className="flex items-center justify-between gap-2 bg-primary/5 ring-1 ring-primary/20 rounded-md px-2.5 py-1.5 text-xs font-medium text-primary">
                              <span className="truncate flex-1">{selectedVideo.name}</span>
                              <button type="button" onClick={() => setSelectedVideo(null)} className="hover:text-red-500 shrink-0"><X className="size-3.5" /></button>
                            </div>
                          )}
                          {editingItem?.has_video_data && !selectedVideo && !removeVideo && (
                            <div className="flex items-center justify-between gap-2 bg-emerald-50 ring-1 ring-emerald-200 rounded-md px-2.5 py-1.5">
                              <span className="text-xs text-emerald-700 font-medium truncate flex-1">A video is attached. Choose a file to replace it.</span>
                              <button type="button" onClick={() => setRemoveVideo(true)} className="text-xs font-semibold text-red-600 hover:text-red-700 shrink-0 inline-flex items-center gap-1"><Trash2 className="size-3.5" /> Remove</button>
                            </div>
                          )}
                          {removeVideo && !selectedVideo && (
                            <p className="text-xs text-amber-600 font-medium">The current video will be removed on save. Upload a new file, or switch to External Link.</p>
                          )}
                        </div>
                      ) : (
                        <Field label="Video Link URL" type="url" required={videoSource === 'link'} placeholder="https://youtube.com/..." value={form.meet_link} onChange={v => setForm({...form, meet_link: v})} />
                      )}
                    </div>
                  </div>
                )}
                <Field label="Description" type="textarea" placeholder="Prerequisites..." value={form.description} onChange={v => setForm({...form, description: v})} />
              </div>
              <div className="p-5 border-t border-zinc-100 flex justify-end gap-3 bg-zinc-50/50 rounded-b-lg shrink-0">
                <button type="button" onClick={() => setIsModalOpen(false)} disabled={saving} className="h-9 px-4 bg-white border border-zinc-200 text-zinc-700 rounded-md font-semibold text-xs hover:bg-zinc-50 transition-colors w-full sm:w-auto">Cancel</button>
                <button type="submit" disabled={saving} className="h-9 px-6 bg-primary hover:bg-primary/90 disabled:bg-zinc-300 text-white rounded-md font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors w-full sm:w-auto min-w-[120px]">{saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}{saving ? 'Saving...' : (editingItem ? 'Save Changes' : 'Publish Class')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ---- READ-ONLY DETAILS (full description, like Homework) ---- */}
      {viewing && (() => {
        const vdt = new Date(viewing.class_datetime);
        const vLive = viewing.class_type === 'live';
        const vExpired = vLive && vdt < new Date();
        const vActionable = !vExpired;
        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-900/50 backdrop-blur-sm p-4" onClick={() => setViewing(null)}>
            <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-lg max-h-[90vh] overflow-y-auto custom-scrollbar shadow-xl animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
              <div className="p-5 border-b border-zinc-100 flex items-start justify-between gap-3 bg-zinc-50/50 rounded-t-lg sticky top-0">
                <div className="flex items-start gap-3 min-w-0">
                  <div className={`size-10 rounded-lg flex items-center justify-center shrink-0 ring-1 ring-inset ${vLive ? 'bg-emerald-50 text-emerald-600 ring-emerald-600/20' : 'bg-primary/10 text-primary ring-primary/20'}`}>
                    {vLive ? <Video className="size-5" /> : <PlayCircle className="size-5" />}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-zinc-900 leading-tight break-words">{viewing.title}</h2>
                    <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">{vLive ? 'Live Class' : 'Recorded Class'}</span>
                  </div>
                </div>
                <button onClick={() => setViewing(null)} className="text-zinc-400 hover:text-zinc-700 transition-colors p-1.5 hover:bg-zinc-100 rounded-md shrink-0"><X className="size-4" /></button>
              </div>

              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-medium text-zinc-500">
                  <span className="inline-flex items-center gap-1.5"><Clock className="size-3.5 text-zinc-400" /> {fmtDate(vdt)} \u00b7 {vdt.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                  {vExpired && <span className="text-[10px] font-bold text-red-500 uppercase tracking-tight">Expired</span>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-600 px-2 py-1 rounded">{viewing.subject_name}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-600 px-2 py-1 rounded">{viewing.className ? classLabel(viewing) : 'All Classes'}</span>
                  {viewing.topic && <span className="text-[10px] font-semibold uppercase tracking-wider bg-primary/5 text-primary ring-1 ring-primary/20 px-2 py-1 rounded">{viewing.topic}</span>}
                </div>
                <div className="text-[11px] text-zinc-500 space-y-0.5">
                  <div><span className="font-semibold text-zinc-600">Teacher:</span> {viewing.teacher_name}</div>
                  {viewing.created_by_name && <div className="break-words"><span className="font-semibold text-zinc-600">By</span> {viewing.created_by_name}{viewing.created_at ? ` \u00b7 ${fmtIST(viewing.created_at)}` : ''}</div>}
                </div>
                <div>
                  <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-1.5">Description</p>
                  {viewing.description && viewing.description.trim() ? (
                    <p className="text-sm text-zinc-700 leading-relaxed whitespace-pre-wrap break-words">{viewing.description}</p>
                  ) : (
                    <p className="text-sm text-zinc-400 italic">No description added.</p>
                  )}
                </div>
              </div>

              <div className="p-5 border-t border-zinc-100 flex justify-end gap-3 bg-zinc-50/50 rounded-b-lg">
                <button type="button" onClick={() => setViewing(null)} className="h-9 px-4 bg-white border border-zinc-200 text-zinc-700 rounded-md font-semibold text-xs hover:bg-zinc-50 transition-colors">Close</button>
                {canEdit && <button type="button" onClick={() => { const c = viewing; setViewing(null); openEdit(c); }} className="h-9 px-4 bg-white border border-zinc-200 text-zinc-700 hover:text-primary hover:border-primary/30 rounded-md font-semibold text-xs transition-colors inline-flex items-center gap-1.5"><Edit className="size-3.5" /> Edit</button>}
                <button type="button" disabled={!vActionable} onClick={() => handleJoinOrWatch(viewing)} className={`h-9 px-6 rounded-md font-semibold text-xs text-white transition-colors inline-flex items-center justify-center gap-1.5 shadow-sm ${!vActionable ? 'bg-zinc-300 text-zinc-500 cursor-not-allowed opacity-60' : 'bg-primary hover:bg-primary/90'}`}>
                  {vLive ? <><Video className="size-3.5" /> Join</> : <><PlayCircle className="size-3.5" /> Watch</>}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', options, required, placeholder }) {
  const base = "h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 transition-colors shadow-sm";
  return (
    <div className="space-y-1.5 w-full">
      {label && <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">{label} {required && <span className="text-red-500">*</span>}</label>}
      {type === 'select' ? (
        <div className="relative"><select value={value || ''} onChange={e => onChange(e.target.value)} className={`${base} cursor-pointer appearance-none pr-8`} required={required}>{(options || []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select><ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" /></div>
      ) : type === 'textarea' ? (
        <textarea value={value || ''} onChange={e => onChange(e.target.value)} rows={3} placeholder={placeholder} className={`${base} h-auto py-2.5 resize-none`} required={required} />
      ) : (
        <input type={type} value={value || ''} onChange={e => onChange(e.target.value)} placeholder={placeholder} className={base} required={required} />
      )}
    </div>
  );
}

// =====================================================================
//  OnlineClassesHelp - "How to use" guide (same theme as ReportsHelp).
//  Managers get the schedule/manage guide; read-only staff get the view one.
// =====================================================================
const GUIDES = {
  manage: {
    title: 'Online Classes',
    steps: [
      ['1 - Live vs Recorded', 'The two tabs. Live is a scheduled session with a meeting link students join at the set time; Recorded is an uploaded video or a video link they can watch anytime.'],
      ['2 - Schedule a class', 'Schedule Class opens the form - title, class group (or All Classes), subject, teacher, date & time and an optional topic. A live class needs a meeting link; a recorded one takes an uploaded video file or an external link.'],
      ['3 - Join / Watch', 'Join opens a live meeting; Watch plays a recorded video. A live class whose time has passed shows "Date is Expired" and Join is disabled.'],
      ['4 - Find classes', 'Search by title, subject, teacher or author, and narrow with the Class and Subject filters (they apply to the tab you\'re on).'],
      ['5 - Edit & delete', 'Hover a row for the edit and delete actions. Each row shows who created the class and when.'],
    ],
    note: 'Uploaded videos are stored in the school\'s library and stream for signed-in users; external links (YouTube, Meet) open directly. Times display in your device\'s local time.'
  },
  view: {
    title: 'Online Classes',
    steps: [
      ['1 - Live vs Recorded', 'The two tabs. Live sessions are joined at their scheduled time; recorded ones can be watched whenever.'],
      ['2 - Join / Watch', 'Join opens a live meeting; Watch plays a recorded video. A past live class shows "Date is Expired" and can\'t be joined.'],
      ['3 - Find a class', 'Search by title, subject or teacher, and use the Class and Subject filters to narrow the current tab.'],
    ],
    note: 'This is a read-only view - classes are scheduled and edited by staff with edit rights. Times display in your device\'s local time.'
  }
};

function OnlineClassesHelp({ canEdit = false, className = '' }) {
  const [open, setOpen] = useState(false);
  const content = canEdit ? GUIDES.manage : GUIDES.view;

  return (
    <>
      <button onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 hover:text-primary ring-1 ring-zinc-200 px-2.5 py-1.5 rounded-md hover:bg-zinc-50 transition-colors shrink-0 self-start ${className}`}>
        <HelpCircle className="size-3.5" /> User Guide
      </button>

      {open && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-zinc-900/50 backdrop-blur-sm p-4" onClick={() => setOpen(false)}>
          <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-lg max-h-[85vh] overflow-y-auto shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="bg-primary text-white px-5 py-3 flex items-center justify-between sticky top-0">
              <span className="text-sm font-bold flex items-center gap-2"><HelpCircle className="size-4" /> {content.title}</span>
              <button onClick={() => setOpen(false)} className="text-white/80 hover:text-white"><X className="size-5" /></button>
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
      )}
    </>
  );
}