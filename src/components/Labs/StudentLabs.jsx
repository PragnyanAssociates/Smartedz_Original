import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE_URL } from '../../apiConfig';
import {
  Loader2, FlaskConical, Video, LinkIcon, Radio, ExternalLink,
  Search, BookOpen, Clock, ArrowLeft, User, FileText, PencilLine,
  HelpCircle, X, ShieldCheck, LayoutGrid, List, ChevronDown
} from 'lucide-react';

// =====================================================================
//  StudentLabs - a student browses the digital labs posted for their
//  class, opens a lab, and watches videos / opens links / joins live
//  classes.
// =====================================================================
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

// ---------------------------------------------------------------------
//  openLabResource - open a lab resource in a new tab.
//  File-backed resources (PDFs / uploaded videos) come from OUR backend
//  behind the /api auth gate, so a plain <a target="_blank"> sends no
//  token and gets "Please sign in to continue." We fetch the bytes (the
//  interceptor attaches the token) and open the blob. External URLs open
//  directly.
// ---------------------------------------------------------------------
async function openLabResource(res, e) {
  if (e) e.preventDefault();
  const hasFile = res.has_file;
  const url = hasFile ? `${API_BASE_URL}/admin/labs/resource/${res.id}` : res.url;
  if (!url) return;

  if (!hasFile) { window.open(url, '_blank', 'noopener,noreferrer'); return; }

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

// STRICT ENTERPRISE PALETTE: Replaced all rose, orange, and emerald with zinc/primary
function resMeta(type) {
  switch (type) {
    case 'video': return { icon: Video,    label: 'Video',      color: 'text-zinc-600', bg: 'bg-zinc-100' };
    case 'pdf':   return { icon: FileText, label: 'PDF',        color: 'text-zinc-600', bg: 'bg-zinc-100' };
    case 'live':  return { icon: Radio,    label: 'Live Class', color: 'text-zinc-600', bg: 'bg-zinc-100' };
    default:      return { icon: LinkIcon, label: 'Link',       color: 'text-zinc-600', bg: 'bg-zinc-100' };
  }
}

export default function StudentLabs() {
  const { user } = useAuth();
  const [labs, setLabs]       = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery]     = useState('');
  const [teacherFilter, setTeacherFilter] = useState('');
  const [openLab, setOpenLab] = useState(null);   // lab object for detail view

  // Card is the default layout; remembered per browser.
  const [layout, setLayout] = useState(() => {
    try { return localStorage.getItem('smartedz:labsStudentView') || 'card'; } catch (_) { return 'card'; }
  });
  const setLayoutView = (m) => { setLayout(m); try { localStorage.setItem('smartedz:labsStudentView', m); } catch (_) {} };

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/labs/student/${user.id}`);
      const d = await res.json();
      setLabs(Array.isArray(d) ? d : []);
    } catch (e) { console.error(e); }
    setLoading(false);
  }, [user]);

  useEffect(() => { load(); }, [load]);

  // Teacher filter options: only teachers who actually have labs here.
  const teacherOptions = useMemo(() => {
    const map = new Map();
    labs.forEach(l => { if (l.teacher_id && l.teacher_name) map.set(String(l.teacher_id), l.teacher_name); });
    return Array.from(map, ([id, name]) => ({ id, name }));
  }, [labs]);

  const filtered = useMemo(() => {
    let list = labs;
    if (teacherFilter) list = list.filter(l => String(l.teacher_id) === String(teacherFilter));
    const q = query.toLowerCase().trim();
    if (q) {
      list = list.filter(l =>
        (l.title || '').toLowerCase().includes(q) ||
        (l.subject_name || '').toLowerCase().includes(q) ||
        (l.teacher_name || '').toLowerCase().includes(q) ||
        (l.created_by_name || '').toLowerCase().includes(q));
    }
    return list;
  }, [labs, query, teacherFilter]);

  if (openLab) {
    return <LabDetail lab={openLab} onBack={() => setOpenLab(null)} />;
  }

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-4 sm:space-y-6 animate-in fade-in duration-300 flex flex-col flex-1 min-h-[calc(100vh-64px)]">

      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-2 sm:mb-0">
        <div className="flex flex-col">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight flex items-center gap-2">
            <FlaskConical className="text-primary size-5" />
            Digital Labs
          </h1>
          <p className="text-sm text-zinc-500 mt-1 max-w-[56ch] font-medium">
            Watch lab videos, open resources and join live classes assigned to your class.
          </p>
        </div>
        <LabsHelp />
      </header>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative w-full sm:w-72 shrink-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 size-4" />
          <input value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search labs..."
            className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-9 pr-4 text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors placeholder:text-zinc-400" />
        </div>
        {teacherOptions.length > 0 && (
          <div className="relative w-full sm:w-52 shrink-0">
            <select value={teacherFilter} onChange={e => setTeacherFilter(e.target.value)}
              className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-3 pr-8 text-sm font-medium text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 cursor-pointer appearance-none shadow-sm transition-colors">
              <option value="">All Teachers</option>
              {teacherOptions.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        )}
        {/* Card / List view toggle — card is the default */}
        <div className="flex items-center gap-1 bg-zinc-100/80 p-1 rounded-md shrink-0 self-start sm:self-auto sm:ml-auto">
          <button onClick={() => setLayoutView('card')} title="Card view"
            className={`size-7 flex items-center justify-center rounded transition-colors ${
              layout === 'card' ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
            }`}>
            <LayoutGrid className="size-4" />
          </button>
          <button onClick={() => setLayoutView('list')} title="List view"
            className={`size-7 flex items-center justify-center rounded transition-colors ${
              layout === 'list' ? 'bg-white text-primary shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
            }`}>
            <List className="size-4" />
          </button>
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
            <p className="text-zinc-500 text-sm font-medium">{(query.trim() || teacherFilter) ? 'No labs match your filters.' : 'No labs posted for your class yet.'}</p>
          </div>
        ) : layout === 'card' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
            {filtered.map(lab => {
              const counts = (lab.resources || []).reduce((acc, r) => {
                acc[r.resource_type] = (acc[r.resource_type] || 0) + 1;
                return acc;
              }, {});
              return (
                <button key={lab.id} onClick={() => setOpenLab(lab)}
                  className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm p-4 sm:p-5 flex flex-col text-left hover:ring-primary/30 hover:shadow-md transition-all h-full w-full group overflow-hidden">
                  <div className="size-10 bg-primary/10 rounded-md flex items-center justify-center text-primary ring-1 ring-inset ring-primary/20 shrink-0">
                    <FlaskConical className="size-5" />
                  </div>
                  <h3 className="font-semibold text-zinc-900 text-base leading-tight line-clamp-2 min-h-[2.5rem] mt-3 group-hover:text-primary transition-colors">{lab.title}</h3>
                  <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider mt-1.5 line-clamp-1">
                    {lab.subject_name || 'General'}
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
                          <><span className="text-zinc-300">{'-'}</span> {fmtIST(lab.created_at)}</>
                        )}
                      </div>
                    )}
                    {wasUpdated(lab) && (
                      <div className="text-[10px] text-zinc-400 flex items-center gap-1 line-clamp-1">
                        <PencilLine className="size-3 shrink-0" /> {lab.updated_by_name}
                        <span className="text-zinc-300">{'-'}</span> {fmtIST(lab.updated_at)}
                      </div>
                    )}
                  </div>

                  {lab.description && (
                    <p className="text-xs text-zinc-500 mt-3 line-clamp-2 leading-relaxed font-medium">{lab.description}</p>
                  )}
                  
                  <div className="mt-auto pt-4 flex flex-wrap gap-1.5 w-full">
                    {['video', 'pdf', 'live', 'link'].map(t => counts[t] ? (
                      <ResourceTag key={t} type={t} count={counts[t]} />
                    ) : null)}
                    {(lab.resources || []).length === 0 && (
                      <span className="text-[11px] text-zinc-400 italic font-medium">No resources</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead className="bg-zinc-50/80">
                <tr>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Lab</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Subject</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Resources</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Created By</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filtered.map(lab => {
                  const count = (lab.resources || []).length;
                  return (
                    <tr key={lab.id} className="hover:bg-zinc-50/60 transition-colors cursor-pointer" onClick={() => setOpenLab(lab)}>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="size-9 bg-primary/10 rounded-md flex items-center justify-center text-primary shrink-0 ring-1 ring-inset ring-primary/20">
                            <FlaskConical className="size-4" />
                          </div>
                          <div className="font-semibold text-zinc-900 text-sm break-words">{lab.title}</div>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-xs font-medium text-zinc-600 whitespace-nowrap">
                        <div>{lab.subject_name || 'General'}</div>
                        {lab.teacher_name && <div className="text-[11px] text-zinc-400 mt-0.5">Teacher: {lab.teacher_name}</div>}
                      </td>
                      <td className="px-5 py-4 text-xs font-medium text-zinc-500 whitespace-nowrap">
                        {count > 0 ? `${count} resource${count !== 1 ? 's' : ''}` : 'No resources'}
                      </td>
                      <td className="px-5 py-4 text-xs font-medium text-zinc-600 whitespace-nowrap">
                        <div>{lab.created_by_name || '\u2014'}</div>
                        {lab.created_at && <div className="text-[11px] text-zinc-400 mt-0.5">{fmtIST(lab.created_at)}</div>}
                      </td>
                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        <button onClick={(e) => { e.stopPropagation(); setOpenLab(lab); }}
                          className="h-8 px-3 bg-primary hover:bg-primary/90 text-white rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors">
                          <ExternalLink className="size-3.5" /> Open
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// =====================================================================
//  LAB DETAIL - all resources of one lab
// =====================================================================
function LabDetail({ lab, onBack }) {
  const resources = lab.resources || [];
  
  // group: live classes first, then videos, then PDFs, then links
  const ordered = useMemo(() => {
    const rank = { live: 0, video: 1, pdf: 2, link: 3 };
    return [...resources].sort((a, b) =>
      (rank[a.resource_type] ?? 9) - (rank[b.resource_type] ?? 9));
  }, [resources]);

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-4 sm:space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">

      {/* UPDATED BACK BUTTON: Removed box styling, padding, and background */}
      <div className="flex items-center justify-between gap-4">
        <button onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors">
          <ArrowLeft className="size-4" /> Back to labs
        </button>
        <LabsHelp />
      </div>

      {/* Lab header */}
      <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <div className="size-12 bg-primary/10 rounded-md flex items-center justify-center text-primary ring-1 ring-inset ring-primary/20 shrink-0">
            <FlaskConical className="size-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg sm:text-xl font-semibold text-zinc-900 tracking-tight leading-tight">{lab.title}</h2>
            <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] sm:text-xs font-medium text-zinc-500">
              <span className="flex items-center gap-1.5 bg-zinc-100 px-2 py-1 rounded-md text-zinc-600">
                <BookOpen className="size-3.5" /> {lab.subject_name || 'General'}
              </span>
              {lab.teacher_name && (
                <span className="flex items-center gap-1.5 bg-zinc-100 px-2 py-1 rounded-md text-zinc-600">
                  <User className="size-3.5" /> {lab.teacher_name}
                </span>
              )}
              {lab.created_by_name && (
                <span className="flex items-center gap-1.5 bg-zinc-100 px-2 py-1 rounded-md text-zinc-600">
                  <User className="size-3.5" /> {lab.created_by_name}
                  {lab.created_at && <span className="text-zinc-400">{'-'} {fmtIST(lab.created_at)}</span>}
                </span>
              )}
              {wasUpdated(lab) && (
                <span className="flex items-center gap-1.5 bg-zinc-100 px-2 py-1 rounded-md text-zinc-600">
                  <PencilLine className="size-3.5" /> {lab.updated_by_name}
                  <span className="text-zinc-400">{'-'} {fmtIST(lab.updated_at)}</span>
                </span>
              )}
            </div>
          </div>
        </div>
        {lab.description && (
          <div className="mt-5 bg-zinc-50/50 p-4 rounded-md border border-zinc-100">
            <p className="text-sm text-zinc-700 leading-relaxed whitespace-pre-wrap font-medium">{lab.description}</p>
          </div>
        )}
      </div>

      {/* Resources */}
      <div className="space-y-4">
        <h3 className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider pl-1">Resources</h3>

        {ordered.length === 0 ? (
          <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center">
            <p className="text-zinc-400 font-medium text-sm">This lab has no resources yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ordered.map(r => {
              const meta = resMeta(r.resource_type);
              const Icon = meta.icon;
              // Check if file is stored in DB or is an external URL
              const clickUrl = r.has_file
                ? `${API_BASE_URL}/admin/labs/resource/${r.id}`
                : r.url;
              
              return (
                <div key={r.id}
                  className="bg-white rounded-md ring-1 ring-black/5 shadow-sm p-4 flex flex-col sm:flex-row sm:items-center gap-4 hover:shadow-md transition-shadow group">
                  <div className="flex items-start sm:items-center gap-4 flex-1 min-w-0">
                    <div className={`size-10 rounded-md flex items-center justify-center shrink-0 ${meta.bg} ${meta.color} ring-1 ring-inset ring-black/5`}>
                      <Icon className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`text-[10px] font-semibold uppercase tracking-wider ${meta.color}`}>
                          {meta.label}
                        </span>
                        {r.resource_type === 'live' && r.scheduled_at && (
                          <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-medium text-zinc-500 bg-zinc-100 px-1.5 py-0.5 rounded ring-1 ring-inset ring-black/5">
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
                  <a href={clickUrl} target="_blank" rel="noopener noreferrer"
                    onClick={(e) => openLabResource(r, e)}
                    className="h-9 px-4 rounded-md font-semibold text-xs text-white transition-colors flex items-center justify-center gap-1.5 w-full sm:w-auto shrink-0 shadow-sm bg-primary hover:bg-primary/90">
                    {r.resource_type === 'live' ? 'Join' : r.resource_type === 'video' ? 'Watch' : r.resource_type === 'pdf' ? 'Open PDF' : 'Open Link'}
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

function ResourceTag({ type, count }) {
  const meta = resMeta(type);
  const Icon = meta.icon;
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded ${meta.bg} ${meta.color} ring-1 ring-inset ring-black/5`}>
      <Icon className="size-3" /> {count} {meta.label}{count !== 1 ? 's' : ''}
    </span>
  );
}

// =====================================================================
//  LabsHelp - "How to use" guide (same theme as ReportsHelp).
// =====================================================================
const STUDENT_GUIDE = {
  title: 'Digital Labs',
  steps: [
    ['1 - Browse your labs', 'Each card is a lab your teacher posted for your class, with its subject and a short description. Click one to open it.'],
    ['2 - Open resources', 'Inside a lab: Watch a video, Open a PDF or link, or Join a live class. The little tags on a card show what each lab contains.'],
    ['3 - Live classes', 'A live class shows its scheduled date and time - use Join at that time to enter the meeting.'],
    ['4 - Find a lab', 'Use the search box to find a lab by its title, subject or teacher.'],
  ],
  note: 'PDFs and videos your teacher uploaded open securely because you\'re signed in. This screen is read-only - teachers create and update the labs.'
};

function LabsHelp({ className = '' }) {
  const [open, setOpen] = useState(false);
  const content = STUDENT_GUIDE;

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