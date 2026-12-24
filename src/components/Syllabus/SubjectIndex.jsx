import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { API_BASE_URL } from '../../apiConfig';
import {
  FolderOpen, FileText, Loader2, Plus, Trash2, Edit, X, Upload,
  Maximize2, Tag, Search, BookMarked, ArrowLeft, Clock, Save, BookOpen, RefreshCw,
  HelpCircle, ShieldCheck, Layers
} from 'lucide-react';
import { pageLabel, fileToBase64 } from './SyllabusUtils';

// ---------------------------------------------------------------------------
//  PDF rendering helpers
//  Desktop browsers show a PDF inside an <iframe> on their own; most phones
//  and tablets CAN'T (they only offer a download / "Open" button), so on those
//  we draw the chapter's pages onto <canvas> with pdf.js. pdf.js is loaded on
//  demand - only when a device actually needs it, so desktop bundles stay slim -
//  and its worker is version-matched to whatever copy of pdfjs-dist is installed.
//
//  NOTE: this needs the "pdfjs-dist" package. Install it once:
//        npm install pdfjs-dist
// ---------------------------------------------------------------------------
let _pdfLibPromise = null;
function getPdfLib() {
  if (!_pdfLibPromise) {
    _pdfLibPromise = import('pdfjs-dist').then((lib) => {
      try {
        if (!lib.GlobalWorkerOptions.workerSrc) {
          lib.GlobalWorkerOptions.workerSrc =
            `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${lib.version}/pdf.worker.min.mjs`;
        }
      } catch (_) { /* worker may already be configured elsewhere */ }
      return lib;
    });
  }
  return _pdfLibPromise;
}

// true  -> the browser renders PDFs inside an <iframe> natively (desktop)
// false -> phone / tablet / small screen: we render the pages ourselves
function supportsInlinePdf() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
  try {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const narrow = window.matchMedia('(max-width: 1023px)').matches;
    if (coarse || narrow) return false;            // touch / small screen -> draw it ourselves
    return navigator.pdfViewerEnabled !== false;   // desktop with a built-in viewer -> native iframe
  } catch (_) {
    return navigator.pdfViewerEnabled !== false;
  }
}

// =====================================================================
//  Subject Index - textbook-first, auto-detected chapters.
//    LEFT   - Chapters (auto from the book; edit/delete/add to fix)
//    MIDDLE - PDF viewer showing ONLY the selected chapter's pages
//    RIGHT  - Keywords for the selected chapter
//
//  Page numbers are ALWAYS the PDF's own pages (page X of N in a PDF
//  viewer). The backend maps the book's printed index numbers to PDF
//  pages during detection, so there is no page offset any more.
// =====================================================================
export default function SubjectIndex({ syllabus, canEdit, onBack, onOpenPeriods }) {
  const [chapters, setChapters] = useState([]);
  const [book, setBook]         = useState(null);
  const [loading, setLoading]   = useState(true);
  const [uploading, setUp]      = useState(false);
  const [selectedId, setSelId]  = useState(null);

  const loadAll = useCallback(async () => {
    try {
      const [cRes, bRes] = await Promise.all([
        fetch(`${API_BASE_URL}/admin/syllabus/${syllabus.id}/chapters`),
        fetch(`${API_BASE_URL}/admin/syllabus/${syllabus.id}/book`)
      ]);
      const c = await cRes.json();
      const b = await bRes.json();
      setChapters(Array.isArray(c) ? c : []);
      setBook(b || null);
    } catch (e) { console.error(e); }
    setLoading(false);
  }, [syllabus]);

  useEffect(() => { setLoading(true); loadAll(); }, [loadAll]);

  useEffect(() => {
    if (chapters.length === 0) { setSelId(null); return; }
    if (!chapters.some(c => c.id === selectedId)) setSelId(chapters[0].id);
  }, [chapters, selectedId]);

  const selected = useMemo(
    () => chapters.find(c => c.id === selectedId) || null,
    [chapters, selectedId]
  );

  const hasBook = !!book && (book.has_book === 1 || book.has_book === true);

  const uploadTextbook = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf';
    input.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (chapters.length > 0 && !window.confirm(
        'Replacing the textbook rebuilds the chapter list from the new PDF. ' +
        'Existing chapters, their keywords and lesson periods will be replaced. Continue?'
      )) return;
      setUp(true);
      try {
        const obj = await fileToBase64(file, 80);
        const res = await fetch(`${API_BASE_URL}/admin/syllabus/${syllabus.id}/book`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ doc_name: obj.name, doc_data: obj.data })
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || 'Upload failed');
        setSelId(null);
        await loadAll();
      } catch (err) { alert(err.message); }
      setUp(false);
    };
    input.click();
  }, [syllabus, chapters, loadAll]);

  return (
    <div style={{ paddingBottom: '2.5rem' }}
      className="w-full pt-6 lg:pt-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-4 sm:space-y-6 animate-in fade-in duration-300 flex flex-col flex-1 min-h-[calc(100vh-64px)]">
      <div className="flex items-center">
        <button onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors w-fit">
          <ArrowLeft className="size-4" /> Back to syllabuses
        </button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-2">
        <header className="flex flex-col">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight flex items-center gap-2">
            <BookOpen className="text-primary size-5" />
            Subject Index
          </h1>
          <p className="text-sm text-zinc-500 mt-1 max-w-[56ch]">
            Upload the textbook and the chapters are detected and split automatically.
          </p>
          <div className="flex items-center gap-2 flex-wrap mt-1.5">
            {syllabus.type_name && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary bg-primary/5 ring-1 ring-inset ring-primary/15 px-2 py-0.5 rounded">
                <Layers className="size-3 shrink-0" /> {syllabus.type_name}
              </span>
            )}
            <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
              {syllabus.class_group} - {syllabus.subject_name}
            </span>
          </div>
        </header>

        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
          <SubjectIndexHelp canEdit={canEdit} />
          <button onClick={onOpenPeriods}
            className="h-9 px-4 inline-flex items-center justify-center gap-2 bg-primary hover:bg-primary/90 text-white rounded-md font-semibold text-xs shadow-sm transition-colors flex-1 sm:flex-none">
            <Clock className="size-3.5" /> Lesson Periods
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center min-h-[400px]">
          <Loader2 className="animate-spin size-8 text-primary" />
        </div>
      ) : !hasBook ? (
        <div className="bg-white rounded-lg ring-1 ring-black/5 border-dashed shadow-sm flex-1 flex items-center justify-center min-h-[440px]">
          <div className="text-center p-8 max-w-md">
            <div className="size-14 rounded-xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-4">
              <BookOpen className="size-7" />
            </div>
            <h3 className="text-base font-semibold text-zinc-900">Upload the textbook to begin</h3>
            <p className="text-sm text-zinc-500 mt-1.5 leading-relaxed">
              Upload the subject PDF. The chapters are read from its contents page and each one is
              split out by PDF page, ready to open on its own.
            </p>
            {canEdit ? (
              <button onClick={uploadTextbook} disabled={uploading}
                className="mt-5 h-10 px-5 inline-flex items-center justify-center gap-2 bg-primary hover:bg-primary/90 disabled:bg-zinc-300 disabled:text-zinc-500 text-white rounded-md font-semibold text-sm shadow-sm transition-colors">
                {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                {uploading ? 'Reading textbook...' : 'Upload Textbook PDF'}
              </button>
            ) : (
              <p className="mt-4 text-xs text-zinc-400">No textbook uploaded yet.</p>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 flex-1 items-start">
          <div className="lg:col-span-4 xl:col-span-3">
            <ChaptersPanel
              chapters={chapters} selectedId={selectedId} canEdit={canEdit}
              onSelect={setSelId} reload={loadAll} syllabusId={syllabus.id}
              totalPages={book?.doc_pages || null} onReplace={uploadTextbook} uploading={uploading} />
          </div>
          <div className="lg:col-span-8 xl:col-span-6 h-full flex flex-col">
            <DocumentPanel chapter={selected} />
          </div>
          <div className="lg:col-span-12 xl:col-span-3">
            <KeywordsPanel chapter={selected} canEdit={canEdit} />
          </div>
        </div>
      )}
    </div>
  );
}

// =====================================================================
//  LEFT - Chapters
// =====================================================================
function ChaptersPanel({ chapters, selectedId, canEdit, onSelect, reload, syllabusId, totalPages, onReplace, uploading }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing]     = useState(null);
  const [form, setForm] = useState({ title: '', page_from: '', page_to: '' });
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setEditing(null);
    const last = chapters[chapters.length - 1];
    const nextFrom = last?.page_to ? Math.min((totalPages || last.page_to + 1), last.page_to + 1) : '';
    setForm({ title: '', page_from: nextFrom === '' ? '' : String(nextFrom), page_to: '' });
    setModalOpen(true);
  };

  const openEdit = (ch) => {
    setEditing(ch);
    setForm({
      title: ch.title || '',
      page_from: ch.page_from != null ? String(ch.page_from) : '',
      page_to: ch.page_to != null ? String(ch.page_to) : ''
    });
    setModalOpen(true);
  };

  const fromNum = parseInt(form.page_from, 10);
  const toNum   = parseInt(form.page_to, 10);
  const rangeError = (() => {
    if (form.page_from === '' || form.page_to === '') return null;
    if (!Number.isInteger(fromNum) || !Number.isInteger(toNum)) return 'Enter whole page numbers.';
    if (fromNum < 1) return 'Page From must be 1 or more.';
    if (toNum < fromNum) return 'Page To must be the same as or after Page From.';
    if (totalPages && toNum > totalPages) return `The PDF has only ${totalPages} pages.`;
    return null;
  })();

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return alert('Chapter title is required.');
    if (form.page_from === '' || form.page_to === '') return alert('Page From and Page To are required.');
    if (rangeError) return alert(rangeError);
    setSaving(true);
    try {
      const body = { title: form.title.trim(), page_from: fromNum, page_to: toNum };
      const res = editing
        ? await fetch(`${API_BASE_URL}/admin/syllabus/chapters/${editing.id}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
          })
        : await fetch(`${API_BASE_URL}/admin/syllabus/chapters`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...body, syllabus_id: syllabusId })
          });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Save failed');
      setModalOpen(false);
      await reload();
      onSelect(editing ? editing.id : d.id);
    } catch (e2) { alert(e2.message); }
    setSaving(false);
  };

  const handleDelete = async (ch) => {
    if (!window.confirm(`Delete chapter "${ch.title}"? Its keywords will be removed.`)) return;
    try {
      const res = await fetch(`${API_BASE_URL}/admin/syllabus/chapters/${ch.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      reload();
    } catch (e) { alert(e.message); }
  };

  return (
    <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm flex flex-col overflow-hidden max-h-[800px]">
      <div className="flex items-center justify-between p-4 border-b border-zinc-100 bg-zinc-50/50 shrink-0">
        <div className="flex items-center gap-2">
          <FolderOpen className="size-4 text-primary" />
          <h3 className="font-semibold text-sm text-zinc-900">Chapters</h3>
        </div>
        <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
          {chapters.length} items{totalPages ? ` - ${totalPages}p` : ''}
        </span>
      </div>

      <div className="overflow-y-auto custom-scrollbar flex-1 p-2 space-y-1">
        {chapters.length === 0 ? (
          <p className="p-6 text-center text-sm text-zinc-400 font-medium">No chapters detected.</p>
        ) : chapters.map((ch) => (
          <div key={ch.id}
            className={`group rounded-md transition-all cursor-pointer ring-1 ring-inset ${
              selectedId === ch.id
                ? 'bg-primary/5 ring-primary/20 shadow-sm'
                : 'bg-white ring-transparent hover:ring-black/5 hover:bg-zinc-50'
            }`}
            onClick={() => onSelect(ch.id)}>
            <div className="p-3 flex items-start gap-3">
              <BookMarked className={`size-4 mt-0.5 shrink-0 transition-colors ${selectedId === ch.id ? 'text-primary' : 'text-zinc-400'}`} />
              <div className="min-w-0 flex-1">
                <p title={ch.title} className={`font-semibold text-sm leading-tight transition-colors truncate ${
                  selectedId === ch.id ? 'text-primary' : 'text-zinc-900 group-hover:text-primary'
                }`}>
                  {ch.title}
                </p>
                {pageLabel(ch.page_from, ch.page_to) && (
                  <span className="inline-block text-[10px] font-semibold text-zinc-500 bg-zinc-100 px-1.5 py-0.5 rounded mt-1.5">
                    {pageLabel(ch.page_from, ch.page_to)}
                  </span>
                )}
              </div>
              {canEdit && (
                <div className="flex flex-col gap-1 shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button onClick={e => { e.stopPropagation(); openEdit(ch); }} title="Edit chapter"
                    className="p-1.5 text-zinc-400 hover:text-primary hover:bg-white rounded-md transition-colors shadow-sm ring-1 ring-transparent hover:ring-black/5">
                    <Edit className="size-3.5" />
                  </button>
                  <button onClick={e => { e.stopPropagation(); handleDelete(ch); }} title="Delete chapter"
                    className="p-1.5 text-zinc-400 hover:text-red-600 hover:bg-white rounded-md transition-colors shadow-sm ring-1 ring-transparent hover:ring-black/5">
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {canEdit && (
        <div className="p-3 border-t border-zinc-100 bg-zinc-50/50 shrink-0">
          <div className="flex gap-2">
            <button onClick={openCreate}
              className="h-9 flex-1 bg-white ring-1 ring-black/5 shadow-sm hover:bg-zinc-50 hover:ring-black/10 text-zinc-700 rounded-md font-semibold text-xs flex items-center justify-center gap-1.5 transition-all">
              <Plus className="size-3.5" /> Add Chapter
            </button>
            <button onClick={onReplace} disabled={uploading} title="Upload a new textbook and re-detect chapters"
              className="h-9 px-3 bg-white ring-1 ring-black/5 shadow-sm hover:bg-zinc-50 hover:ring-black/10 text-zinc-700 rounded-md font-semibold text-xs flex items-center justify-center gap-1.5 transition-all shrink-0">
              {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              Replace
            </button>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-900/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-md shadow-xl relative flex flex-col animate-in fade-in zoom-in-95 duration-200">
            <div className="p-5 border-b border-zinc-100 flex justify-between items-center bg-zinc-50/50 rounded-t-lg shrink-0">
              <h3 className="text-lg font-semibold text-zinc-900">{editing ? 'Edit Chapter' : 'Add Chapter'}</h3>
              <button onClick={() => setModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-700 transition-colors p-1.5 hover:bg-zinc-100 rounded-md">
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-5 sm:p-6 overflow-y-auto custom-scrollbar space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">
                    Chapter Title <span className="text-red-500">*</span>
                  </label>
                  <input value={form.title} required autoFocus
                    onChange={e => setForm({ ...form, title: e.target.value })}
                    placeholder="e.g. 1. The Snake and the Mirror"
                    className="h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors" />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">
                      PDF Page From <span className="text-red-500">*</span>
                    </label>
                    <input type="number" min={1} max={totalPages || undefined} value={form.page_from} required
                      onChange={e => setForm({ ...form, page_from: e.target.value })}
                      className="h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">
                      PDF Page To <span className="text-red-500">*</span>
                    </label>
                    <input type="number" min={1} max={totalPages || undefined} value={form.page_to} required
                      onChange={e => setForm({ ...form, page_to: e.target.value })}
                      className="h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors" />
                  </div>
                </div>

                {rangeError ? (
                  <p className="text-[11px] font-medium text-red-600">{rangeError}</p>
                ) : Number.isInteger(fromNum) && Number.isInteger(toNum) && toNum >= fromNum ? (
                  <p className="text-[11px] font-medium text-emerald-700">
                    This chapter will have {toNum - fromNum + 1} page{toNum - fromNum ? 's' : ''}.
                  </p>
                ) : null}

                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Use the PDF&apos;s own page numbers - the &quot;page X of {totalPages || 'N'}&quot; your PDF viewer shows -
                  not the number printed on the page.
                </p>
              </div>
              <div className="p-5 border-t border-zinc-100 flex justify-end gap-3 bg-zinc-50/50 rounded-b-lg shrink-0">
                <button type="button" onClick={() => setModalOpen(false)} disabled={saving}
                  className="h-9 px-4 bg-white border border-zinc-200 text-zinc-700 rounded-md font-semibold text-xs hover:bg-zinc-50 transition-colors w-full sm:w-auto">
                  Cancel
                </button>
                <button type="submit" disabled={saving || !!rangeError}
                  className="h-9 px-6 bg-primary hover:bg-primary/90 disabled:bg-zinc-300 disabled:text-zinc-500 text-white rounded-md font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors w-full sm:w-auto min-w-[120px]">
                  {saving ? <Loader2 className="size-3.5 animate-spin shrink-0" /> : <Save className="size-3.5 shrink-0" />}
                  {saving ? 'Saving...' : (editing ? 'Save Changes' : 'Add Chapter')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// =====================================================================
//  MIDDLE - PDF viewer
//   The chapter PDF is behind the /api auth gate, so we FETCH it as a
//   blob (interceptor adds the token) and point the iframe at it.
//   The URL carries a version (updated_at + page range) and the request
//   skips the HTTP cache - otherwise an edited chapter kept showing the
//   OLD slice, which is why edits looked like they didn't work.
// =====================================================================
function DocumentPanel({ chapter }) {
  const [url, setUrl]      = useState(null);   // blob URL (iframe + "open full screen")
  const [blob, setBlob]    = useState(null);   // raw blob (our own canvas render)
  const [loading, setLoad] = useState(false);
  const [err, setErr]      = useState(false);
  // Desktop renders the PDF in an <iframe>; phones/tablets draw it themselves.
  // Recompute on resize so rotating a phone / responsive testing picks the right path.
  const [inline, setInline] = useState(() => supportsInlinePdf());

  useEffect(() => {
    const onResize = () => setInline(supportsInlinePdf());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const chapterId = chapter?.id ?? null;
  const version = chapter ? `${chapter.updated_at || ''}_${chapter.page_from || ''}_${chapter.page_to || ''}` : '';

  useEffect(() => {
    if (!chapterId) { setUrl(null); setBlob(null); setErr(false); return; }
    let cancelled = false;
    let objUrl = null;
    setLoad(true); setErr(false); setUrl(null); setBlob(null);

    fetch(`${API_BASE_URL}/admin/syllabus/chapter/${chapterId}/pdf?v=${encodeURIComponent(version)}`, { cache: 'no-store' })
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
      .then(b => {
        if (cancelled) return;
        objUrl = URL.createObjectURL(b);
        setUrl(objUrl);
        setBlob(b);
      })
      .catch(() => { if (!cancelled) setErr(true); })
      .finally(() => { if (!cancelled) setLoad(false); });

    return () => { cancelled = true; if (objUrl) URL.revokeObjectURL(objUrl); };
  }, [chapterId, version]);

  if (!chapter) {
    return (
      <div className="bg-white rounded-lg ring-1 ring-black/5 border-dashed shadow-sm flex items-center justify-center min-h-[500px] xl:min-h-[600px] w-full flex-1">
        <p className="text-zinc-400 font-medium text-sm">Select a chapter from the list.</p>
      </div>
    );
  }

  const openFull = () => { if (url) window.open(url, '_blank'); };

  return (
    <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm flex flex-col min-h-[500px] xl:min-h-[600px] flex-1 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 border-b border-zinc-100 bg-zinc-50/50 gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="size-4 text-primary shrink-0" />
          <h3 className="font-semibold text-sm text-zinc-900 truncate">{chapter.title}</h3>
        </div>
        <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
          {pageLabel(chapter.page_from, chapter.page_to) && (
            <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mr-1">
              {pageLabel(chapter.page_from, chapter.page_to)}
            </span>
          )}
          <button onClick={openFull} disabled={!url} title="Open full screen"
            className="size-8 inline-flex items-center justify-center text-zinc-500 hover:text-primary hover:bg-primary/10 disabled:text-zinc-300 disabled:hover:bg-transparent rounded-md transition-colors bg-white ring-1 ring-black/5 shadow-sm">
            <Maximize2 className="size-4" />
          </button>
        </div>
      </div>
      <div className="bg-zinc-100/50 flex-1 flex flex-col w-full">
        {loading ? (
          <div className="flex-1 flex items-center justify-center min-h-[500px]">
            <Loader2 className="animate-spin size-7 text-primary" />
          </div>
        ) : err ? (
          <div className="flex-1 flex items-center justify-center min-h-[500px] p-8 text-center">
            <p className="text-sm text-zinc-500 font-medium">Could not load this chapter&apos;s PDF.</p>
          </div>
        ) : !url ? null : inline ? (
          <iframe key={`${chapterId}-${version}`} src={url} title={chapter.title}
            className="w-full h-full border-0 min-h-[500px]" />
        ) : (
          <PdfCanvas key={`${chapterId}-${version}`} blob={blob} />
        )}
      </div>
    </div>
  );
}

// =====================================================================
//  PdfCanvas - draws the chapter PDF page-by-page onto <canvas>, for
//  devices that can't show a PDF inside an <iframe> (most phones/tablets).
//  Pages render lazily as they scroll into view, so a long chapter stays
//  light on memory.
// =====================================================================
function PdfCanvas({ blob }) {
  const scrollRef = useRef(null);
  const hostRef   = useRef(null);
  const [status, setStatus] = useState('loading'); // loading | ok | error

  useEffect(() => {
    if (!blob) return;
    let cancelled = false;
    let pdfDoc = null;
    let observer = null;
    const host = hostRef.current;
    const scroller = scrollRef.current;
    if (host) host.innerHTML = '';
    setStatus('loading');

    (async () => {
      try {
        const pdfjsLib = await getPdfLib();
        if (cancelled) return;
        const buf = await blob.arrayBuffer();
        if (cancelled) return;
        pdfDoc = await pdfjsLib.getDocument({ data: buf }).promise;
        if (cancelled || !host) return;

        const hostW = Math.min(host.clientWidth || 700, 1100);
        const dpr   = Math.min(window.devicePixelRatio || 1, 2);

        // Render a page onto its placeholder only once it nears the viewport.
        observer = new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const slot = entry.target;
            observer.unobserve(slot);
            if (slot.dataset.done === '1') return;
            slot.dataset.done = '1';
            const pageNum = Number(slot.dataset.page);
            pdfDoc.getPage(pageNum).then((page) => {
              if (cancelled) return;
              const base = page.getViewport({ scale: 1 });
              const viewport = page.getViewport({ scale: (hostW / base.width) * dpr });
              const canvas = document.createElement('canvas');
              canvas.width  = Math.ceil(viewport.width);
              canvas.height = Math.ceil(viewport.height);
              canvas.style.width  = '100%';
              canvas.style.height = 'auto';
              canvas.className = 'block w-full';
              slot.innerHTML = '';
              slot.appendChild(canvas);
              return page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            }).catch(() => { /* leave the sized placeholder in place */ });
          });
        }, { root: scroller, rootMargin: '400px 0px' });

        // One pre-sized placeholder per page, so the scrollbar is right before
        // anything paints and lazy loading has real targets to watch.
        for (let n = 1; n <= pdfDoc.numPages; n++) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const slot = document.createElement('div');
          slot.dataset.page = String(n);
          slot.className = 'w-full mb-2 rounded bg-white shadow-sm overflow-hidden';
          slot.style.aspectRatio = `${base.width} / ${base.height}`;
          host.appendChild(slot);
          observer.observe(slot);
        }
        if (!cancelled) setStatus('ok');
      } catch (e) {
        console.error('Inline PDF render failed:', e);
        if (!cancelled) setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
      try { observer && observer.disconnect(); } catch (_) {}
      try { pdfDoc && pdfDoc.destroy(); } catch (_) {}
    };
  }, [blob]);

  return (
    <div ref={scrollRef} className="h-[75vh] max-h-[820px] min-h-[420px] overflow-y-auto custom-scrollbar">
      {status === 'loading' && (
        <div className="py-12 flex items-center justify-center">
          <Loader2 className="animate-spin size-7 text-primary" />
        </div>
      )}
      {status === 'error' && (
        <div className="py-12 px-6 text-center">
          <p className="text-sm text-zinc-500 font-medium">
            Couldn&apos;t display this chapter inline. Tap the full-screen button above to open the PDF.
          </p>
        </div>
      )}
      <div ref={hostRef} className="p-2" />
    </div>
  );
}

// =====================================================================
//  RIGHT - Keywords  (Term + Definition + Example)
// =====================================================================
function KeywordsPanel({ chapter, canEdit }) {
  const [keywords, setKeywords] = useState([]);
  const [loading, setLoading]   = useState(false);
  const [query, setQuery]       = useState('');
  const [adding, setAdding]     = useState(false);
  const [newTerm, setNewTerm]   = useState('');
  const [newDef, setNewDef]     = useState('');
  const [newExample, setNewEx]  = useState('');

  // --- inline edit of an existing keyword ---
  const [editId, setEditId]         = useState(null);
  const [editTerm, setEditTerm]     = useState('');
  const [editDef, setEditDef]       = useState('');
  const [editExample, setEditEx]    = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const chapterId = chapter?.id ?? null;

  const load = useCallback(async () => {
    if (!chapterId) { setKeywords([]); return; }
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/syllabus/chapter/${chapterId}/keywords`);
      const d = await res.json();
      setKeywords(Array.isArray(d) ? d : []);
    } catch (e) { console.error(e); }
    setLoading(false);
  }, [chapterId]);

  useEffect(() => { load(); setAdding(false); setQuery(''); setEditId(null); }, [load]);

  const filtered = useMemo(() => {
    if (!query.trim()) return keywords;
    const q = query.toLowerCase();
    return keywords.filter(k =>
      (k.term || '').toLowerCase().includes(q) ||
      (k.definition || '').toLowerCase().includes(q) ||
      (k.example || '').toLowerCase().includes(q));
  }, [keywords, query]);

  const resetForm = () => { setNewTerm(''); setNewDef(''); setNewEx(''); };

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!newTerm.trim() || !newDef.trim()) return;
    try {
      const res = await fetch(`${API_BASE_URL}/admin/syllabus/chapter/${chapterId}/keywords`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ term: newTerm.trim(), definition: newDef.trim(), example: newExample.trim() || null })
      });
      if (!res.ok) throw new Error('Could not add keyword');
      resetForm(); setAdding(false);
      load();
    } catch (e2) { alert(e2.message); }
  };

  const openEdit = (k) => {
    setAdding(false);
    setEditId(k.id);
    setEditTerm(k.term || '');
    setEditDef(k.definition || '');
    setEditEx(k.example || '');
  };
  const cancelEdit = () => { setEditId(null); setSavingEdit(false); };
  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!editTerm.trim() || !editDef.trim()) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/syllabus/keywords/${editId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ term: editTerm.trim(), definition: editDef.trim(), example: editExample.trim() || null })
      });
      if (!res.ok) throw new Error('Could not update keyword');
      cancelEdit();
      load();
    } catch (e2) { alert(e2.message); }
    setSavingEdit(false);
  };

  const handleDelete = async (id) => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/syllabus/keywords/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      load();
    } catch (e) { alert(e.message); }
  };

  return (
    <div className="bg-white rounded-lg ring-1 ring-black/5 shadow-sm flex flex-col h-full max-h-[800px] overflow-hidden">
      <div className="flex items-center justify-between p-4 border-b border-zinc-100 bg-zinc-50/50 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Tag className="size-4 text-primary shrink-0" />
          <h3 className="font-semibold text-sm text-zinc-900 truncate">Keywords</h3>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider bg-white ring-1 ring-black/5 px-2 py-0.5 rounded">
            {keywords.length} items
          </span>
          {canEdit && chapter && (
            <button onClick={() => { setAdding(a => !a); if (adding) resetForm(); setEditId(null); }}
              className="size-7 bg-primary/10 text-primary hover:bg-primary/20 rounded-md flex items-center justify-center transition-colors">
              {adding ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
            </button>
          )}
        </div>
      </div>

      {!chapter ? (
        <div className="p-8 text-center h-full flex flex-col justify-center">
          <p className="text-sm text-zinc-400 font-medium">Select a chapter.</p>
        </div>
      ) : (
        <div className="flex flex-col flex-1 p-3 overflow-hidden">
          {canEdit && adding && (
            <form onSubmit={handleAdd} className="bg-zinc-50 ring-1 ring-inset ring-black/5 rounded-md p-3 mb-4 space-y-2.5 shrink-0">
              <div className="space-y-1">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">
                  Keyword / Term <span className="text-red-500">*</span>
                </label>
                <input value={newTerm} onChange={e => setNewTerm(e.target.value)} required
                  placeholder="e.g. Photosynthesis"
                  className="h-8 w-full bg-white border border-zinc-200 rounded-md px-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors" />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">
                  Definition <span className="text-red-500">*</span>
                </label>
                <textarea value={newDef} onChange={e => setNewDef(e.target.value)} required rows={2}
                  placeholder="What the term means"
                  className="w-full bg-white border border-zinc-200 rounded-md px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors resize-y leading-relaxed" />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Example</label>
                <textarea value={newExample} onChange={e => setNewEx(e.target.value)} rows={2}
                  placeholder="A sentence or case that illustrates it"
                  className="w-full bg-white border border-zinc-200 rounded-md px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors resize-y leading-relaxed" />
              </div>
              <button type="submit" disabled={!newTerm.trim() || !newDef.trim()}
                className="h-8 w-full bg-primary hover:bg-primary/90 disabled:bg-zinc-300 disabled:text-zinc-500 text-white rounded-md font-semibold text-xs transition-colors shadow-sm mt-1">
                Add Keyword
              </button>
            </form>
          )}

          <div className="relative mb-3 shrink-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 size-3.5" />
            <input value={query} onChange={e => setQuery(e.target.value)}
              placeholder="Search keywords..."
              className="h-8 w-full bg-white border border-zinc-200 rounded-md pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors" />
          </div>

          <div className="overflow-y-auto custom-scrollbar flex-1 space-y-2 pb-2">
            {loading ? (
              <div className="py-10 text-center"><Loader2 className="animate-spin size-6 text-primary mx-auto" /></div>
            ) : filtered.length === 0 ? (
              <p className="py-10 text-center text-sm text-zinc-400 font-medium">
                {keywords.length === 0 ? 'No keywords yet.' : 'No matches found.'}
              </p>
            ) : filtered.map(k => (
              editId === k.id ? (
                /* inline edit form (replaces the card while editing) */
                <form key={k.id} onSubmit={handleUpdate}
                  className="bg-zinc-50 ring-1 ring-inset ring-primary/20 rounded-md p-3 space-y-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">
                      Keyword / Term <span className="text-red-500">*</span>
                    </label>
                    <input value={editTerm} onChange={e => setEditTerm(e.target.value)} required autoFocus
                      className="h-8 w-full bg-white border border-zinc-200 rounded-md px-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">
                      Definition <span className="text-red-500">*</span>
                    </label>
                    <textarea value={editDef} onChange={e => setEditDef(e.target.value)} required rows={2}
                      className="w-full bg-white border border-zinc-200 rounded-md px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors resize-y leading-relaxed" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Example</label>
                    <textarea value={editExample} onChange={e => setEditEx(e.target.value)} rows={2}
                      className="w-full bg-white border border-zinc-200 rounded-md px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors resize-y leading-relaxed" />
                  </div>
                  <div className="flex gap-2 pt-0.5">
                    <button type="button" onClick={cancelEdit} disabled={savingEdit}
                      className="h-8 flex-1 bg-white border border-zinc-200 text-zinc-700 rounded-md font-semibold text-xs hover:bg-zinc-50 transition-colors">
                      Cancel
                    </button>
                    <button type="submit" disabled={savingEdit || !editTerm.trim() || !editDef.trim()}
                      className="h-8 flex-1 bg-primary hover:bg-primary/90 disabled:bg-zinc-300 disabled:text-zinc-500 text-white rounded-md font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors shadow-sm">
                      {savingEdit ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                      {savingEdit ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </form>
              ) : (
              <div key={k.id} className="group bg-white ring-1 ring-black/5 rounded-md p-3 flex items-start gap-3 hover:ring-black/10 transition-shadow">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm text-zinc-900 leading-tight break-words">{k.term}</p>
                  {k.definition && <p className="text-xs text-zinc-500 mt-1 leading-relaxed break-words">{k.definition}</p>}
                  {k.example && (
                    <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed break-words bg-zinc-50 ring-1 ring-inset ring-black/5 rounded px-2 py-1">
                      <span className="font-semibold text-zinc-600">Example: </span>
                      <span className="text-zinc-500 italic">{k.example}</span>
                    </p>
                  )}
                </div>
                {canEdit && (
                  <div className="flex items-center gap-1 shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    <button onClick={() => openEdit(k)} title="Edit keyword"
                      className="p-1.5 text-zinc-300 hover:text-primary hover:bg-primary/5 rounded-md transition-colors">
                      <Edit className="size-3.5" />
                    </button>
                    <button onClick={() => handleDelete(k.id)} title="Delete keyword"
                      className="p-1.5 text-zinc-300 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                )}
              </div>
              )
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// =====================================================================
//  SubjectIndexHelp - "How to use" guide
// =====================================================================
const GUIDES = {
  manage: {
    title: 'Subject Index',
    steps: [
      ['1 - Upload the textbook', 'Upload the subject PDF. Chapters are read from the book\'s contents page and each one is split out automatically - an Index entry first, then every chapter with its pages.'],
      ['2 - Pages are PDF pages', 'All page numbers here are the PDF\'s own pages (page X of N in a PDF viewer), not the numbers printed in the book. The printed contents page is converted to PDF pages for you.'],
      ['3 - Fix a bad split', 'If a lesson was merged, missed or cut wrong, Edit its title and PDF pages, or use Add Chapter to create one. Delete removes a wrong entry. The viewer updates as soon as you save.'],
      ['4 - Read a chapter', 'Click a chapter to see only its pages in the middle viewer; the maximize button opens it full-screen.'],
      ['5 - Keywords', 'On the right, add a term with its definition and an example for the selected chapter - students see these on their side.'],
    ],
    note: 'Replace uploads a new textbook and rebuilds the whole chapter list (existing chapters, keywords and lesson periods are replaced). Lesson Periods (top-right) is where you set the teaching schedule.'
  },
  view: {
    title: 'Subject Index',
    steps: [
      ['1 - Chapters', 'The left list is the book\'s chapters, each with the PDF pages it covers.'],
      ['2 - Read a chapter', 'Click one to see just its pages in the viewer; use maximize for a full-screen read.'],
      ['3 - Keywords', 'The right panel lists the chapter\'s key terms with definitions and examples - search to find one quickly.'],
    ],
    note: 'This is a read-only view - the textbook, chapters and keywords are set up by teachers.'
  }
};

function SubjectIndexHelp({ canEdit = false, className = '' }) {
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