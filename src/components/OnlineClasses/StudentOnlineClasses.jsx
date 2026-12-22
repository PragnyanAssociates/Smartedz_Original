import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE_URL } from '../../apiConfig';
import { Video, PlayCircle, Search, X, Loader2, RefreshCw, Clock, LayoutGrid, List, ChevronDown } from 'lucide-react';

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

export default function StudentOnlineClasses() {
  const { user } = useAuth();
  
  const [classesList, setClassesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [teacherFilter, setTeacherFilter] = useState('');
  const [view, setView] = useState('live'); 

  // Card is the default layout; the choice is remembered per browser.
  const [layout, setLayout] = useState(() => {
    try { return localStorage.getItem('smartedz:ocStudentView') || 'card'; } catch (_) { return 'card'; }
  });
  const setLayoutView = (m) => { setLayout(m); try { localStorage.setItem('smartedz:ocStudentView', m); } catch (_) {} };
  const [viewing, setViewing] = useState(null);

  const loadData = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/online-classes/student/${user.id}`);
      const d = await res.json();
      setClassesList(Array.isArray(d) ? d : []);
    } catch (e) { console.error(e); }
    setLoading(false);
  }, [user]);

  useEffect(() => { loadData(); }, [loadData]);

  // Teacher filter options: only teachers who actually have classes here.
  const teacherOptions = useMemo(() => {
    const map = new Map();
    classesList.forEach(c => { if (c.teacher_id && c.teacher_name) map.set(String(c.teacher_id), c.teacher_name); });
    return Array.from(map, ([id, name]) => ({ id, name }));
  }, [classesList]);

  const filtered = useMemo(() => {
    let list = classesList.filter(c => c.class_type === view);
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
  }, [classesList, view, query, teacherFilter]);

  const handleJoinOrWatch = (c) => {
    if (c.class_type === 'live' && c.meet_link) {
      window.open(c.meet_link, '_blank', 'noopener,noreferrer');
    } else if (c.class_type === 'recorded') {
      if (c.has_video_data) {
        window.open(`${API_BASE_URL}/admin/online-classes/video/${c.id}`, '_blank', 'noopener,noreferrer');
      } else if (c.meet_link) {
        window.open(c.meet_link, '_blank', 'noopener,noreferrer');
      }
    }
  };

  const openView = (c) => setViewing(c);

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-4 sm:space-y-6 animate-in fade-in duration-300 flex flex-col flex-1 min-h-[calc(100vh-64px)]">
      
      {/* Header: title only */}
      <header className="flex flex-col">
        <h1 className="text-xl font-semibold text-zinc-900 tracking-tight flex items-center gap-2">
          <Video className="text-primary size-5" /> Online Classes
        </h1>
        <p className="text-sm text-zinc-500 mt-1 font-medium">Join your live sessions or watch recorded lectures.</p>
      </header>

      {/* Segmented Tabs Component */}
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

      {/* Controls row — under the heading */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative w-full sm:w-72 shrink-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 size-4" />
          <input value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search classes..."
            className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-9 pr-8 text-sm outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors placeholder:text-zinc-400" />
          {query && (
            <button onClick={() => setQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 transition-colors p-0.5">
              <X className="size-3.5" />
            </button>
          )}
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

        <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
          {/* Card / List view toggle — card is the default */}
          <div className="flex items-center gap-1 bg-zinc-100/80 p-1 rounded-md shrink-0">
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
          <button onClick={loadData} disabled={loading}
            className="h-9 px-4 bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-colors flex-1 sm:flex-none shrink-0">
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            Refresh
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
            <Video className="size-10 text-zinc-300 mb-3" />
            <p className="text-zinc-500 text-sm font-medium">{(query.trim() || teacherFilter) ? 'No classes match your filters.' : `No ${view} classes scheduled for you.`}</p>
          </div>
        ) : layout === 'card' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
            {filtered.map(c => {
              const dt = new Date(c.class_datetime);
              const isLive = c.class_type === 'live';
              const isExpired = isLive && (dt < new Date());
              const isActionable = !isExpired;
              return (
                <div key={c.id} className="group bg-white rounded-lg ring-1 ring-black/5 shadow-sm flex flex-col hover:ring-primary/30 hover:shadow-md transition-all p-4">
                  <div onClick={() => openView(c)} className="cursor-pointer" title="View details">
                  <div className="flex items-start gap-3">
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

                  <div className="mt-2 space-y-0.5 text-[11px] text-zinc-500">
                    <div className="break-words"><span className="font-semibold text-zinc-600">Subject:</span> {c.subject_name}</div>
                    <div className="break-words"><span className="font-semibold text-zinc-600">Teacher:</span> {c.teacher_name}</div>
                    {c.created_by_name && (
                      <div className="break-words"><span className="font-semibold text-zinc-600">By</span> {c.created_by_name}{c.created_at ? ` \u00b7 ${fmtIST(c.created_at)}` : ''}</div>
                    )}
                  </div>

                  </div>
                  <div className="mt-auto pt-4">
                    <button disabled={!isActionable} onClick={() => handleJoinOrWatch(c)}
                      className={`w-full h-9 rounded-md font-semibold text-xs text-white transition-colors inline-flex items-center justify-center gap-1.5 shadow-sm ${!isActionable ? 'bg-zinc-300 text-zinc-500 cursor-not-allowed opacity-60' : 'bg-primary hover:bg-primary/90'}`}>
                      {isLive ? <><Video className="size-3.5" /> Join Live Class</> : <><PlayCircle className="size-3.5" /> Watch Recording</>}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse min-w-[950px]">
              <thead className="bg-zinc-50/80">
                <tr>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Date & Time</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Class Details</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Subject</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Teacher</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Created By</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filtered.map(c => {
                  const dt = new Date(c.class_datetime);
                  const isLive = c.class_type === 'live';
                  const isExpired = isLive && (dt < new Date());
                  const isActionable = !isExpired;

                  return (
                    <tr key={c.id} className="hover:bg-zinc-50/60 transition-colors group">
                      <td className="px-5 py-4 whitespace-nowrap">
                        <span className="text-primary font-semibold text-sm block">{fmtDate(dt)}</span>
                        <span className="text-zinc-500 text-[11px] font-medium mt-0.5 block flex items-center gap-1">
                          <Clock className="size-3" />
                          {dt.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <button type="button" onClick={() => openView(c)} title="View details" className="font-semibold text-zinc-900 text-sm mb-1.5 line-clamp-1 text-left hover:text-primary transition-colors">{c.title}</button>
                        <div className="flex flex-wrap gap-2">
                           {c.topic ? (
                            <span className="bg-primary/5 text-primary text-[10px] uppercase font-semibold tracking-wider px-2 py-0.5 rounded ring-1 ring-primary/20 inline-block">
                              {c.topic}
                            </span>
                          ) : (
                            <span className="text-zinc-400 text-xs italic">No topic</span>
                          )}
                          {isExpired && (
                            <span className="text-[10px] font-bold text-red-500 uppercase tracking-tight self-center">Date is Expired</span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-4 text-sm font-semibold text-zinc-900">
                        {c.subject_name}
                      </td>
                      <td className="px-5 py-4 text-sm font-medium text-zinc-700">
                        {c.teacher_name}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="font-medium text-zinc-800 text-sm">{c.created_by_name || '-'}</div>
                        {c.created_at && (
                          <div className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-1">
                            <Clock className="size-3" /> {fmtIST(c.created_at)}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        <button 
                          disabled={!isActionable}
                          onClick={() => handleJoinOrWatch(c)} 
                          className={`h-8 px-4 rounded-md font-semibold text-xs text-white transition-colors inline-flex items-center justify-center gap-1.5 shadow-sm ${
                            !isActionable ? 'bg-zinc-300 text-zinc-500 cursor-not-allowed opacity-60' :
                            'bg-primary hover:bg-primary/90'
                          }`}>
                          {isLive ? <><Video className="size-3.5"/> Join Live Class</> : <><PlayCircle className="size-3.5"/> Watch Recording</>}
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
                  {viewing.className && <span className="text-[10px] font-semibold uppercase tracking-wider bg-zinc-100 text-zinc-600 px-2 py-1 rounded">{viewing.className}{viewing.section ? ` - ${viewing.section}` : ''}</span>}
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
                <button type="button" disabled={!vActionable} onClick={() => handleJoinOrWatch(viewing)} className={`h-9 px-6 rounded-md font-semibold text-xs text-white transition-colors inline-flex items-center justify-center gap-1.5 shadow-sm ${!vActionable ? 'bg-zinc-300 text-zinc-500 cursor-not-allowed opacity-60' : 'bg-primary hover:bg-primary/90'}`}>
                  {vLive ? <><Video className="size-3.5" /> Join Live Class</> : <><PlayCircle className="size-3.5" /> Watch Recording</>}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}