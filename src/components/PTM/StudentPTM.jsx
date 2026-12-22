import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE_URL } from '../../apiConfig';
import { 
  Users, Clock, GraduationCap, Video, Search, X, 
  Link as LinkIcon, Loader2, RefreshCw, LayoutGrid, List, FileText, User, ChevronDown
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

export default function StudentPTM() {
  const { user } = useAuth();
  
  const [meetings, setMeetings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [teacherFilter, setTeacherFilter] = useState('');

  // Card / List view toggle (card is the default), persisted per-browser.
  const VIEW_KEY = 'smartedz:ptmStudentView';
  const [viewMode, setViewMode] = useState(() => {
    try { return localStorage.getItem(VIEW_KEY) || 'card'; } catch { return 'card'; }
  });
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, viewMode); } catch {} }, [viewMode]);

  // Read-only details popup (shows the full meeting focus + notes/description).
  const [viewing, setViewing] = useState(null);

  const loadMeetings = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/ptm/student/${user.id}`);
      const d = await res.json();
      setMeetings(Array.isArray(d) ? d : []);
    } catch (e) { console.error(e); }
    setLoading(false);
  }, [user]);

  useEffect(() => { loadMeetings(); }, [loadMeetings]);

  // Teacher filter options: only teachers who actually have meetings here.
  const teacherOptions = useMemo(() => {
    const map = new Map();
    meetings.forEach(m => { if (m.teacher_id && m.teacher_name) map.set(String(m.teacher_id), m.teacher_name); });
    return Array.from(map, ([id, name]) => ({ id, name }));
  }, [meetings]);

  const filtered = useMemo(() => {
    let list = [...meetings];
    if (teacherFilter) list = list.filter(m => String(m.teacher_id) === String(teacherFilter));
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(m => 
        (m.teacher_name || '').toLowerCase().includes(q) ||
        (m.className || '').toLowerCase().includes(q) ||
        (m.subject_focus || '').toLowerCase().includes(q) ||
        (m.created_by_name || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [query, meetings, teacherFilter]);

  const handleJoinMeeting = (link) => {
    if (link) window.open(link, '_blank');
  };

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-4 sm:space-y-6 animate-in fade-in duration-300 flex flex-col flex-1 min-h-[calc(100vh-64px)]">
      
      <header className="flex flex-col mb-2 sm:mb-0">
        <h1 className="text-xl font-semibold text-zinc-900 tracking-tight flex items-center gap-2">
          <Users className="text-primary size-5" />
          Meeting Schedules
        </h1>
        <p className="text-sm text-zinc-500 mt-1 max-w-[56ch]">
          View upcoming and past Parent-Teacher Meetings.
        </p>
      </header>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative w-full sm:w-72 shrink-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 size-4" />
          <input value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search meetings..."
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
          {/* Card / List toggle */}
          <div className="flex items-center gap-1 bg-zinc-100 rounded-md p-1 shrink-0">
            <button onClick={() => setViewMode('card')} title="Card view"
              className={`size-7 flex items-center justify-center rounded transition-colors ${viewMode === 'card' ? 'bg-white text-primary shadow-sm' : 'text-zinc-400 hover:text-zinc-600'}`}>
              <LayoutGrid className="size-4" />
            </button>
            <button onClick={() => setViewMode('list')} title="List view"
              className={`size-7 flex items-center justify-center rounded transition-colors ${viewMode === 'list' ? 'bg-white text-primary shadow-sm' : 'text-zinc-400 hover:text-zinc-600'}`}>
              <List className="size-4" />
            </button>
          </div>

          <button onClick={loadMeetings} disabled={loading}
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
            <Users className="size-10 text-zinc-300 mb-3" />
            <p className="text-zinc-500 text-sm font-medium">{(query.trim() || teacherFilter) ? 'No meetings match your filters.' : 'No meetings found.'}</p>
          </div>
        ) : viewMode === 'card' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map(item => {
              const meetingDate = new Date(item.meeting_datetime);
              const isExpired = meetingDate < new Date();
              const isCompleted = item.status === 'Completed';
              const isJoinable = item.status === 'Scheduled' && item.meeting_link && !isExpired;
              return (
                <div key={item.id} className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm p-4 flex flex-col hover:ring-primary/30 hover:shadow-md transition-all group">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <button onClick={() => setViewing(item)} className="text-left min-w-0 flex-1">
                      <h3 className="font-semibold text-zinc-900 text-sm line-clamp-2 group-hover:text-primary transition-colors">{item.subject_focus || 'General'}</h3>
                      <div className="text-[11px] text-zinc-500 flex items-center gap-1 mt-1">
                        <GraduationCap className="size-3 shrink-0" />
                        {item.className ? `${item.className}${item.section ? ` - ${item.section}` : ''}` : 'All Classes'}
                      </div>
                    </button>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ring-1 ring-inset shrink-0 ${
                      isCompleted ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : (isExpired ? 'bg-red-50 text-red-600 ring-red-600/20' : 'bg-primary/10 text-primary ring-primary/20')
                    }`}>
                      {isExpired && !isCompleted ? 'Expired' : item.status}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-[11px] text-zinc-600 mb-3">
                    <div className="flex items-center gap-1.5">
                      <User className="size-3 text-zinc-400 shrink-0" />
                      <span className="font-medium text-zinc-800">{item.teacher_name || 'N/A'}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Clock className="size-3 text-zinc-400 shrink-0" />
                      {meetingDate.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}, {meetingDate.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>

                  {item.notes ? (
                    <p className="text-xs text-zinc-500 line-clamp-2 mb-3">{item.notes}</p>
                  ) : (
                    <p className="text-xs text-zinc-400 italic mb-3">No additional notes</p>
                  )}

                  <div className="mt-auto pt-3 border-t border-zinc-100 flex items-center justify-between gap-2">
                    <button onClick={() => setViewing(item)} className="text-[11px] font-semibold text-primary hover:text-primary/80 transition-colors">
                      View details
                    </button>
                    {isJoinable ? (
                      <button onClick={() => handleJoinMeeting(item.meeting_link)}
                        className="h-8 px-4 rounded-md font-semibold text-xs text-white transition-colors inline-flex items-center justify-center gap-1.5 shadow-sm bg-primary hover:bg-primary/90">
                        <Video className="size-3.5" /> Join
                      </button>
                    ) : isExpired ? (
                      <span className="text-zinc-400 text-[11px] font-medium italic">Expired</span>
                    ) : null}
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
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Teacher & Class</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Meeting Focus</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Status</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100">Created By</th>
                  <th className="px-5 py-3 text-[10px] font-semibold uppercase text-zinc-500 tracking-wider border-b border-zinc-100 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filtered.map(item => {
                  const meetingDate = new Date(item.meeting_datetime);
                  const isExpired = meetingDate < new Date();
                  const isCompleted = item.status === 'Completed';
                  const isJoinable = item.status === 'Scheduled' && item.meeting_link && !isExpired;

                  return (
                    <tr key={item.id} className="hover:bg-zinc-50/60 transition-colors group">
                      <td className="px-5 py-4 whitespace-nowrap">
                        <span className="text-zinc-900 font-semibold text-sm block">
                          {meetingDate.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                        <span className="text-zinc-500 text-[11px] font-medium mt-0.5 block flex items-center gap-1">
                          <Clock className="size-3" />
                          {meetingDate.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="font-semibold text-zinc-900 text-sm mb-1">{item.teacher_name || 'N/A'}</div>
                        <div className="text-[11px] text-zinc-500 flex items-center gap-1">
                          <GraduationCap className="size-3" />
                          {item.className ? `${item.className}${item.section ? ` - ${item.section}` : ''}` : 'All Classes'}
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <button onClick={() => setViewing(item)} className="font-semibold text-zinc-900 text-sm line-clamp-1 text-left hover:text-primary transition-colors">{item.subject_focus || 'General'}</button>
                        {item.notes ? (
                          <div className="text-xs text-zinc-500 mt-1 line-clamp-1 max-w-[250px]" title={item.notes}>{item.notes}</div>
                        ) : (
                          <div className="text-xs text-zinc-400 italic mt-1">No additional notes</div>
                        )}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="flex flex-col gap-2 items-start">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ring-1 ring-inset ${
                            isCompleted ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : 'bg-primary/10 text-primary ring-primary/20'
                          }`}>
                            {isExpired && item.status !== 'Completed' ? 'Expired' : item.status}
                          </span>
                          {isExpired && !isCompleted ? (
                             <span className="text-[10px] font-semibold text-red-500 uppercase tracking-tight">Date is Expired</span>
                          ) : item.meeting_link && !isCompleted ? (
                            <button 
                              disabled={!isJoinable}
                              onClick={() => handleJoinMeeting(item.meeting_link)} 
                              className={`text-xs font-semibold flex items-center gap-1 transition-colors ${isJoinable ? 'text-primary hover:text-primary/80' : 'text-zinc-400 cursor-not-allowed opacity-50'}`}>
                              <LinkIcon className="size-3" /> Join Link
                            </button>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="font-medium text-zinc-800 text-sm">{item.created_by_name || '-'}</div>
                        {item.created_at && (
                          <div className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-1">
                            <Clock className="size-3" /> {fmtIST(item.created_at)}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end">
                          {isJoinable ? (
                            <button onClick={() => handleJoinMeeting(item.meeting_link)} 
                              className="h-8 px-4 rounded-md font-semibold text-xs text-white transition-colors inline-flex items-center justify-center gap-1.5 shadow-sm bg-primary hover:bg-primary/90">
                              <Video className="size-3.5"/> Join
                            </button>
                          ) : isExpired ? (
                            <span className="text-zinc-400 text-xs font-medium italic">Meeting Expired</span>
                          ) : (
                            <span className="text-zinc-400 text-xs font-medium">-</span>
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

      {viewing && (() => {
        const v = viewing;
        const meetingDate = new Date(v.meeting_datetime);
        const isExpired = meetingDate < new Date();
        const isCompleted = v.status === 'Completed';
        const isJoinable = v.status === 'Scheduled' && v.meeting_link && !isExpired;
        return (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-900/40 backdrop-blur-sm p-4" onClick={() => setViewing(null)}>
            <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-lg shadow-xl relative max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
              <div className="p-5 border-b border-zinc-100 flex justify-between items-start gap-3 bg-zinc-50/50 rounded-t-lg shrink-0">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-zinc-900 break-words">{v.subject_focus || 'General'}</h2>
                  <div className="text-xs text-zinc-500 flex items-center gap-1.5 mt-1">
                    <GraduationCap className="size-3.5 shrink-0" />
                    {v.className ? `${v.className}${v.section ? ` - ${v.section}` : ''}` : 'All Classes'}
                  </div>
                </div>
                <button onClick={() => setViewing(null)} className="text-zinc-400 hover:text-zinc-700 transition-colors p-1.5 hover:bg-zinc-100 rounded-md shrink-0">
                  <X className="size-4" />
                </button>
              </div>

              <div className="p-5 sm:p-6 overflow-y-auto custom-scrollbar space-y-5">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider mb-1">Teacher</p>
                    <p className="text-sm font-medium text-zinc-800 flex items-center gap-1.5"><User className="size-3.5 text-zinc-400 shrink-0" />{v.teacher_name || 'N/A'}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider mb-1">Status</p>
                    <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ring-1 ring-inset ${
                      isCompleted ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : (isExpired ? 'bg-red-50 text-red-600 ring-red-600/20' : 'bg-primary/10 text-primary ring-primary/20')
                    }`}>
                      {isExpired && !isCompleted ? 'Expired' : v.status}
                    </span>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider mb-1">Date & Time</p>
                    <p className="text-sm font-medium text-zinc-800 flex items-center gap-1.5"><Clock className="size-3.5 text-zinc-400 shrink-0" />{meetingDate.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}, {meetingDate.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider mb-1">Created By</p>
                    <p className="text-sm font-medium text-zinc-800">{v.created_by_name || '-'}</p>
                    {v.created_at && <p className="text-[11px] text-zinc-400 mt-0.5">{fmtIST(v.created_at)}</p>}
                  </div>
                </div>

                {v.meeting_link && isJoinable && (
                  <div>
                    <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">Meeting Link</p>
                    <a href={v.meeting_link} target="_blank" rel="noopener noreferrer" className="text-sm text-primary hover:underline break-all flex items-center gap-1.5">
                      <LinkIcon className="size-3.5 shrink-0" /> {v.meeting_link}
                    </a>
                  </div>
                )}

                <div>
                  <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider mb-1.5 flex items-center gap-1"><FileText className="size-3" /> Notes / Description</p>
                  {v.notes ? (
                    <p className="text-sm text-zinc-700 whitespace-pre-wrap break-words leading-relaxed">{v.notes}</p>
                  ) : (
                    <p className="text-sm text-zinc-400 italic">No additional notes were added for this meeting.</p>
                  )}
                </div>
              </div>

              {isJoinable && (
                <div className="p-5 border-t border-zinc-100 flex justify-end bg-zinc-50/50 rounded-b-lg shrink-0">
                  <button onClick={() => handleJoinMeeting(v.meeting_link)}
                    className="h-9 px-5 rounded-md font-semibold text-xs text-white transition-colors flex items-center justify-center gap-2 shadow-sm bg-primary hover:bg-primary/90">
                    <Video className="size-3.5" /> Join Meeting
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}