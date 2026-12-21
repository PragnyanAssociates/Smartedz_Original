import React, { useEffect, useState, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE_URL } from '../../apiConfig';
import { Loader2, CalendarDays, Search, X } from 'lucide-react';
import { ScheduleDetailView } from './SchedulesManager';

// =====================================================================
//  StudentSchedulesView - read-only listing of schedules for the
//  logged-in student's class.
// =====================================================================

export default function StudentSchedulesView() {
  const { user } = useAuth();
  const [schedules, setSchedules] = useState([]);
  const [tab, setTab] = useState('Internal');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!user?.id) return;
    setLoading(true);
    fetch(`${API_BASE_URL}/admin/exam-schedules/student/${user.id}`)
      .then(r => r.json())
      .then(d => setSchedules(Array.isArray(d) ? d : []))
      .catch(e => console.error(e))
      .finally(() => setLoading(false));
  }, [user]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return schedules.filter(s => {
      if (s.exam_type !== tab) return false;
      if (!q) return true;
      const hay = `${s.title || ''} ${s.subtitle || ''} ${s.className || ''} ${s.section || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [schedules, tab, query]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">

      {/* Tab Switcher + Search */}
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div className="inline-flex bg-zinc-100/80 p-1 rounded-md overflow-x-auto custom-scrollbar max-w-full self-start sm:self-auto">
          {['Internal', 'External'].map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-4 py-1.5 rounded text-[11px] font-semibold uppercase tracking-wider transition-colors whitespace-nowrap ${
                tab === t ? 'bg-white text-zinc-900 shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
              }`}>
              {t === 'Internal' ? 'School Exams' : 'Govt Schedule'}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 size-4 pointer-events-none" />
          <input type="text" value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Search schedules..."
            className="h-9 w-full bg-white border border-zinc-200 rounded-md pl-9 pr-8 text-sm text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors" />
          {query && (
            <button onClick={() => setQuery('')} title="Clear"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 transition-colors">
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="h-64 flex items-center justify-center">
          <Loader2 className="animate-spin size-8 text-primary" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center">
          <CalendarDays className="size-10 text-zinc-300 mb-3" />
          <p className="text-zinc-500 text-sm font-medium">
            {query.trim()
              ? `No schedules match "${query.trim()}".`
              : `No ${tab.toLowerCase()} schedules published yet.`}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {filtered.map(s => <ScheduleDetailView key={s.id} schedule={s} />)}
        </div>
      )}
    </div>
  );
}