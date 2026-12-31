import React, { useState, useEffect, useCallback, useMemo } from "react";
import { API_BASE_URL, SERVER_URL } from "../../apiConfig";
import { useAuth } from "../../context/AuthContext";
import { usePermissions } from "../../Screens/PermissionsContext";
import {
  Folder, FolderOpen, Edit, Trash2, Download, ExternalLink, Plus,
  Search, X, FileText, Video, MonitorPlay, FileSpreadsheet, Link,
  Loader2, ChevronDown, BookOpen, Save, Eye, User, Clock,
  HelpCircle, ShieldCheck, Info, Paperclip, LayoutGrid, List
} from 'lucide-react';

// Render a UTC timestamp (Railway stores UTC) as IST for display.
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

// Updated aesthetics to support smaller icons and crisp ring borders for the new layout
const getCardAesthetics = (type) => {
  switch(type) {
    case "Video Lecture": return { bg: "bg-rose-50 text-rose-600 ring-rose-600/20", icon: <Video className="size-5" /> };
    case "Presentation": return { bg: "bg-amber-50 text-amber-600 ring-amber-600/20", icon: <MonitorPlay className="size-5" /> };
    case "Link": return { bg: "bg-sky-50 text-sky-600 ring-sky-600/20", icon: <Link className="size-5" /> };
    case "Worksheet": return { bg: "bg-emerald-50 text-emerald-600 ring-emerald-600/20", icon: <FileSpreadsheet className="size-5" /> };
    default: return { bg: "bg-indigo-50 text-indigo-600 ring-indigo-600/20", icon: <FileText className="size-5" /> };
  }
};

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

// =====================================================================
//  File helpers - shared by the card and the detail modal.
//
//  A material can carry a file, an external link, or BOTH, so the card
//  only opens the detail view and every action lives inside it.
// =====================================================================
const isDataUrl = (p) => !!p && String(p).startsWith('data:');

const dataMime = (p) => {
  const m = /^data:([^;,]+)/i.exec(String(p || ''));
  return m ? m[1].toLowerCase() : '';
};

// What kind of file is this? Drives whether a browser preview is possible.
const fileKind = (filePath) => {
  const p = String(filePath || '');
  if (!p) return 'none';
  if (isDataUrl(p)) {
    const mime = dataMime(p);
    if (mime === 'application/pdf') return 'pdf';
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    if (mime.startsWith('text/')) return 'text';
    if (/word|excel|spreadsheet|presentation|powerpoint|officedocument|msword|ms-excel|ms-powerpoint|opendocument/.test(mime)) return 'office';
    return 'other';
  }
  if (/\.pdf(\?|$)/i.test(p)) return 'pdf';
  if (/\.(png|jpe?g|gif|webp|bmp|svg)(\?|$)/i.test(p)) return 'image';
  if (/\.(mp4|webm|ogg|mov|m4v)(\?|$)/i.test(p)) return 'video';
  if (/\.(mp3|wav|m4a|aac)(\?|$)/i.test(p)) return 'audio';
  if (/\.(docx?|xlsx?|pptx?|odt|ods|odp)(\?|$)/i.test(p)) return 'office';
  if (/\.(txt|csv|md|json)(\?|$)/i.test(p)) return 'text';
  return 'other';
};

// data = a base64 data URL OR a server path string.
const urlOf = (data) => isDataUrl(data) ? data : `${SERVER_URL.replace('/api', '')}${data}`;

// Absolute URL, so an online Office viewer has something it can fetch.
const absoluteUrl = (u) => {
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (typeof window === 'undefined') return u;
  return `${window.location.origin}${u.startsWith('/') ? '' : '/'}${u}`;
};

// The Microsoft / Google viewers fetch the file from the internet, so a
// localhost or private-network address can never work.
const isReachableOnline = (u) =>
  /^https?:\/\//i.test(u) &&
  !/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/i.test(u) &&
  !/^https?:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(u);

// Office files can only be previewed when they sit on a public URL.
const canPreviewPath = (data) => {
  const kind = fileKind(data);
  if (kind === 'none') return false;
  if (kind === 'office') return !isDataUrl(data) && isReachableOnline(absoluteUrl(urlOf(data)));
  return kind !== 'other';
};

// Normalise a material to an array of { name, data } files (handles the
// legacy single file_path too).
const materialFiles = (item) => {
  const arr = Array.isArray(item.files) ? item.files : [];
  const out = arr.filter(f => f && f.data).map(f => ({ name: f.name || item.title || 'file', data: f.data }));
  if (out.length) return out;
  if (item.file_path) return [{ name: item.title || 'file', data: item.file_path }];
  return [];
};

const downloadOneFile = (name, data) => {
  const url = urlOf(data);
  if (isDataUrl(data)) {
    fetch(url)
      .then(res => res.blob())
      .then(blob => {
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.setAttribute('download', name || 'download');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);
      })
      .catch(() => alert('Failed to prepare file for download.'));
  } else {
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', name || 'download');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
};

const viewOneFile = (name, data) => {
  const kind = fileKind(data);
  const raw = urlOf(data);

  if (kind === 'office') {
    const abs = absoluteUrl(raw);
    if (!isDataUrl(data) && isReachableOnline(abs)) {
      window.open(`https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(abs)}`, '_blank');
      return;
    }
    downloadOneFile(name, data);
    return;
  }

  if (isDataUrl(data)) {
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.body.innerHTML = '<div style="font-family: sans-serif; padding: 20px; text-align: center;">Loading document...</div>';
    fetch(raw)
      .then(res => res.blob())
      .then(blob => { win.location.href = URL.createObjectURL(blob); })
      .catch(() => {
        win.document.body.innerHTML = '<div style="font-family: sans-serif; padding: 20px; color: red; text-align: center;">Failed to load document.</div>';
      });
    return;
  }

  window.open(absoluteUrl(raw), '_blank');
};

export default function TeacherAdminMaterialsScreen() {
  const { user } = useAuth();

  const { can, isAllAccess } = usePermissions();
  const canEdit = can('StudyMaterials', 'edit');
  const canDelete = can('StudyMaterials', 'delete');
  const isAdmin = isAllAccess;
  const [query, setQuery] = useState("");
  const [materials, setMaterials] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState(null);
  const [viewingMaterial, setViewingMaterial] = useState(null);

  // Card is the default layout; the choice is remembered per browser.
  const [viewMode, setViewMode] = useState(() => {
    try { return localStorage.getItem('smartedz:smView') || 'card'; } catch (_) { return 'card'; }
  });
  const setView = (m) => { setViewMode(m); try { localStorage.setItem('smartedz:smView', m); } catch (_) {} };
  
  // List filters (client-side, over the already-loaded materials). '' = All.
  // Pattern B: classFilter holds a class NAME, sectionFilter a class_id.
  const [classFilter, setClassFilter] = useState("");     // class name ('' = all classes)
  const [sectionFilter, setSectionFilter] = useState(""); // class_id   ('' = all sections)
  const [subjectFilter, setSubjectFilter] = useState("");
  const [teacherFilter, setTeacherFilter] = useState("");

  const [dbClasses, setDbClasses] = useState([]);
  const [dbSubjects, setDbSubjects] = useState([]);
  const [dbTeachers, setDbTeachers] = useState([]);
  const [teacherSubjects, setTeacherSubjects] = useState({});

  const fetchMaterialsAndData = useCallback(async () => {
    if (!user?.id || !user?.institutionId) return;
    setIsLoading(true);
    try {
      const matRes = await fetch(`${API_BASE_URL}/admin/study-materials/${user.institutionId}?userId=${user.id}`);
      const matData = await matRes.json();
      setMaterials(Array.isArray(matData) ? matData : []);
      const dbRes = await fetch(`${API_BASE_URL}/admin/data/${user.institutionId}`);
      const dbData = await dbRes.json();
      setDbClasses(dbData.classes || []);
      setDbSubjects(dbData.subjects || []);
      setDbTeachers((dbData.users || []).filter(u => (u.role || '').toLowerCase().includes('teacher')));
      try {
        const tsRes = await fetch(`${API_BASE_URL}/admin/study-materials/teacher-subjects/${user.institutionId}`);
        const tsData = await tsRes.json();
        setTeacherSubjects(tsData && typeof tsData === 'object' && !Array.isArray(tsData) ? tsData : {});
      } catch (_) { setTeacherSubjects({}); }
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => { fetchMaterialsAndData(); }, [fetchMaterialsAndData]);

  const openModal = (material = null) => {
    setEditingMaterial(material);
    setIsModalVisible(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this study material?")) return;
    try {
      await fetch(`${API_BASE_URL}/admin/study-materials/${id}`, { method: 'DELETE' });
      setMaterials((prev) => prev.filter((m) => m.id !== id));
      setViewingMaterial(prev => (prev && prev.id === id ? null : prev));
    } catch (error) { alert("Failed to delete."); }
  };

  const classLabel = (c) => `${c.className}${c.section ? ' - ' + c.section : ''}`;

  // ---- Pattern B (class, then section) for the list filter ------------
  const classGroups = useMemo(() => groupClassRows(dbClasses), [dbClasses]);
  const activeFilterGroup = useMemo(
    () => classGroups.find(g => g.className === classFilter) || null,
    [classGroups, classFilter]
  );
  const pickClassFilter = (name) => { setClassFilter(name); setSectionFilter(""); };

  const filteredMaterials = useMemo(() => {
    let list = materials;
    if (classFilter) {
      const g = classGroups.find(x => x.className === classFilter);
      const ids = g ? g.rows.map(r => String(r.id)) : [];
      if (sectionFilter) list = list.filter(m => String(m.class_id) === String(sectionFilter));
      else               list = list.filter(m => ids.includes(String(m.class_id)));
    }
    if (subjectFilter) list = list.filter(m => String(m.subject_id) === String(subjectFilter));
    if (teacherFilter) list = list.filter(m => String(m.teacher_id) === String(teacherFilter));
    const q = query.toLowerCase().trim();
    if (q) {
      list = list.filter(m =>
        (m.title && m.title.toLowerCase().includes(q)) ||
        (m.subject_name && m.subject_name.toLowerCase().includes(q)) ||
        (m.className && m.className.toLowerCase().includes(q)) ||
        (m.uploaded_by_name && m.uploaded_by_name.toLowerCase().includes(q))
      );
    }
    return list;
  }, [materials, query, classFilter, sectionFilter, subjectFilter, teacherFilter, classGroups]);

  const hasActiveFilter = Boolean(query.trim() || classFilter || sectionFilter || subjectFilter || teacherFilter);

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-4 sm:space-y-6 animate-in fade-in duration-300 flex flex-col flex-1 min-h-[calc(100vh-64px)]">

      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-2 sm:mb-0">
        <div className="flex flex-col">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight flex items-center gap-2">
            <BookOpen className="text-primary size-5" />
            Study Materials
          </h1>
          <p className="text-sm text-zinc-500 mt-1 max-w-[56ch]">Manage and share educational resources.</p>
        </div>
        <MaterialsHelp canEdit={canEdit || isAdmin} />
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-52 sm:shrink-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 size-4" />
          <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search materials..."
            className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-9 pr-4 text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors placeholder:text-zinc-400" />
        </div>
        {/* Class + Section + Subject + Teacher filters — on desktop they flex and
            share the middle space (and shrink evenly) so the whole bar stays on a
            single line and adapts to the screen, even once the Section dropdown
            appears. On mobile they keep the 2-column grid. */}
        <div className="grid grid-cols-2 sm:flex sm:flex-1 sm:flex-nowrap gap-3 w-full sm:w-auto sm:min-w-0">
          <div className="relative w-full sm:flex-1 sm:min-w-0">
            <select value={classFilter} onChange={e => pickClassFilter(e.target.value)}
              className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
              <option value="">All Classes</option>
              {classGroups.map(g => <option key={g.className} value={g.className}>{g.className}</option>)}
            </select>
            <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          {/* Section — only when the chosen class has sections */}
          {activeFilterGroup?.hasSections && (
            <div className="relative w-full sm:flex-1 sm:min-w-0">
              <select value={sectionFilter} onChange={e => setSectionFilter(e.target.value)}
                className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
                <option value="">All Sections</option>
                {activeFilterGroup.rows.map(r => <option key={r.id} value={String(r.id)}>Section {r.section}</option>)}
              </select>
              <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          )}
          <div className="relative w-full sm:flex-1 sm:min-w-0">
            <select value={subjectFilter} onChange={e => setSubjectFilter(e.target.value)}
              className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
              <option value="">All Subjects</option>
              {dbSubjects.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
            </select>
            <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          <div className="relative w-full sm:flex-1 sm:min-w-0">
            <select value={teacherFilter} onChange={e => setTeacherFilter(e.target.value)}
              className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
              <option value="">All Teachers</option>
              {(dbTeachers || []).map(t => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
            </select>
            <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto sm:shrink-0">
          {/* Card / List view toggle — card is the default */}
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
          {(canEdit || isAdmin) && (
            <button onClick={() => openModal()} className="h-9 px-4 bg-primary hover:bg-primary/90 text-white rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-colors flex-1 sm:flex-none shrink-0">
              <Plus className="size-3.5" /> Add Material
            </button>
          )}
        </div>
      </div>

      <div className="flex-1">
        {isLoading ? (
          <div className="h-64 flex items-center justify-center">
            <Loader2 className="animate-spin size-8 text-primary" />
          </div>
        ) : filteredMaterials.length === 0 ? (
          <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center">
            <Folder className="size-10 text-zinc-300 mb-3" />
            <p className="text-zinc-500 text-sm font-medium">{hasActiveFilter ? 'No materials match your filters.' : 'No materials uploaded yet.'}</p>
          </div>
        ) : viewMode === 'card' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
            {filteredMaterials.map((item) => {
              const aesthetics = getCardAesthetics(item.material_type);
              const fileCount = materialFiles(item).length;
              const hasLink = !!item.external_link;

              return (
                <div key={item.id} className="group bg-white rounded-lg ring-1 ring-black/5 shadow-sm flex flex-col hover:ring-primary/30 hover:shadow-md transition-all overflow-hidden relative">

                  {/* Floating Action Buttons */}
                  <div className="absolute top-4 right-4 flex gap-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-10">
                    {(canEdit || isAdmin) && (
                      <button onClick={() => openModal(item)} className="size-7 bg-white hover:bg-zinc-50 text-zinc-500 hover:text-primary rounded-md shadow-sm ring-1 ring-black/5 flex items-center justify-center transition-colors" title="Edit">
                        <Edit className="size-3.5"/>
                      </button>
                    )}
                    {(canDelete || isAdmin) && (
                      <button onClick={() => handleDelete(item.id)} className="size-7 bg-white hover:bg-zinc-50 text-zinc-500 hover:text-red-600 rounded-md shadow-sm ring-1 ring-black/5 flex items-center justify-center transition-colors" title="Delete">
                        <Trash2 className="size-3.5"/>
                      </button>
                    )}
                  </div>

                  <div className="p-4 sm:p-5 flex flex-col flex-grow">
                    {/* Header: Icon + Title inline */}
                    <div className="flex items-start gap-3 mb-3 pr-16">
                      <div className={`size-10 rounded-lg flex items-center justify-center shrink-0 ring-1 ring-inset ${aesthetics.bg}`}>
                        {aesthetics.icon}
                      </div>
                      <div className="flex flex-col min-w-0 pt-0.5">
                        <h3 className="font-semibold text-zinc-900 text-[15px] leading-tight line-clamp-2">{item.title}</h3>
                        <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mt-1">
                          {item.material_type}
                        </span>
                      </div>
                    </div>

                    {/* Uploaded-by + date/time (IST) */}
                    {(item.uploaded_by_name || item.created_at) && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400 mb-3">
                        {item.uploaded_by_name && (
                          <span className="inline-flex items-center gap-1">
                            <User className="size-3 shrink-0" /> {item.uploaded_by_name}
                          </span>
                        )}
                        {item.created_at && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3 shrink-0" /> {fmtIST(item.created_at)}
                          </span>
                        )}
                      </div>
                    )}

                    {item.teacher_name && (
                      <div className="text-[11px] text-zinc-500 mb-3 break-words">
                        <span className="font-semibold text-zinc-600">Teacher:</span> {item.teacher_name}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5 mb-3">
                      <span className="text-[10px] font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-600 px-2 py-1 rounded">
                        {item.className} {item.section}
                      </span>
                      {item.subject_name && (
                        <span className="text-[10px] font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-600 px-2 py-1 rounded">
                          {item.subject_name}
                        </span>
                      )}
                    </div>

                    {item.description && <p className="text-xs text-zinc-500 line-clamp-2 mb-4 leading-relaxed">{item.description}</p>}

                    {/* One Open button - everything this material carries is
                        listed inside, so a file AND a link both show up. */}
                    <div className="mt-auto pt-4 border-t border-zinc-100 space-y-2">
                      <button onClick={() => setViewingMaterial(item)}
                        className="w-full h-9 bg-primary hover:bg-primary/90 text-white font-semibold text-xs rounded-md flex justify-center items-center gap-1.5 shadow-sm transition-colors">
                        <FolderOpen className="size-3.5" /> Open
                      </button>
                      <p className="text-[10px] font-medium text-zinc-400 text-center">
                        {fileCount > 0 && hasLink ? `${fileCount} file${fileCount > 1 ? 's' : ''} + link`
                          : fileCount > 0 ? `${fileCount} file${fileCount > 1 ? 's' : ''} attached`
                          : hasLink ? 'Link attached'
                          : 'Details only'}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead className="bg-zinc-50/80">
                <tr>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Material</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Type</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Class / Subject</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Uploaded By</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Attached</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filteredMaterials.map((item) => {
                  const aesthetics = getCardAesthetics(item.material_type);
                  const fileCount = materialFiles(item).length;
                  const hasLink = !!item.external_link;
                  return (
                    <tr key={item.id} className="hover:bg-zinc-50/60 transition-colors group">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className={`size-9 rounded-lg flex items-center justify-center shrink-0 ring-1 ring-inset ${aesthetics.bg}`}>
                            {aesthetics.icon}
                          </div>
                          <div className="font-semibold text-zinc-900 text-sm break-words">{item.title}</div>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-xs font-medium text-zinc-600 whitespace-nowrap">{item.material_type}</td>
                      <td className="px-5 py-4 text-xs font-medium text-zinc-600">
                        <div>{item.className}{item.section ? ` ${item.section}` : ''}</div>
                        {item.subject_name && <div className="text-[11px] text-zinc-400 mt-0.5">{item.subject_name}</div>}
                        {item.teacher_name && <div className="text-[11px] text-zinc-400 mt-0.5">Teacher: {item.teacher_name}</div>}
                      </td>
                      <td className="px-5 py-4 text-xs font-medium text-zinc-600 whitespace-nowrap">
                        <div>{item.uploaded_by_name || '\u2014'}</div>
                        {item.created_at && <div className="text-[11px] text-zinc-400 mt-0.5">{fmtIST(item.created_at)}</div>}
                      </td>
                      <td className="px-5 py-4 text-xs font-medium text-zinc-500 whitespace-nowrap">
                        {(() => {
                          if (fileCount > 0 && hasLink) return `${fileCount} file${fileCount > 1 ? 's' : ''} + link`;
                          if (fileCount > 0) return `${fileCount} file${fileCount > 1 ? 's' : ''}`;
                          if (hasLink) return 'Link';
                          return '\u2014';
                        })()}
                      </td>
                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2">
                          <button onClick={() => setViewingMaterial(item)}
                            className="h-8 px-3 bg-primary hover:bg-primary/90 text-white rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors">
                            <FolderOpen className="size-3.5" /> Open
                          </button>
                          {(canEdit || isAdmin) && (
                            <button onClick={() => openModal(item)} title="Edit"
                              className="size-8 bg-white hover:bg-zinc-50 text-zinc-600 hover:text-primary rounded-md flex items-center justify-center transition-colors shadow-sm ring-1 ring-black/5">
                              <Edit className="size-3.5" />
                            </button>
                          )}
                          {(canDelete || isAdmin) && (
                            <button onClick={() => handleDelete(item.id)} title="Delete"
                              className="size-8 bg-white hover:bg-zinc-50 text-zinc-600 hover:text-red-600 rounded-md flex items-center justify-center transition-colors shadow-sm ring-1 ring-black/5">
                              <Trash2 className="size-3.5" />
                            </button>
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

      {viewingMaterial && (
        <MaterialViewerModal item={viewingMaterial} onClose={() => setViewingMaterial(null)} />
      )}

      {isModalVisible && (
        <MaterialFormModal
          material={editingMaterial}
          onClose={() => setIsModalVisible(false)}
          onSave={fetchMaterialsAndData}
          dbClasses={dbClasses}
          dbSubjects={dbSubjects}
          dbTeachers={dbTeachers}
          teacherSubjects={teacherSubjects}
        />
      )}
    </div>
  );
}

// =====================================================================
//  MaterialViewerModal - the "Open" view.
//  Shows the full details (no clamped description) and every action the
//  material actually has: View, Download, Open Link.
// =====================================================================
function MaterialViewerModal({ item, onClose }) {
  const aesthetics = getCardAesthetics(item.material_type);
  const files = materialFiles(item);
  const hasLink = !!item.external_link;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/50 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-lg max-h-[90vh] overflow-y-auto custom-scrollbar shadow-xl animate-in fade-in zoom-in-95 duration-200"
        onClick={e => e.stopPropagation()}>

        <div className="p-5 border-b border-zinc-100 flex items-start justify-between gap-3 bg-zinc-50/50 rounded-t-lg sticky top-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className={`size-10 rounded-lg flex items-center justify-center shrink-0 ring-1 ring-inset ${aesthetics.bg}`}>
              {aesthetics.icon}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-zinc-900 leading-tight">{item.title}</h2>
              <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">{item.material_type}</span>
            </div>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700 transition-colors p-1.5 hover:bg-zinc-100 rounded-md shrink-0">
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {(item.uploaded_by_name || item.created_at) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
              {item.uploaded_by_name && (
                <span className="inline-flex items-center gap-1"><User className="size-3 shrink-0" /> {item.uploaded_by_name}</span>
              )}
              {item.created_at && (
                <span className="inline-flex items-center gap-1"><Clock className="size-3 shrink-0" /> {fmtIST(item.created_at)}</span>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {(item.className || item.section) && (
              <span className="text-[10px] font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-600 px-2 py-1 rounded">
                {item.className} {item.section}
              </span>
            )}
            {item.subject_name && (
              <span className="text-[10px] font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-600 px-2 py-1 rounded">
                {item.subject_name}
              </span>
            )}
          </div>

          {item.teacher_name && (
            <div className="text-[11px] text-zinc-500">
              <span className="font-semibold text-zinc-600">Teacher:</span> {item.teacher_name}
            </div>
          )}

          {item.description && (
            <div>
              <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-1.5">Description</p>
              <p className="text-sm text-zinc-700 leading-relaxed whitespace-pre-wrap">{item.description}</p>
            </div>
          )}

          <div className="border-t border-zinc-100 pt-4 space-y-3">
            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Open this material</p>

            {files.length === 0 && !hasLink && (
              <p className="text-xs text-zinc-400 italic">No file or link was attached to this material.</p>
            )}

            {files.map((f, i) => {
              const canPrev = canPreviewPath(f.data);
              const office = fileKind(f.data) === 'office';
              return (
                <div key={i} className="rounded-md ring-1 ring-inset ring-zinc-200 bg-white p-2.5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-zinc-700 min-w-0">
                    <FileText className="size-3.5 text-primary shrink-0" />
                    <span className="truncate">{f.name}</span>
                  </div>
                  <div className="flex gap-2">
                    {canPrev && (
                      <button onClick={() => viewOneFile(f.name, f.data)}
                        className="flex-1 h-9 bg-white hover:bg-zinc-50 text-zinc-700 font-semibold text-xs rounded-md flex justify-center items-center gap-1.5 ring-1 ring-inset ring-zinc-200 shadow-sm transition-colors">
                        <Eye className="size-3.5" /> View
                      </button>
                    )}
                    <button onClick={() => downloadOneFile(f.name, f.data)}
                      className="flex-1 h-9 bg-primary hover:bg-primary/90 text-white font-semibold text-xs rounded-md flex justify-center items-center gap-1.5 shadow-sm transition-colors">
                      <Download className="size-3.5" /> Download
                    </button>
                  </div>
                  {office && !canPrev && (
                    <p className="text-[10px] text-zinc-400 leading-relaxed">Word, PowerPoint and Excel download and open in Office on your device.</p>
                  )}
                </div>
              );
            })}

            {hasLink && (
              <button onClick={() => window.open(item.external_link, '_blank', 'noopener')}
                className="w-full h-10 bg-white hover:bg-zinc-50 text-sky-700 font-semibold text-xs rounded-md flex justify-center items-center gap-1.5 ring-1 ring-inset ring-sky-200 shadow-sm transition-colors">
                <ExternalLink className="size-3.5" /> Open link
              </button>
            )}

            {hasLink && (
              <p className="text-[10px] text-zinc-400 break-all px-1">{item.external_link}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------
// Subcomponents
// -----------------------------------------------------------------
const MaterialFormModal = ({ material, onClose, onSave, dbClasses, dbSubjects, dbTeachers, teacherSubjects }) => {
  const { user } = useAuth();
  const isEditMode = !!material;
  const [formData, setFormData] = useState({
    title: isEditMode ? material.title : "",
    description: isEditMode ? material.description : "",
    subject_id: isEditMode ? material.subject_id || "" : "",
    class_id: isEditMode ? material.class_id : "",
    teacher_id: isEditMode ? (material.teacher_id ? String(material.teacher_id) : 'none') : "",
    material_type: isEditMode ? material.material_type : "Notes",
    external_link: isEditMode ? material.external_link || "" : ""
  });

  const [files, setFiles] = useState(() => {
    if (!isEditMode) return [];
    if (Array.isArray(material.files) && material.files.length) {
      return material.files.filter(f => f && f.data).map(f => ({ name: f.name || material.title || 'file', data: f.data }));
    }
    if (material.file_path) return [{ name: material.title || 'file', data: material.file_path }];
    return [];
  });
  const [isSaving, setIsSaving] = useState(false);

  // Teachers narrowed to the chosen subject — same rule as the Timetable:
  // a teacher is offered only if that subject is in their teaching
  // assignments. No subject picked yet -> show all teachers. An already-
  // assigned teacher stays in the list even if they no longer match (edit).
  // ---- Pattern B (class, then section) for the form ------------------
  // formData.class_id still holds a single class_id.
  const classGroups = useMemo(() => groupClassRows(dbClasses), [dbClasses]);
  const activeClassMeta = useMemo(() => {
    const c = (dbClasses || []).find(x => String(x.id) === String(formData.class_id));
    return c ? { className: c.className, section: c.section || '' } : { className: '', section: '' };
  }, [dbClasses, formData.class_id]);
  const activeGroup = useMemo(
    () => classGroups.find(g => g.className === activeClassMeta.className) || null,
    [classGroups, activeClassMeta]
  );
  const pickClassName = (name) => {
    const g = classGroups.find(x => x.className === name);
    setFormData(prev => ({ ...prev, class_id: g ? String(g.rows[0].id) : '' }));
  };

  const teacherOptions = useMemo(() => {
    const base = dbTeachers || [];
    const sid = parseInt(formData.subject_id, 10);
    let list = !formData.subject_id ? base : base.filter(t => (teacherSubjects?.[t.id] || []).includes(sid));
    if (formData.teacher_id && formData.teacher_id !== 'none' && !list.some(t => String(t.id) === String(formData.teacher_id))) {
      const assigned = base.find(t => String(t.id) === String(formData.teacher_id));
      if (assigned) list = [assigned, ...list];
    }
    return list;
  }, [dbTeachers, teacherSubjects, formData.subject_id, formData.teacher_id]);

  // True when a subject is chosen but no teacher is mapped to it.
  const noTeacherForSubject = useMemo(() => {
    if (!formData.subject_id) return false;
    const sid = parseInt(formData.subject_id, 10);
    return !(dbTeachers || []).some(t => (teacherSubjects?.[t.id] || []).includes(sid));
  }, [dbTeachers, teacherSubjects, formData.subject_id]);

  const handleAddFiles = async (e) => {
    const picked = Array.from(e.target.files || []);
    const MAX_SIZE = 10 * 1024 * 1024;
    for (const f of picked) {
      if (f.size > MAX_SIZE) { alert(`"${f.name}" is larger than 10MB and was skipped.`); continue; }
      try {
        const data = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onloadend = () => resolve(r.result);
          r.onerror = reject;
          r.readAsDataURL(f);
        });
        setFiles(prev => [...prev, { name: f.name, data }]);
      } catch (_) { alert(`Could not read "${f.name}".`); }
    }
    e.target.value = '';
  };
  const removeFile = (i) => setFiles(prev => prev.filter((_, idx) => idx !== i));

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.title || !formData.class_id || !formData.subject_id || !formData.teacher_id) return alert("Title, Class, Subject and Teacher are required.");
    setIsSaving(true);
    try {
        const url = isEditMode ? `${API_BASE_URL}/admin/study-materials/${material.id}` : `${API_BASE_URL}/admin/study-materials`;
        const res = await fetch(url, {
            method: isEditMode ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                institutionId: user.institutionId,
                uploaded_by: user.id,
                ...formData,
                teacher_id: formData.teacher_id === 'none' ? '' : formData.teacher_id,
                files
            })
        });
        if (!res.ok) throw new Error('Save failed');
        onSave();
        onClose();
    } catch (error) {
        alert("Save failed.");
    } finally {
        setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-2xl shadow-xl relative max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-200">

        <div className="p-5 border-b border-zinc-100 flex justify-between items-center bg-zinc-50/50 rounded-t-lg shrink-0">
          <h2 className="text-lg font-semibold text-zinc-900">{isEditMode ? "Edit Material" : "Add Material"}</h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700 transition-colors p-1.5 hover:bg-zinc-100 rounded-md">
            <X className="size-4" />
          </button>
        </div>
        
        <form onSubmit={handleSave} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-5 sm:p-6 overflow-y-auto custom-scrollbar space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="md:col-span-2">
                <Field label="Title" value={formData.title} onChange={v => setFormData({...formData, title: v})} required />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">Class <span className="text-red-500">*</span></label>
                <div className="relative">
                  <select value={activeClassMeta.className} onChange={e => pickClassName(e.target.value)} className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors" required>
                    <option value="" disabled>Select Class</option>
                    {classGroups.map(g => (
                      <option key={g.className} value={g.className}>{g.className}</option>
                    ))}
                  </select>
                  <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* Section — only when the chosen class has sections */}
              {activeGroup?.hasSections && (
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">Section <span className="text-red-500">*</span></label>
                  <div className="relative">
                    <select value={String(formData.class_id)} onChange={e => setFormData({...formData, class_id: e.target.value})} className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors" required>
                      {activeGroup.rows.map(r => (
                        <option key={r.id} value={r.id}>Section {r.section}</option>
                      ))}
                    </select>
                    <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">Subject <span className="text-red-500">*</span></label>
                <div className="relative">
                  <select value={formData.subject_id}
                    onChange={e => {
                      const sid = e.target.value;
                      setFormData(prev => {
                        const next = { ...prev, subject_id: sid };
                        if (prev.teacher_id && prev.teacher_id !== 'none' && sid && !(teacherSubjects?.[parseInt(prev.teacher_id, 10)] || []).includes(parseInt(sid, 10))) {
                          next.teacher_id = '';   // chosen teacher doesn't teach the new subject
                        }
                        return next;
                      });
                    }}
                    className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors" required>
                    <option value="" disabled>Select Subject</option>
                    {dbSubjects.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">Teacher <span className="text-red-500">*</span></label>
                <div className="relative">
                  <select value={formData.teacher_id} onChange={e => setFormData({...formData, teacher_id: e.target.value})} className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors" required>
                    <option value="" disabled>Select Teacher</option>
                    <option value="none">No Teacher</option>
                    {teacherOptions.map(t => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                  <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                {noTeacherForSubject && (
                  <p className="text-[10px] text-amber-600 leading-relaxed">No teacher is assigned to this subject yet. Assign it on the teacher's profile, or leave as No Teacher.</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">Type <span className="text-red-500">*</span></label>
                <div className="relative">
                  <select value={formData.material_type} onChange={e => setFormData({...formData, material_type: e.target.value})} className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
                    {["Notes", "Presentation", "Video Lecture", "Worksheet", "Link", "Other"].map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                  <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div className="space-y-1.5">
                <Field label="External Link" type="url" value={formData.external_link} onChange={v => setFormData({...formData, external_link: v})} placeholder="https://..." />
              </div>

              <div className="md:col-span-2 space-y-1.5">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Files (Max 10MB each)</label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <label className="cursor-pointer h-9 inline-flex items-center justify-center gap-1.5 bg-white border border-zinc-200 hover:bg-zinc-50 text-zinc-700 px-3 rounded-md text-xs font-semibold transition-colors shadow-sm w-full sm:w-auto shrink-0">
                    <Paperclip className="size-3.5" /> Attach Files
                    <input type="file" multiple onChange={handleAddFiles} className="hidden" />
                  </label>
                  <span className="text-[11px] font-medium text-zinc-400">Add one or more — up to 10MB each.</span>
                </div>
                {files.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {files.map((f, i) => (
                      <div key={i} className="bg-primary/5 text-primary ring-1 ring-primary/20 px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-2 max-w-[220px]">
                        <FileText className="size-3.5 shrink-0" />
                        <span className="truncate flex-1">{f.name}</span>
                        <button type="button" onClick={() => removeFile(i)} className="hover:text-red-500 shrink-0">
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[10px] font-medium text-zinc-400">A material can carry files and a link together — all appear when it's opened. In Edit, remove any file or add new ones.</p>
              </div>

              <div className="md:col-span-2">
                <Field type="textarea" label="Description" value={formData.description} onChange={v => setFormData({...formData, description: v})} placeholder="Optional details..." />
              </div>
            </div>
          </div>
          <div className="p-5 border-t border-zinc-100 flex justify-end gap-3 bg-zinc-50/50 rounded-b-lg shrink-0">
            <button type="button" onClick={onClose} disabled={isSaving}
              className="h-9 px-4 bg-white border border-zinc-200 text-zinc-700 rounded-md font-semibold text-xs hover:bg-zinc-50 transition-colors w-full sm:w-auto">
              Cancel
            </button>
            <button type="submit" disabled={isSaving}
              className="h-9 px-6 bg-primary hover:bg-primary/90 disabled:bg-zinc-300 disabled:text-zinc-500 text-white rounded-md font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors w-full sm:w-auto min-w-[120px]">
              {isSaving ? <Loader2 className="size-3.5 animate-spin shrink-0" /> : <Save className="size-3.5 shrink-0" />}
              {isSaving ? "Saving..." : "Save Material"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', required, placeholder }) {
  const base = "h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors shadow-sm";
  return (
    <div className="space-y-1.5">
      <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {type === 'textarea' ? (
        <textarea value={value} onChange={e => onChange(e.target.value)} rows={3}
          placeholder={placeholder} className={`${base} h-auto py-2.5 resize-none`} required={required} />
      ) : (
        <input type={type} value={value} onChange={e => onChange(e.target.value)}
          placeholder={placeholder} className={base} required={required} />
      )}
    </div>
  );
}

// =====================================================================
//  MaterialsHelp — "How to use" guide (same theme as ReportsHelp).
//  Editors/admins get the manage guide; read-only viewers get the view one.
// =====================================================================
const GUIDES = {
  manage: {
    title: 'Study Materials',
    steps: [
      ['1 \u00b7 What this is', 'A shared library of resources for your classes \u2014 notes, presentations, video lectures, worksheets and links, each tagged by class, subject and type.'],
      ['2 \u00b7 Add material', 'Add Material opens the form: give it a title, pick a class (required) and optional subject, choose a type, then attach a file (up to 10 MB), paste an external link, or both.'],
      ['3 \u00b7 Open a material', 'Open on a card shows the full description and everything attached \u2014 View file, Download file and Open link, whichever that material has.'],
      ['4 \u00b7 Find material', 'Search by title, subject, class or uploader, and narrow with the Class and Subject filters.'],
      ['5 \u00b7 Edit & delete', 'Hover a card for the edit and delete actions. Each card shows who uploaded it and when.'],
    ],
    note: 'PDFs, images and videos preview in the browser. Word, PowerPoint and Excel files download and open in Office. Uploads are capped at 10 MB per file.'
  },
  view: {
    title: 'Study Materials',
    steps: [
      ['1 \u00b7 Browse resources', 'Each card is a resource for your class \u2014 notes, presentations, videos, worksheets or links \u2014 tagged by class, subject and type.'],
      ['2 \u00b7 Open a material', 'Open shows the full description and everything attached: View file, Download file and Open link, whichever that material has.'],
      ['3 \u00b7 Find material', 'Search by title, subject or class, and use the Class and Subject filters to narrow the list.'],
    ],
    note: 'PDFs, images and videos preview in the browser. Word, PowerPoint and Excel files download and open in Office.'
  }
};

function MaterialsHelp({ canEdit = false, className = '' }) {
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