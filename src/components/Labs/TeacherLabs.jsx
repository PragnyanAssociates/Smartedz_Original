import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE_URL } from '../../apiConfig';
import {
  Plus, Edit, Trash2, X, Search, Loader2, FlaskConical,
  Video, LinkIcon, Radio, ChevronDown, Save, FileText,
  UploadCloud, ExternalLink, ArrowLeft, BookOpen, User, Clock, PencilLine,
  HelpCircle, ShieldCheck, LayoutGrid, List
} from 'lucide-react';

// =====================================================================
//  Constants & Helpers
// =====================================================================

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

const RES_TYPES = [
  { value: 'video', label: 'Video', icon: Video, color: 'text-zinc-600', bg: 'bg-zinc-100' },
  { value: 'pdf',   label: 'PDF Document', icon: FileText, color: 'text-zinc-600', bg: 'bg-zinc-100' },
  { value: 'link',  label: 'Web Link', icon: LinkIcon, color: 'text-zinc-600', bg: 'bg-zinc-100' },
  { value: 'live',  label: 'Live Class', icon: Radio, color: 'text-zinc-600', bg: 'bg-zinc-100' }
];
const resTypeMeta = (t) => RES_TYPES.find(r => r.value === t) || RES_TYPES[2];
const fmtDateTime = (dt) => {
  if (!dt) return '';
  const d = new Date(dt);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
};

// Render a UTC audit timestamp (Railway stores UTC) as IST for display.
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

// Show the "updated" line only when it's meaningfully after creation.
const wasUpdated = (lab) =>
  lab.updated_at && lab.updated_by_name &&
  (!lab.created_at || new Date(lab.updated_at) - new Date(lab.created_at) > 1000);

const isoLocal = (dt) => {
  if (!dt) return '';
  const d = new Date(dt);
  if (isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// ---------------------------------------------------------------------
//  openLabResource - open a lab resource in a new tab.
//
//  File-backed resources (PDFs, uploaded videos) are served from OUR
//  backend at /admin/labs/resource/:id, behind the /api auth gate. A plain
//  <a target="_blank"> navigation sends NO Authorization header, so the
//  server replies {"error":"Please sign in to continue."} and the PDF never
//  opens. We fetch the bytes (the auth interceptor attaches the token) and
//  point a pre-opened tab at the blob. External URLs (YouTube, web links,
//  meeting links) don't hit our gate, so those open directly.
// ---------------------------------------------------------------------
async function openLabResource(res, e) {
  if (e) e.preventDefault();
  const hasFile = res.has_file;
  const url = hasFile ? `${API_BASE_URL}/admin/labs/resource/${res.id}` : res.url;
  if (!url) return;

  if (!hasFile) { window.open(url, '_blank', 'noopener,noreferrer'); return; }

  // Open the tab synchronously (inside the click) so it isn't popup-blocked,
  // then redirect it to the authed blob once it's ready.
  const win = window.open('', '_blank');
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
    const blob = await r.blob();
    const obj = URL.createObjectURL(blob);
    if (win) win.location.href = obj;
    else window.open(obj, '_blank');
    setTimeout(() => URL.revokeObjectURL(obj), 60000);
  } catch (err) {
    if (win) win.close();
    alert('Could not open this resource. Please try again.');
  }
}

// =====================================================================
//  MAIN COMPONENT
// =====================================================================
export default function TeacherLabs({ canManage = true }) {
  const { user } = useAuth();
  const [labs, setLabs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  
  // List filters (client-side, over the already-loaded labs). '' = All.
  // Pattern B: classFilter holds a class NAME, sectionFilter a class_id.
  const [classFilter, setClassFilter]     = useState('');  // class name ('' = all classes)
  const [sectionFilter, setSectionFilter] = useState('');  // class_id   ('' = all sections)
  const [subjectFilter, setSubjectFilter] = useState('');
  const [teacherFilter, setTeacherFilter] = useState('');
  
  // Data for Selects
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [subjectClasses, setSC] = useState({});
  const [teachers, setTeachers] = useState([]);
  const [teacherSubjects, setTeacherSubjects] = useState({});
  
  // Navigation / Modal States
  const [modalOpen, setModalOpen] = useState(false);
  const [viewingLab, setViewingLab] = useState(null);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  
  // Bumped after an in-place save so the open detail view re-fetches itself.
  const [detailRefresh, setDetailRefresh] = useState(0);
  
  // Form State
  const [form, setForm] = useState({ title: '', description: '', class_id: '', subject_id: '', teacher_id: '' });
  const [resources, setResources] = useState([]);

  // Card is the default layout; remembered per browser.
  const [viewMode, setViewMode] = useState(() => {
    try { return localStorage.getItem('smartedz:labsView') || 'card'; } catch (_) { return 'card'; }
  });
  const setView = (m) => { setViewMode(m); try { localStorage.setItem('smartedz:labsView', m); } catch (_) {} };

  // --- API Actions ---
  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/labs/teacher/${user.id}`);
      const d = await res.json();
      setLabs(Array.isArray(d) ? d : []);
    } catch (e) { console.error('Load Labs Error:', e); }
    setLoading(false);
  }, [user]);

  const loadFormData = useCallback(async () => {
    if (!user?.institutionId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/admin/data/${user.institutionId}`);
      const d = await res.json();
      setClasses(d.classes || []);
      setSubjects(d.subjects || []);
      setSC(d.subjectClasses || {});
      setTeachers((d.users || []).filter(u => (u.role || '').toLowerCase().includes('teacher')));
      try {
        const tsRes = await fetch(`${API_BASE_URL}/admin/labs/teacher-subjects/${user.institutionId}`);
        const tsData = await tsRes.json();
        setTeacherSubjects(tsData && typeof tsData === 'object' && !Array.isArray(tsData) ? tsData : {});
      } catch (_) { setTeacherSubjects({}); }
    } catch (e) { console.error('Load Form Data Error:', e); }
  }, [user]);

  useEffect(() => { load(); loadFormData(); }, [load, loadFormData]);

  // --- Filter Logic ---
  const teacherOptions = useMemo(() => {
    const base = teachers || [];
    const sid = parseInt(form.subject_id, 10);
    let list = !form.subject_id ? base : base.filter(t => (teacherSubjects?.[t.id] || []).includes(sid));
    if (form.teacher_id && form.teacher_id !== 'none' && !list.some(t => String(t.id) === String(form.teacher_id))) {
      const assigned = base.find(t => String(t.id) === String(form.teacher_id));
      if (assigned) list = [assigned, ...list];
    }
    return list;
  }, [teachers, teacherSubjects, form.subject_id, form.teacher_id]);

  const subjectsForClass = useMemo(() => {
    if (!form.class_id) return subjects;
    const cid = parseInt(form.class_id, 10);
    return subjects.filter(s => {
      const links = subjectClasses[s.id];
      return !links || links.length === 0 || links.includes(cid);
    });
  }, [subjects, subjectClasses, form.class_id]);

  // ---- Pattern B (class, then section) for the list filter ----------
  const classGroups = useMemo(() => groupClassRows(classes), [classes]);
  const activeFilterGroup = useMemo(
    () => classGroups.find(g => g.className === classFilter) || null,
    [classGroups, classFilter]
  );
  // The class_ids the current class/section filter resolves to.
  const effFilterCids = useMemo(() => {
    if (!classFilter) return [];
    if (sectionFilter) return [parseInt(sectionFilter, 10)];
    return activeFilterGroup ? activeFilterGroup.rows.map(r => parseInt(r.id, 10)) : [];
  }, [classFilter, sectionFilter, activeFilterGroup]);

  // Subject still offered for the filter's class(es)? (no links = all classes)
  const subjectValidForFilter = useCallback((subjId) => {
    const links = subjectClasses[parseInt(subjId, 10)];
    if (!links || links.length === 0) return true;
    if (effFilterCids.length === 0) return true;
    return links.some(cid => effFilterCids.includes(cid));
  }, [subjectClasses, effFilterCids]);

  // Subject options for the Subject filter - narrowed to the selected class
  // filter (a subject with no class links counts as "all classes").
  const subjectFilterOptions = useMemo(() => {
    if (!classFilter) return subjects;
    return subjects.filter(s => {
      const links = subjectClasses[s.id];
      if (!links || links.length === 0) return true;
      return effFilterCids.some(cid => links.includes(cid));
    });
  }, [subjects, subjectClasses, classFilter, effFilterCids]);

  // Changing the class picks the class name and resets the section; the subject
  // filter is cleared only if it's no longer offered for the new class.
  const onClassFilterChange = (name) => {
    setClassFilter(name);
    setSectionFilter('');
    if (name && subjectFilter) {
      const g = classGroups.find(x => x.className === name);
      const cids = g ? g.rows.map(r => parseInt(r.id, 10)) : [];
      const links = subjectClasses[parseInt(subjectFilter, 10)];
      const stillValid = !links || links.length === 0 || cids.some(cid => links.includes(cid));
      if (!stillValid) setSubjectFilter('');
    }
  };
  // Narrowing to one section may drop the chosen subject too.
  const onSectionFilterChange = (cid) => {
    setSectionFilter(cid);
    if (cid && subjectFilter) {
      const links = subjectClasses[parseInt(subjectFilter, 10)];
      const stillValid = !links || links.length === 0 || links.includes(parseInt(cid, 10));
      if (!stillValid) setSubjectFilter('');
    }
  };

  const filtered = useMemo(() => {
    let list = labs;
    if (classFilter) {
      const g = classGroups.find(x => x.className === classFilter);
      const ids = g ? g.rows.map(r => String(r.id)) : [];
      if (sectionFilter) list = list.filter(l => String(l.class_id) === String(sectionFilter));
      else               list = list.filter(l => ids.includes(String(l.class_id)));
    }
    if (subjectFilter) list = list.filter(l => String(l.subject_id) === String(subjectFilter));
    if (teacherFilter) list = list.filter(l => String(l.teacher_id) === String(teacherFilter));
    const q = query.toLowerCase().trim();
    if (q) {
      list = list.filter(l =>
        (l.title || '').toLowerCase().includes(q) ||
        (l.class_group || '').toLowerCase().includes(q) ||
        (l.subject_name || '').toLowerCase().includes(q) ||
        (l.created_by_name || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [labs, query, classFilter, sectionFilter, subjectFilter, teacherFilter, classGroups]);

  const hasActiveFilter = Boolean(query.trim() || classFilter || sectionFilter || subjectFilter || teacherFilter);
  const classLabel = (c) => `${c.className}${c.section ? ' - ' + c.section : ''}`;

  // ---- Pattern B for the create/edit modal's Class field ------------
  const formClassMeta = useMemo(() => {
    const c = (classes || []).find(x => String(x.id) === String(form.class_id));
    return c ? { className: c.className, section: c.section || '' } : { className: '', section: '' };
  }, [classes, form.class_id]);
  const formClassGroup = useMemo(
    () => classGroups.find(g => g.className === formClassMeta.className) || null,
    [classGroups, formClassMeta]
  );
  // Picking a class name jumps to its first row and clears the subject (as the
  // old single Class select did on every change).
  const pickFormClassName = (name) => {
    const g = classGroups.find(x => x.className === name);
    setForm(f => ({ ...f, class_id: g ? String(g.rows[0].id) : '', subject_id: '' }));
  };

  // --- Modal / Resource Helpers ---
  const openCreate = () => {
    setEditing(null);
    setForm({ title: '', description: '', class_id: '', subject_id: '', teacher_id: '' });
    setResources([]);
    setModalOpen(true);
  };

  const openEdit = async (lab, e) => {
    if (e) e.stopPropagation();
    setEditing(lab);
    setForm({
      title: lab.title || '',
      description: lab.description || '',
      class_id: lab.class_id ? String(lab.class_id) : '',
      subject_id: lab.subject_id ? String(lab.subject_id) : '',
      teacher_id: lab.teacher_id ? String(lab.teacher_id) : 'none'
    });
    try {
      const res = await fetch(`${API_BASE_URL}/admin/labs/${lab.id}`);
      const full = await res.json();
      setResources((full.resources || []).map(r => ({
        ...r,
        source: r.has_file ? 'file' : 'url',
        scheduled_at: r.scheduled_at ? isoLocal(r.scheduled_at) : ''
      })));
    } catch { setResources([]); }
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.class_id || !form.teacher_id) return alert('Title, Class and Teacher are required.');

    setSaving(true);
    // Create standard FormData payload
    const fd = new FormData();
    fd.append('institutionId', user.institutionId);
    fd.append('title', form.title.trim());
    fd.append('description', form.description);
    fd.append('class_id', form.class_id);
    fd.append('subject_id', form.subject_id);
    fd.append('teacher_id', form.teacher_id === 'none' ? '' : form.teacher_id);
    fd.append('created_by', user.id);
    if (editing) fd.append('id', editing.id);
    
    // Append actual File objects directly to the payload
    const resMetadata = resources.map((r, i) => {
      if (r.file) {
        fd.append(`file_${i}`, r.file);
      }

      return {
        id: r.id,
        resource_type: r.resource_type,
        title: r.title.trim(),
        url: r.url,
        source: r.source,
        has_file: Boolean(r.file || r.has_file),
        scheduled_at: r.resource_type === 'live' && r.scheduled_at ? r.scheduled_at.replace('T', ' ') + ':00' : null
      };
    });
    fd.append('resources', JSON.stringify(resMetadata));
    try {
      // Do NOT set Content-Type header. The browser does this automatically for FormData.
      const res = await fetch(`${API_BASE_URL}/admin/labs`, {
        method: 'POST',
        body: fd
      });
      if (res.ok) {
        setModalOpen(false);
        load();
        // If we edited while inside the detail view, make it re-fetch so the
        // change shows straight away instead of only after going Back.
        setDetailRefresh(n => n + 1);
      } else {
        const d = await res.json();
        throw new Error(d.error || 'Save failed');
      }
    } catch (e) {
      alert(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (lab, e) => {
    if (e) e.stopPropagation();
    if (!window.confirm(`Delete lab "${lab.title}"?`)) return;
    try {
      const res = await fetch(`${API_BASE_URL}/admin/labs/${lab.id}`, { method: 'DELETE' });
      if (!res.ok) {
        // Surface the real server reason instead of a silent failure.
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || `Delete failed (HTTP ${res.status})`);
      }
      // If we were viewing this lab in the detail screen, go back to the list.
      if (viewingLab && viewingLab.id === lab.id) setViewingLab(null);
      load();
    } catch (err) {
      alert(err.message || 'Delete failed');
    }
  };

  // ---- CREATE / EDIT MODAL ----
  //  Kept as a node so it can render in BOTH the list view and the detail
  //  view. Previously the modal only lived in the list return, so clicking
  //  Edit inside a lab flipped modalOpen=true but nothing showed until you
  //  navigated Back (which re-rendered the list and revealed the modal).
  const modalNode = modalOpen ? (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-2xl shadow-xl relative max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-200">

        <div className="p-5 border-b border-zinc-100 flex justify-between items-center bg-zinc-50/50 rounded-t-lg shrink-0">
          <h2 className="text-lg font-semibold text-zinc-900 tracking-tight">
            {editing ? 'Edit Lab' : 'Create Digital Lab'}
          </h2>
          <button onClick={() => setModalOpen(false)} className="text-zinc-400 hover:text-zinc-700 transition-colors p-1.5 hover:bg-zinc-100 rounded-md">
            <X className="size-4" />
          </button>
        </div>
        <form onSubmit={handleSave} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-5 sm:p-6 overflow-y-auto custom-scrollbar space-y-6">

            <div className="space-y-1.5">
               <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Lab Title <span className="text-red-500">*</span></label>
               <input required value={form.title} onChange={e => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Optics - Reflection & Refraction" className="h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              <div className="space-y-1.5">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Class <span className="text-red-500">*</span></label>
                <div className="relative">
                  <select value={formClassMeta.className} onChange={e => pickFormClassName(e.target.value)}
                    className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 appearance-none shadow-sm cursor-pointer transition-colors" required>
                    <option value="" disabled>Select a class</option>
                    {classGroups.map(g => (
                      <option key={g.className} value={g.className}>{g.className}</option>
                    ))}
                  </select>
                  <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
              {/* Section — only when the chosen class has sections */}
              {formClassGroup?.hasSections && (
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Section <span className="text-red-500">*</span></label>
                  <div className="relative">
                    <select value={String(form.class_id)} onChange={e => setForm({ ...form, class_id: e.target.value, subject_id: '' })}
                      className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 appearance-none shadow-sm cursor-pointer transition-colors" required>
                      {formClassGroup.rows.map(r => (
                        <option key={r.id} value={r.id}>Section {r.section}</option>
                      ))}
                    </select>
                    <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Subject</label>
                <div className="relative">
                  <select value={form.subject_id}
                    onChange={e => {
                      const sid = e.target.value;
                      setForm(prev => {
                        const next = { ...prev, subject_id: sid };
                        if (prev.teacher_id && prev.teacher_id !== 'none' && sid && !(teacherSubjects?.[parseInt(prev.teacher_id, 10)] || []).includes(parseInt(sid, 10))) {
                          next.teacher_id = '';
                        }
                        return next;
                      });
                    }}
                    className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 appearance-none shadow-sm cursor-pointer transition-colors">
                    <option value="">{form.class_id ? 'Select a subject' : 'Select a class first'}</option>
                    {subjectsForClass.map(s => (
                      <option key={s.id} value={String(s.id)}>{s.name}</option>
                    ))}
                  </select>
                  <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Teacher <span className="text-red-500">*</span></label>
                <div className="relative">
                  <select value={form.teacher_id} onChange={e => setForm({ ...form, teacher_id: e.target.value })}
                    className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 appearance-none shadow-sm cursor-pointer transition-colors" required>
                    <option value="" disabled>Select Teacher</option>
                    <option value="none">No Teacher</option>
                    {teacherOptions.map(t => (
                      <option key={t.id} value={String(t.id)}>{t.name}</option>
                    ))}
                  </select>
                  <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
               <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Description</label>
               <textarea rows={3} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })}
                placeholder="What this lab covers..." className="w-full bg-white border border-zinc-200 rounded-md p-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm resize-none transition-colors" />
            </div>
            
            {/* Resources */}
            <div className="pt-4 border-t border-zinc-100">
              <div className="flex items-center justify-between mb-4">
                <label className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">Resources</label>
                <span className="text-[10px] font-semibold bg-primary/10 text-primary px-2 py-0.5 rounded uppercase tracking-wider ring-1 ring-inset ring-primary/20">{resources.length} Added</span>
              </div>
              <div className="space-y-4 mb-6">
                {resources.map((r, i) => {
                  const meta = resTypeMeta(r.resource_type);
                  const Icon = meta.icon;
                  return (
                    <div key={i} className="bg-zinc-50 border border-zinc-200 rounded-lg p-4 relative group">
                      <button type="button" onClick={() => setResources(p => p.filter((_, idx) => idx !== i))}
                        className="absolute top-3 right-3 p-1.5 text-zinc-400 hover:text-red-500 hover:bg-white rounded-md transition-colors shadow-sm ring-1 ring-inset ring-black/5">
                        <Trash2 className="size-3.5" />
                      </button>

                      <div className="flex items-center gap-2 mb-4">
                        <Icon className="size-4 text-zinc-600" />
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600">{meta.label}</span>
                      </div>

                      <div className="space-y-3">
                        <input value={r.title} required
                          onChange={e => setResources(p => p.map((rs, idx) => idx === i ? { ...rs, title: e.target.value } : rs))}
                          placeholder="Resource Title (e.g. Intro Video)"
                          className="h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors shadow-sm" />

                        {/* Toggle Upload or Link for Video/PDF */}
                        {(r.resource_type === 'video' || r.resource_type === 'pdf') && (
                           <div className="flex bg-zinc-200/50 p-1 rounded-md w-full sm:w-fit">
                              <button type="button"
                                onClick={() => setResources(p => p.map((rs, idx) => idx === i ? { ...rs, source: 'file', url: '' } : rs))}
                                className={`flex-1 sm:flex-none px-4 py-1.5 rounded text-[10px] font-semibold uppercase tracking-wider transition-all ${r.source === 'file' ? 'bg-white shadow-sm text-zinc-900 ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'}`}>
                                <UploadCloud className="size-3 mr-1.5 inline" /> Upload
                              </button>
                              <button type="button"
                                onClick={() => setResources(p => p.map((rs, idx) => idx === i ? { ...rs, source: 'url', file: null } : rs))}
                                className={`flex-1 sm:flex-none px-4 py-1.5 rounded text-[10px] font-semibold uppercase tracking-wider transition-all ${r.source === 'url' ? 'bg-white shadow-sm text-zinc-900 ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'}`}>
                                <ExternalLink className="size-3 mr-1.5 inline" /> URL
                              </button>
                           </div>
                        )}
                        {r.source === 'file' ? (
                           <div className="relative h-9 flex items-center justify-center border border-dashed border-primary/30 rounded-md bg-primary/5 hover:bg-primary/10 transition-colors cursor-pointer px-3">
                              <input type="file" accept={r.resource_type === 'pdf' ? '.pdf' : 'video/*'}
                                className="absolute inset-0 opacity-0 cursor-pointer"
                                onChange={e => setResources(p => p.map((rs, idx) => idx === i ? { ...rs, file: e.target.files[0] } : rs))} />
                              <UploadCloud className="size-4 text-primary mr-2" />
                              <span className="text-xs text-primary truncate font-medium">
                                {r.file ? r.file.name : (r.has_file ? 'Existing File Attached' : 'Choose File')}
                              </span>
                           </div>
                        ) : (
                          <input value={r.url || ''} required
                            onChange={e => setResources(p => p.map((rs, idx) => idx === i ? { ...rs, url: e.target.value } : rs))}
                            placeholder={r.resource_type === 'live' ? 'Meeting Link (Zoom/Meet)' : 'External URL'}
                            className="h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors shadow-sm" />
                        )}

                        {r.resource_type === 'live' && (
                          <div className="pt-1">
                            <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-1.5 block">Scheduled Time (Optional)</label>
                            <input type="datetime-local" value={r.scheduled_at}
                              onChange={e => setResources(p => p.map((rs, idx) => idx === i ? { ...rs, scheduled_at: e.target.value } : rs))}
                              className="h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors shadow-sm" />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-2">
                {RES_TYPES.map(rt => (
                  <button key={rt.value} type="button"
                    onClick={() => setResources(p => [...p, { resource_type: rt.value, title: '', url: '', source: 'url', file: null, scheduled_at: '' }])}
                    className="h-8 inline-flex items-center gap-1.5 bg-white ring-1 ring-inset ring-black/5 hover:bg-zinc-50 text-zinc-700 px-3 rounded-md text-xs font-semibold transition-colors shadow-sm">
                    <Plus className="size-3" /> <rt.icon className="size-3" /> {rt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="p-5 border-t border-zinc-100 flex justify-end gap-3 bg-zinc-50/50 rounded-b-lg shrink-0">
            <button type="button" onClick={() => setModalOpen(false)} disabled={saving}
              className="h-9 px-4 bg-white border border-zinc-200 text-zinc-700 rounded-md font-semibold text-xs hover:bg-zinc-50 transition-colors w-full sm:w-auto shadow-sm">
              Cancel
            </button>
            <button type="submit" disabled={saving}
              className="h-9 px-6 bg-primary hover:bg-primary/90 disabled:bg-zinc-300 disabled:text-zinc-500 text-white rounded-md font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors w-full sm:w-auto min-w-[120px]">
              {saving ? <Loader2 className="size-3.5 animate-spin shrink-0" /> : <Save className="size-3.5 shrink-0" />}
              {saving ? 'Saving...' : (editing ? 'Save Changes' : 'Create Lab')}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  // --- Sub-View Navigation ---
  //  The modal is rendered alongside the detail view so Edit works in place.
  if (viewingLab) {
    return (
      <>
        <LabDetailView
          lab={viewingLab}
          onBack={() => { setViewingLab(null); load(); }}
          canManage={canManage}
          onEdit={(l) => openEdit(l)}
          onDelete={(l) => handleDelete(l)}
          refreshToken={detailRefresh}
        />
        {modalNode}
      </>
    );
  }

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-4 sm:space-y-6 animate-in fade-in duration-300 flex flex-col flex-1 min-h-[calc(100vh-64px)]">

      {/* Header: title + guide */}
      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="flex flex-col shrink-0">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight flex items-center gap-2">
            <FlaskConical className="text-primary size-5" />
            Digital Labs
          </h1>
          <p className="text-sm text-zinc-500 mt-1 max-w-[56ch] font-medium">
            Post videos, links and live classes for your students.
          </p>
        </div>
        <LabsHelp canManage={canManage} />
      </header>

      {/* Controls row — under the heading, like the other screens */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 size-4" />
          <input value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search labs..."
            className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-9 pr-4 text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors placeholder:text-zinc-400" />
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-row gap-3 w-full sm:w-auto">
          <div className="relative w-full sm:w-40">
            <select value={classFilter} onChange={e => onClassFilterChange(e.target.value)}
              className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
              <option value="">All Classes</option>
              {classGroups.map(g => <option key={g.className} value={g.className}>{g.className}</option>)}
            </select>
            <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          {/* Section — only when the chosen class has sections */}
          {activeFilterGroup?.hasSections && (
            <div className="relative w-full sm:w-36">
              <select value={sectionFilter} onChange={e => onSectionFilterChange(e.target.value)}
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
              {subjectFilterOptions.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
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
          <div className="flex items-center gap-1 bg-zinc-100/80 p-1 rounded-md shrink-0">
            <button onClick={() => setView('card')} title="Card view"
              className={`size-7 flex items-center justify-center rounded transition-colors ${
                viewMode === 'card' ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
              }`}>
              <LayoutGrid className="size-4" />
            </button>
            <button onClick={() => setView('list')} title="List view"
              className={`size-7 flex items-center justify-center rounded transition-colors ${
                viewMode === 'list' ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
              }`}>
              <List className="size-4" />
            </button>
          </div>
          {canManage && (
            <button onClick={openCreate}
              className="h-9 px-4 bg-primary hover:bg-primary/90 text-white rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-colors flex-1 sm:flex-none shrink-0">
              <Plus className="size-3.5" /> Create Lab
            </button>
          )}
        </div>
      </div>

      <div className="flex-1">
        {loading ? (
          <div className="h-64 flex items-center justify-center">
            <Loader2 className="animate-spin size-8 text-primary" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center">
            <FlaskConical className="size-10 text-zinc-300 mb-3" />
            <p className="text-zinc-500 text-sm font-medium">{hasActiveFilter ? 'No labs match your filters.' : 'No digital labs yet.'}</p>
            {canManage && !hasActiveFilter && <p className="text-zinc-400 text-xs mt-1.5">Click "Create Lab" to begin.</p>}
          </div>
        ) : viewMode === 'card' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
            {filtered.map(lab => (
              <div
                key={lab.id}
                onClick={() => setViewingLab(lab)}
                className="group bg-white rounded-lg ring-1 ring-black/5 shadow-sm flex flex-col hover:ring-primary/30 hover:shadow-md transition-all cursor-pointer overflow-hidden p-4 sm:p-5"
              >
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="size-10 bg-primary/10 rounded-md flex items-center justify-center text-primary shrink-0 ring-1 ring-inset ring-primary/20">
                    <FlaskConical className="size-5" />
                  </div>
                  {canManage && (
                    <div className="flex gap-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <button onClick={(e) => openEdit(lab, e)}
                        className="size-7 bg-white hover:bg-zinc-50 text-zinc-600 hover:text-primary rounded-md shadow-sm ring-1 ring-inset ring-black/5 flex items-center justify-center transition-colors">
                        <Edit className="size-3.5" />
                      </button>
                      <button onClick={(e) => handleDelete(lab, e)}
                        className="size-7 bg-white hover:bg-red-50 text-zinc-600 hover:text-red-600 rounded-md shadow-sm ring-1 ring-inset ring-black/5 flex items-center justify-center transition-colors">
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <h3 className="font-semibold text-zinc-900 text-base leading-tight line-clamp-2 min-h-[2.5rem] group-hover:text-primary transition-colors">
                  {lab.title}
                </h3>

                <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mt-1.5 line-clamp-1">
                  {lab.class_group} {lab.subject_name ? `- ${lab.subject_name}` : ''}
                </p>
                {lab.teacher_name && (
                  <p className="text-[10px] text-zinc-400 mt-0.5 line-clamp-1"><span className="font-semibold text-zinc-500">Teacher:</span> {lab.teacher_name}</p>
                )}
                
                {/* Created / Updated audit line */}
                <div className="mt-2 space-y-0.5">
                  {lab.created_by_name && (
                    <div className="text-[10px] text-zinc-400 flex items-center gap-1 line-clamp-1">
                      <User className="size-3 shrink-0" /> {lab.created_by_name}
                      {lab.created_at && (
                        <><span className="text-zinc-300">|</span> {fmtIST(lab.created_at)}</>
                      )}
                    </div>
                  )}
                  {wasUpdated(lab) && (
                    <div className="text-[10px] text-zinc-400 flex items-center gap-1 line-clamp-1">
                      <PencilLine className="size-3 shrink-0" /> {lab.updated_by_name}
                      <span className="text-zinc-300">|</span> {fmtIST(lab.updated_at)}
                    </div>
                  )}
                </div>

                {lab.description && (
                  <p className="text-xs text-zinc-500 mt-3 line-clamp-3 leading-relaxed font-medium">
                    {lab.description}
                  </p>
                )}
                <div className="mt-auto pt-4 flex flex-col gap-3">
                   <div className="flex flex-wrap gap-1.5">
                      {lab.resource_count > 0 ? (
                        <span className="text-[10px] font-semibold bg-zinc-100 text-zinc-600 px-2 py-0.5 rounded uppercase tracking-wider ring-1 ring-inset ring-black/5">
                          {lab.resource_count} Resource{lab.resource_count !== 1 ? 's' : ''}
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium italic text-zinc-400">Empty Lab</span>
                      )}
                   </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead className="bg-zinc-50/80">
                <tr>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Lab</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Class / Subject</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Resources</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Created By</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filtered.map(lab => (
                  <tr key={lab.id} className="hover:bg-zinc-50/60 transition-colors group cursor-pointer" onClick={() => setViewingLab(lab)}>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="size-9 bg-primary/10 rounded-md flex items-center justify-center text-primary shrink-0 ring-1 ring-inset ring-primary/20">
                          <FlaskConical className="size-4" />
                        </div>
                        <div className="font-semibold text-zinc-900 text-sm break-words">{lab.title}</div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs font-medium text-zinc-600">
                      <div>{lab.class_group || '\u2014'}</div>
                      {lab.subject_name && <div className="text-[11px] text-zinc-400 mt-0.5">{lab.subject_name}</div>}
                      {lab.teacher_name && <div className="text-[11px] text-zinc-400 mt-0.5">Teacher: {lab.teacher_name}</div>}
                    </td>
                    <td className="px-5 py-4 text-xs font-medium text-zinc-500 whitespace-nowrap">
                      {lab.resource_count > 0 ? `${lab.resource_count} resource${lab.resource_count !== 1 ? 's' : ''}` : 'Empty'}
                    </td>
                    <td className="px-5 py-4 text-xs font-medium text-zinc-600 whitespace-nowrap">
                      <div>{lab.created_by_name || '\u2014'}</div>
                      {lab.created_at && <div className="text-[11px] text-zinc-400 mt-0.5">{fmtIST(lab.created_at)}</div>}
                    </td>
                    <td className="px-5 py-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2">
                        <button onClick={(e) => { e.stopPropagation(); setViewingLab(lab); }}
                          className="h-8 px-3 bg-primary hover:bg-primary/90 text-white rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors">
                          <ExternalLink className="size-3.5" /> Open
                        </button>
                        {canManage && (
                          <>
                            <button onClick={(e) => openEdit(lab, e)} title="Edit"
                              className="size-8 bg-white hover:bg-zinc-50 text-zinc-600 hover:text-primary rounded-md flex items-center justify-center transition-colors shadow-sm ring-1 ring-black/5">
                              <Edit className="size-3.5" />
                            </button>
                            <button onClick={(e) => handleDelete(lab, e)} title="Delete"
                              className="size-8 bg-white hover:bg-zinc-50 text-zinc-600 hover:text-red-600 rounded-md flex items-center justify-center transition-colors shadow-sm ring-1 ring-black/5">
                              <Trash2 className="size-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {modalNode}
    </div>
  );
}

// =====================================================================
//  ENLARGED DETAIL VIEW COMPONENT
// =====================================================================
function LabDetailView({ lab, onBack, canManage, onEdit, onDelete, refreshToken }) {
  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [meta, setMeta] = useState(lab);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/admin/labs/${lab.id}`);
        const data = await res.json();
        setResources(data.resources || []);
        setMeta(m => ({ ...m, ...data }));
      } catch { setResources([]); }
      setLoading(false);
    })();
  }, [lab.id, refreshToken]);

  const ordered = useMemo(() => {
    const rank = { live: 0, video: 1, pdf: 2, link: 3 };
    return [...resources].sort((a, b) => (rank[a.resource_type] ?? 9) - (rank[b.resource_type] ?? 9));
  }, [resources]);

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">

      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        {/* UPDATED BACK BUTTON: Removed box styling, added text hover */}
        <button onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors">
          <ArrowLeft className="size-4" /> Back to Digital Labs
        </button>
        <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
          <LabsHelp canManage={canManage} />
          {canManage && (
            <>
              <button onClick={() => onEdit(lab)}
                className="h-8 px-3 bg-white border border-zinc-200 text-zinc-700 hover:text-primary hover:bg-zinc-50 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm w-full sm:w-auto">
                <Edit className="size-3.5" /> Edit Lab
              </button>
              <button onClick={() => onDelete(lab)}
                className="h-8 px-3 bg-white border border-zinc-200 text-zinc-700 hover:text-red-600 hover:bg-red-50 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm w-full sm:w-auto">
                <Trash2 className="size-3.5" /> Delete Lab
              </button>
            </>
          )}
        </div>
      </div>
      
      <div className="bg-white rounded-lg ring-1 ring-black/5 p-5 sm:p-6 shadow-sm">
        <div className="flex items-start gap-4 mb-6">
          <div className="size-12 bg-primary/10 text-primary rounded-md flex items-center justify-center ring-1 ring-inset ring-primary/20 shrink-0">
            <FlaskConical className="size-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg sm:text-xl font-semibold text-zinc-900 tracking-tight leading-tight">{meta.title}</h1>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
              <span className="flex items-center gap-1.5 bg-zinc-100 px-2 py-1 rounded-md text-zinc-600">
                <BookOpen className="size-3.5" /> {meta.subject_name || 'General'}
              </span>
              {meta.teacher_name && (
                <span className="flex items-center gap-1.5 bg-zinc-100 px-2 py-1 rounded-md text-zinc-600">
                  <User className="size-3.5" /> {meta.teacher_name}
                </span>
              )}
              <span className="flex items-center gap-1.5 bg-zinc-100 px-2 py-1 rounded-md text-zinc-600">
                <User className="size-3.5" /> {meta.created_by_name || 'Teacher'}
                {meta.created_at && <span className="normal-case font-normal text-zinc-400">| {fmtIST(meta.created_at)}</span>}
              </span>
              {wasUpdated(meta) && (
                <span className="flex items-center gap-1.5 bg-zinc-100 px-2 py-1 rounded-md text-zinc-600">
                  <PencilLine className="size-3.5" /> {meta.updated_by_name}
                  <span className="normal-case font-normal text-zinc-400">| {fmtIST(meta.updated_at)}</span>
                </span>
              )}
              <span className="bg-primary/10 text-primary px-2 py-1 rounded-md ring-1 ring-inset ring-primary/20 font-semibold">
                {meta.class_group}
              </span>
            </div>
          </div>
        </div>

        {meta.description && (
          <div className="mt-5 bg-zinc-50/50 p-4 rounded-md border border-zinc-100">
            <p className="text-sm text-zinc-700 leading-relaxed whitespace-pre-wrap font-medium">{meta.description}</p>
          </div>
        )}
      </div>

      <div className="space-y-4">
        <h3 className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider pl-1">Lab Resources</h3>
        {loading ? (
          <div className="h-32 flex items-center justify-center"><Loader2 className="animate-spin text-primary size-6" /></div>
        ) : ordered.length === 0 ? (
          <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center">
            <p className="text-zinc-500 font-medium text-sm">No resources added to this lab yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ordered.map(r => {
              const meta = resTypeMeta(r.resource_type);
              const clickUrl = r.has_file ? `${API_BASE_URL}/admin/labs/resource/${r.id}` : r.url;
              return (
                <div key={r.id} className="bg-white ring-1 ring-black/5 rounded-md p-4 flex flex-col sm:flex-row sm:items-center justify-between hover:shadow-md transition-shadow group gap-4">
                  <div className="flex items-start sm:items-center gap-4 flex-1 min-w-0">
                    <div className={`size-10 rounded-md flex items-center justify-center shrink-0 ${meta.bg} ${meta.color} ring-1 ring-inset ring-black/5`}>
                      <meta.icon className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`text-[10px] font-semibold uppercase tracking-wider ${meta.color}`}>{meta.label}</span>
                        {r.resource_type === 'live' && r.scheduled_at && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-500 bg-zinc-100 px-1.5 py-0.5 rounded ring-1 ring-inset ring-black/5">
                             <Clock className="size-3" /> {fmtDateTime(r.scheduled_at)}
                          </span>
                        )}
                      </div>
                      <p className="font-semibold text-zinc-900 text-sm truncate">{r.title}</p>
                    </div>
                  </div>

                  {/* UNIFIED PRIMARY ACTION BUTTON.
                      File-backed resources open via an authed blob fetch (a plain
                      <a> would 401); external URLs open directly. */}
                  <a href={clickUrl} target="_blank" rel="noreferrer"
                    onClick={(e) => openLabResource(r, e)}
                    className="h-9 px-4 rounded-md flex items-center justify-center gap-1.5 text-xs font-semibold text-white transition-colors shadow-sm sm:ml-4 shrink-0 w-full sm:w-auto bg-primary hover:bg-primary/90">
                    {r.resource_type === 'video' ? 'Watch' : r.resource_type === 'live' ? 'Join' : 'Open'}
                    <ExternalLink className="size-3.5" />
                  </a>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// =====================================================================
//  LabsHelp - "How to use" guide (same theme as ReportsHelp).
//  Managers get the create/manage guide; read-only staff get the view one.
// =====================================================================
const GUIDES = {
  manage: {
    title: 'Digital Labs',
    steps: [
      ['1 - Create a lab', 'Create Lab opens the form - give it a title, a class (required) and optional subject and description, then attach resources.'],
      ['2 - Add resources', 'Each lab can hold Videos, PDF Documents, Web Links and Live Classes. For a video or PDF you can either Upload the file or paste a URL; a live class takes a meeting link and an optional scheduled time.'],
      ['3 - Open a lab', 'Click a lab card to see its details and every resource. On a resource, Watch / Open / Join opens it - uploaded PDFs and videos open securely for signed-in users.'],
      ['4 - Find labs', 'Search by title, class, subject or author, and narrow with the Class and Subject filters (subjects follow the chosen class).'],
      ['5 - Edit & delete', 'Hover a lab card, or use Edit Lab / Delete Lab inside a lab. Each card shows who created it and who last updated it.'],
    ],
    note: 'Uploaded files are stored in the school\'s library and served behind sign-in, so they won\'t open in a logged-out tab. External links (YouTube, web pages, meeting links) open directly.'
  },
  view: {
    title: 'Digital Labs',
    steps: [
      ['1 - Browse labs', 'Each card is a lab for a class, with its subject and a short description. Click one to open it.'],
      ['2 - Open resources', 'Inside a lab, Watch a video, Open a PDF or Web Link, or Join a live class. Live classes show their scheduled time.'],
      ['3 - Find labs', 'Search by title, class, subject or author, and use the Class and Subject filters to narrow the list.'],
    ],
    note: 'Uploaded PDFs and videos open securely for signed-in users. This is a read-only view - labs are created and edited by teachers.'
  }
};

function LabsHelp({ canManage = false, className = '' }) {
  const [open, setOpen] = useState(false);
  const content = canManage ? GUIDES.manage : GUIDES.view;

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