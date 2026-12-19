import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { usePermissions } from '../../Screens/PermissionsContext';
import { API_BASE_URL } from '../../apiConfig';
import {
  Image as ImageIcon, Video, Plus, Trash2, Download, ChevronLeft,
  Calendar, X, Play, Loader2, Search, Album as AlbumIcon,
  HelpCircle, ShieldCheck, Edit, Clock, User
} from 'lucide-react';

// =====================================================================
//  Helpers
// =====================================================================

const mediaUrl = (id, download = false) =>
  `${API_BASE_URL}/admin/gallery/media/${id}${download ? '?download=1' : ''}`;

// Media lives behind the /api auth gate, so a native <img src>/<video src>
// (which sends no Authorization header) 401s. These helpers FETCH the bytes
// (the auth interceptor adds the token), then expose a local object URL.
function useAuthedMedia(id) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (id == null) return;
    let revoked = false;
    let objUrl = null;
    fetch(mediaUrl(id))
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
      .then(blob => {
        if (revoked) return;
        objUrl = URL.createObjectURL(blob);
        setUrl(objUrl);
      })
      .catch(() => { if (!revoked) setUrl(null); });
    return () => { revoked = true; if (objUrl) URL.revokeObjectURL(objUrl); };
  }, [id]);
  return url;
}

function AuthedImage({ id, className, alt = '', onError }) {
  const url = useAuthedMedia(id);
  if (!url) return <div className={`${className} bg-zinc-100 animate-pulse`} />;
  return <img src={url} className={className} alt={alt} onError={onError} />;
}

function AuthedVideoThumb({ id, className }) {
  const url = useAuthedMedia(id);
  if (!url) return <div className={`${className} bg-zinc-100 animate-pulse`} />;
  return <VideoThumb src={url} className={className} />;
}

// Fetch a protected media item as a blob and trigger a browser download.
// (A native <a href> would send no token and 401.)
async function authedDownload(id, filenameHint) {
  try {
    const res = await fetch(mediaUrl(id, true));
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    let filename = filenameHint || `media-${id}`;
    const cd = res.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename="?([^"]+)"?/);
    if (m) filename = m[1];
    const obj = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = obj; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(obj);
  } catch (e) {
    alert('Download failed.');
  }
}

const fmtDMY = (val) => {
  if (!val) return '\u2014';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '\u2014';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
};

// Date + time in IST, for the "created by" / "latest upload" lines on a card.
const fmtDateTimeIST = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true
  });
};

const MONTHS = [
  { value: '1', label: 'January' },   { value: '2', label: 'February' },
  { value: '3', label: 'March' },     { value: '4', label: 'April' },
  { value: '5', label: 'May' },       { value: '6', label: 'June' },
  { value: '7', label: 'July' },      { value: '8', label: 'August' },
  { value: '9', label: 'September' }, { value: '10', label: 'October' },
  { value: '11', label: 'November' }, { value: '12', label: 'December' }
];

const COVER_GRADIENTS = [
  'from-rose-400 to-orange-300',
  'from-sky-400 to-indigo-400',
  'from-emerald-400 to-teal-400',
  'from-violet-400 to-fuchsia-400',
  'from-amber-400 to-pink-400',
  'from-cyan-400 to-blue-500'
];
const hashStr = (s) => {
  let h = 0;
  for (let i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) | 0;
  return Math.abs(h);
};

function VideoThumb({ src, className }) {
  const ref = useRef(null);
  const seekToFrame = useCallback(() => {
    const v = ref.current;
    if (!v) return;
    const d = v.duration;
    try {
      if (d && isFinite(d) && d > 0) {
        v.currentTime = Math.min(Math.max(d * 0.2, 0.1), d - 0.05);
      } else {
        v.currentTime = 0.1;
      }
    } catch { }
  }, []);

  return (
    <video
      ref={ref}
      src={src}
      muted
      playsInline
      preload="metadata"
      tabIndex={-1}
      onLoadedMetadata={seekToFrame}
      className={className}
    />
  );
}

function DefaultCover({ title }) {
  const grad = COVER_GRADIENTS[hashStr(title || '') % COVER_GRADIENTS.length];
  const initial = (title || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <div className={`w-full h-full bg-gradient-to-br ${grad} flex items-center justify-center transition-transform duration-500 group-hover:scale-105`}>
      <span className="text-white/90 text-4xl font-bold drop-shadow-sm select-none">{initial}</span>
    </div>
  );
}

function AlbumCover({ album }) {
  const [imgError, setImgError] = useState(false);
  if (album.cover_type === 'photo' && album.cover_id != null && !imgError) {
    return (
      <AuthedImage
        id={album.cover_id}
        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
        alt={album.title}
        onError={() => setImgError(true)}
      />
    );
  }
  return <DefaultCover title={album.title} />;
}

// =====================================================================
//  MAIN GALLERY COMPONENT
// =====================================================================
export default function Gallery() {
  const { user } = useAuth();
  const { can } = usePermissions();
  const [viewingAlbum, setViewingAlbum] = useState(null);
  const [albums, setAlbums] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [downloading, setDownloading] = useState(false);
  const [editingAlbum, setEditingAlbum] = useState(null);

  const canCreate = can('Gallery', 'edit');
  // Renaming / deleting a whole folder is Super Admin only (matches the backend).
  const canManageAlbum = (user?.role === 'Super Admin') || (user?.role === 'Developer');

  const fetchAlbums = useCallback(async () => {
    if (!user?.institutionId) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/gallery/${user.institutionId}`);
      const data = await res.json();
      setAlbums(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error('Fetch albums error:', e);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => { fetchAlbums(); }, [fetchAlbums]);

  // Derive unique years from the available albums for the Year filter
  const availableYears = useMemo(() => {
    const years = albums.map(a => new Date(a.event_date).getFullYear());
    return [...new Set(years)].sort((a, b) => b - a);
  }, [albums]);

  const filteredAlbums = useMemo(() => {
    return albums.filter(a => {
      const d = new Date(a.event_date);
      if (search && !a.title.toLowerCase().includes(search.toLowerCase())) return false;
      if (monthFilter !== 'all' && (d.getMonth() + 1) !== Number(monthFilter)) return false;
      if (yearFilter !== 'all' && d.getFullYear() !== Number(yearFilter)) return false;
      return true;
    });
  }, [albums, search, monthFilter, yearFilter]);

  const clearFilters = () => {
    setMonthFilter('all');
    setYearFilter('all');
  };

  const filtersDirty = monthFilter !== 'all' || yearFilter !== 'all';

  // Download the gallery as a ZIP of album folders. The export endpoint is
  // behind the /api gate, so a plain link would 401 — fetch it as a blob
  // (token attached by the interceptor) and save that. Scope follows the Year
  // filter: a specific year (folders = Album/file), or 'all' (folders nested
  // Year/Album/file). Photos + videos can't go in a spreadsheet, so ZIP is
  // the format that preserves the album folder structure.
  const handleDownload = useCallback(async () => {
    if (!user?.institutionId) return;
    setDownloading(true);
    try {
      const params = new URLSearchParams();
      params.set('year', yearFilter); // a year, or 'all'
      const res = await fetch(
        `${API_BASE_URL}/admin/gallery/${user.institutionId}/export?${params.toString()}`);
      if (!res.ok) throw new Error('Could not generate the ZIP file.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = yearFilter === 'all' ? 'Gallery_AllYears.zip' : `Gallery_${yearFilter}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) { alert(e.message || 'Download failed.'); }
    setDownloading(false);
  }, [user, yearFilter]);

  // Delete an ENTIRE folder (all its photos + videos). Super Admin only.
  const handleDeleteAlbum = async (album, e) => {
    e?.stopPropagation();
    if (!window.confirm(`Delete the entire "${album.title}" album? All ${album.item_count} item(s) in it will be permanently removed.`)) return;
    try {
      const res = await fetch(`${API_BASE_URL}/admin/gallery/album/${user.institutionId}/${encodeURIComponent(album.title)}`, { method: 'DELETE' });
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'Delete failed.'); }
      fetchAlbums();
    } catch (e2) { alert(e2.message); }
  };

  if (viewingAlbum) {
    return (
      <AlbumDetail
        albumTitle={viewingAlbum}
        onBack={() => { setViewingAlbum(null); fetchAlbums(); }}
      />
    );
  }

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-6 animate-in fade-in duration-500">
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-2">
        <div className="flex flex-col">
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight">Gallery</h1>
          <p className="text-sm text-zinc-500 mt-1 max-w-[56ch]">Memories and events captured in time.</p>
        </div>
        <div className="flex flex-row items-center gap-2 w-full sm:w-auto">
          <GalleryHelp />
          <div className="relative flex-1 sm:w-64">
            <Search className="size-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              placeholder="Search albums..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-md border border-zinc-200 bg-white pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors shadow-sm"
            />
          </div>
          {canCreate && <CreateAlbumModal onCreated={fetchAlbums} />}
        </div>
      </header>

      <div className="flex flex-col sm:flex-row sm:items-center gap-2 bg-zinc-50/50 p-2 sm:p-2.5 rounded-md ring-1 ring-black/5 mb-4">
        <span className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider pl-1 shrink-0">
          <Calendar className="size-3.5" /> Filter by Date
        </span>
        <div className="grid grid-cols-2 sm:flex sm:flex-row gap-2 w-full sm:w-auto">
          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="h-9 w-full sm:w-44 rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors shadow-sm cursor-pointer">
            <option value="all">All Years</option>
            {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="h-9 w-full sm:w-44 rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-700 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors shadow-sm cursor-pointer">
            <option value="all">All Months</option>
            {MONTHS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          {filtersDirty && (
            <button
              onClick={clearFilters}
              className="col-span-2 sm:col-span-1 h-9 px-3 rounded-md border border-zinc-200 bg-white text-xs font-semibold text-zinc-600 hover:bg-zinc-50 transition-colors shrink-0">
              Clear
            </button>
          )}
        </div>

        {/* Download the gallery as a ZIP of album folders, driven by the Year
            filter: a year -> that year (Album/file); All Years -> Year/Album/file. */}
        <button
          onClick={handleDownload}
          disabled={downloading}
          title={yearFilter === 'all'
            ? 'Download every album, foldered by year'
            : `Download the ${yearFilter} albums`}
          className="w-full sm:w-auto sm:ml-auto h-9 px-4 bg-primary hover:bg-primary/90 disabled:bg-zinc-300 disabled:text-zinc-500 text-white rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-colors shrink-0">
          {downloading ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          {downloading
            ? 'Zipping...'
            : (yearFilter === 'all' ? 'Download All (ZIP)' : `Download ${yearFilter} (ZIP)`)}
        </button>
      </div>

      {loading ? (
        <div className="h-64 flex items-center justify-center">
          <Loader2 className="animate-spin text-primary size-8" />
        </div>
      ) : filteredAlbums.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
          {filteredAlbums.map(album => (
            <div
              key={`${album.title}-${album.event_date}`}
              onClick={() => setViewingAlbum(album.title)}
              className="group bg-white rounded-lg ring-1 ring-black/5 overflow-hidden shadow-sm hover:ring-zinc-300 transition-all cursor-pointer flex flex-col"
            >
              <div className="aspect-video relative overflow-hidden bg-zinc-100 border-b border-zinc-100">
                <AlbumCover album={album} />
                <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-sm px-2 py-1 rounded-md text-[10px] font-semibold text-zinc-700 shadow-sm ring-1 ring-black/5">
                  {album.item_count} ITEMS
                </div>
                {/* Edit / Delete the whole folder — top-right corner (Super Admin). */}
                {canManageAlbum && (
                  <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={(e) => { e.stopPropagation(); setEditingAlbum(album); }}
                      title="Edit folder name / date"
                      className="size-8 bg-white/95 hover:bg-white text-zinc-600 hover:text-primary rounded-md shadow-sm ring-1 ring-black/5 flex items-center justify-center transition-colors">
                      <Edit className="size-3.5" />
                    </button>
                    <button
                      onClick={(e) => handleDeleteAlbum(album, e)}
                      title="Delete entire folder"
                      className="size-8 bg-white/95 hover:bg-white text-zinc-600 hover:text-red-600 rounded-md shadow-sm ring-1 ring-black/5 flex items-center justify-center transition-colors">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                )}
              </div>
              <div className="p-4 sm:p-5">
                <h3 className="font-semibold text-zinc-900 text-sm leading-tight truncate">{album.title}</h3>
                <div className="flex items-center gap-1.5 mt-1.5 text-zinc-500">
                  <Calendar className="size-3.5" />
                  <span className="text-[11px] font-medium">{fmtDMY(album.event_date)}</span>
                </div>
                {(album.created_by_name || album.created_at || album.last_upload_at) && (
                  <div className="mt-2.5 pt-2.5 border-t border-zinc-100 space-y-1">
                    {(album.created_by_name || album.created_at) && (
                      <div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                        <User className="size-3 shrink-0" />
                        <span className="truncate">
                          {album.created_by_name ? `By ${album.created_by_name}` : 'Created'}
                          {album.created_at ? ` \u00b7 ${fmtDateTimeIST(album.created_at)}` : ''}
                        </span>
                      </div>
                    )}
                    {album.last_upload_at && album.last_upload_at !== album.created_at && (
                      <div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                        <Clock className="size-3 shrink-0" />
                        <span className="truncate">
                          Latest{album.last_upload_by_name ? ` by ${album.last_upload_by_name}` : ''} \u00b7 {fmtDateTimeIST(album.last_upload_at)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center">
          <AlbumIcon className="size-10 text-zinc-300 mb-3" />
          <p className="text-zinc-500 text-sm font-medium">No albums found for this period. Create your first one!</p>
        </div>
      )}

      {editingAlbum && (
        <EditAlbumModal
          album={editingAlbum}
          onClose={() => setEditingAlbum(null)}
          onSaved={() => { setEditingAlbum(null); fetchAlbums(); }}
        />
      )}
    </div>
  );
}

function AlbumDetail({ albumTitle, onBack }) {
  const { user } = useAuth();
  const { can } = usePermissions();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [selectedMedia, setSelectedMedia] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [uploading, setUploading] = useState(false);

  const canEdit = can('Gallery', 'edit');
  const canDelete = can('Gallery', 'delete');

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/admin/gallery/album/${user.institutionId}/${encodeURIComponent(albumTitle)}`);
      const data = await res.json();
      setItems(Array.isArray(data) ? data : []);
    } catch (e) { console.error('Fetch items error:', e); }
    setLoading(false);
  }, [user, albumTitle]);

  useEffect(() => { fetchItems(); }, [fetchItems]);

  const filteredItems = items.filter(i => filter === 'all' || i.file_type === filter);

  const handleDelete = async (id, e) => {
    e.stopPropagation();
    if (!window.confirm('Delete this item permanently?')) return;
    try {
      const res = await fetch(`${API_BASE_URL}/admin/gallery/${id}`, { method: 'DELETE' });
      if (res.ok) fetchItems();
    } catch (e) { alert('Delete failed'); }
  };

  const handleUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    try {
      const formData = new FormData();
      files.forEach(f => formData.append('media', f));   // multiple files, one request
      formData.append('title', albumTitle);
      formData.append('event_date', items[0]?.event_date || new Date().toISOString().split('T')[0]);
      formData.append('institutionId', user.institutionId);
      formData.append('adminId', user.id);

      const res = await fetch(`${API_BASE_URL}/admin/gallery/upload-multi`, { method: 'POST', body: formData });
      if (res.ok) fetchItems();
      else { const er = await res.json().catch(() => ({})); alert(er.error || 'Upload failed. A file may be too large (50 MB max each).'); }
    } catch (err) { alert('Network error'); }
    finally { setUploading(false); e.target.value = ''; }   // reset so the same files can be re-picked
  };

  // Download just THIS album as a ZIP. The album's event year scopes the
  // export; the backend returns a Year/Album tree, but a single album only
  // produces that one album's folder — same blob-fetch pattern.
  const handleDownloadAlbum = async () => {
    if (!user?.institutionId) return;
    setDownloading(true);
    try {
      const yr = items[0]?.event_date ? new Date(items[0].event_date).getFullYear() : null;
      const params = new URLSearchParams();
      params.set('year', yr ? String(yr) : 'all');
      const res = await fetch(
        `${API_BASE_URL}/admin/gallery/${user.institutionId}/export?${params.toString()}`);
      if (!res.ok) throw new Error('Could not generate the ZIP file.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Gallery_${yr || 'AllYears'}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) { alert(e.message || 'Download failed.'); }
    setDownloading(false);
  };

  return (
    <div className="w-full py-6 lg:py-8 px-4 sm:px-6 lg:px-8 xl:px-10 2xl:px-12 space-y-6 animate-in slide-in-from-bottom-2 duration-300">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors">
        <ChevronLeft className="size-4" /> Back to Gallery
      </button>
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <h2 className="text-lg font-semibold text-zinc-900 tracking-tight">{albumTitle}</h2>
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto">
          <div className="inline-flex bg-zinc-100/80 p-1 rounded-md overflow-x-auto w-full sm:w-auto">
            {['all', 'photo', 'video'].map(type => (
              <button
                key={type}
                onClick={() => setFilter(type)}
                className={`flex-1 sm:flex-none px-4 py-1.5 rounded text-[11px] font-semibold uppercase tracking-wider transition-colors whitespace-nowrap ${
                  filter === type ? 'bg-white text-zinc-900 shadow-sm ring-1 ring-black/5' : 'text-zinc-500 hover:text-zinc-700'
                }`}
              >
                {type}
              </button>
            ))}
          </div>
          <button
            onClick={handleDownloadAlbum}
            disabled={downloading}
            title="Download this album as a ZIP"
            className="h-9 w-full sm:w-auto bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:opacity-60 px-4 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-colors shrink-0">
            {downloading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            {downloading ? 'Zipping...' : 'Download (ZIP)'}
          </button>
          {canEdit && (
            <label className={`h-9 w-full sm:w-auto bg-primary hover:bg-primary/90 text-white px-4 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-colors shrink-0 ${uploading ? 'opacity-70 cursor-wait pointer-events-none' : 'cursor-pointer'}`}>
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              {uploading ? 'Uploading...' : 'Add Media'}
              <input type="file" accept="image/*,video/*" multiple className="hidden" onChange={handleUpload} disabled={uploading} />
            </label>
          )}
        </div>
      </div>

      {loading ? (
        <div className="h-64 flex items-center justify-center"><Loader2 className="animate-spin text-primary size-8" /></div>
      ) : filteredItems.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
          {filteredItems.map(item => (
            <div
              key={item.id}
              onClick={() => setSelectedMedia(item)}
              className="group relative aspect-square rounded-lg overflow-hidden bg-zinc-100 ring-1 ring-black/5 cursor-pointer hover:ring-zinc-300 transition-all"
            >
              {item.file_type === 'photo' ? (
                <AuthedImage id={item.id} className="w-full h-full object-cover transition-transform group-hover:scale-105 duration-300" alt="" />
              ) : (
                <>
                  <AuthedVideoThumb id={item.id} className="w-full h-full object-cover transition-transform group-hover:scale-105 duration-300" />
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="bg-white/15 p-2.5 rounded-full backdrop-blur-sm ring-1 ring-white/25">
                      <Play className="size-5 text-white fill-current" />
                    </div>
                  </div>
                </>
              )}
              <div className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                {canDelete && (
                  <button onClick={(e) => handleDelete(item.id, e)} title="Delete" className="p-1.5 bg-white/90 hover:bg-white text-zinc-600 hover:text-red-600 rounded-md shadow-sm ring-1 ring-black/5">
                    <Trash2 className="size-3.5" />
                  </button>
                )}
                <button
                  onClick={(e) => { e.stopPropagation(); authedDownload(item.id); }}
                  title="Download"
                  className="p-1.5 bg-white/90 hover:bg-white text-zinc-600 hover:text-primary rounded-md shadow-sm ring-1 ring-black/5">
                  <Download className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white p-12 rounded-lg ring-1 ring-black/5 border-dashed text-center flex flex-col items-center">
          <ImageIcon className="size-8 text-zinc-300 mb-3" />
          <p className="text-zinc-500 text-sm font-medium">No media found for this filter.</p>
        </div>
      )}

      {selectedMedia && (
        <Lightbox media={selectedMedia} onClose={() => setSelectedMedia(null)} />
      )}
    </div>
  );
}

// =====================================================================
//  Lightbox — full-screen viewer (fetches the media as a blob too)
// =====================================================================
function Lightbox({ media, onClose }) {
  const url = useAuthedMedia(media.id);
  return (
    <div className="fixed inset-0 z-50 bg-zinc-900/95 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8" onClick={onClose}>
      <button className="absolute top-4 sm:top-6 right-4 sm:right-6 p-2 text-zinc-400 hover:text-white bg-zinc-800/50 rounded-md"><X className="size-6" /></button>
      <div className="max-w-5xl w-full max-h-full flex items-center justify-center" onClick={e => e.stopPropagation()}>
        {!url ? (
          <Loader2 className="animate-spin text-white size-8" />
        ) : media.file_type === 'photo' ? (
          <img src={url} className="max-w-full max-h-[85vh] rounded-lg shadow-2xl object-contain" alt="" />
        ) : (
          <video controls autoPlay playsInline className="w-full rounded-lg shadow-2xl max-h-[85vh] outline-none">
            <source src={url} type={media.mime_type || 'video/mp4'} />
          </video>
        )}
      </div>
    </div>
  );
}

function CreateAlbumModal({ onCreated }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', date: new Date().toISOString().split('T')[0], files: [] });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.files.length) return alert('Select at least one photo or video.');
    setLoading(true);
    const formData = new FormData();
    form.files.forEach(f => formData.append('media', f));   // one or many, in one request
    formData.append('title', form.title);
    formData.append('event_date', form.date);
    formData.append('institutionId', user.institutionId);
    formData.append('adminId', user.id);

    try {
      const res = await fetch(`${API_BASE_URL}/admin/gallery/upload-multi`, { method: 'POST', body: formData });
      if (res.ok) {
        setOpen(false);
        onCreated();
        setForm({ title: '', date: new Date().toISOString().split('T')[0], files: [] });
      } else { const er = await res.json().catch(() => ({})); alert(er.error || 'Upload failed. A file may be too large (50 MB max each).'); }
    } catch (err) { alert('Failed to create'); }
    setLoading(false);
  };

  return (
    <>
      <button onClick={() => setOpen(true)} className="h-9 w-auto bg-primary hover:bg-primary/90 text-white px-3 sm:px-4 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-colors shrink-0">
        <Plus className="size-4" />
        <span className="hidden sm:inline">New Album</span>
        <span className="sm:hidden">New</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-lg w-full max-w-md p-6 shadow-xl relative animate-in fade-in duration-200">
            <button type="button" onClick={() => setOpen(false)} className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-700"><X className="size-5" /></button>
            <h2 className="text-lg font-semibold text-zinc-900 mb-6">Create Album</h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider block mb-1.5">Album Title <span className="text-accent">*</span></label>
                <input required placeholder="e.g. Annual Sports Day" className="h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40" value={form.title} onChange={e => setForm({...form, title: e.target.value})} />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider block mb-1.5">Event Date <span className="text-accent">*</span></label>
                <input type="date" required className="h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40" value={form.date} onChange={e => setForm({...form, date: e.target.value})} />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider block mb-1.5">Photos / Videos <span className="text-accent">*</span></label>
                <input type="file" required multiple accept="image/*,video/*" className="w-full text-sm text-zinc-500 file:mr-4 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-primary/10 file:text-primary hover:file:bg-primary/20 cursor-pointer" onChange={e => setForm({...form, files: Array.from(e.target.files || [])})} />
                {form.files.length > 0
                  ? <p className="text-[10px] text-zinc-500 mt-1.5">{form.files.length} file{form.files.length === 1 ? '' : 's'} selected. The newest photo becomes the cover; add more inside the album anytime.</p>
                  : <p className="text-[10px] text-zinc-400 mt-1.5">Pick one or many - you can select multiple photos and videos at once.</p>}
              </div>
              <div className="pt-2">
                <button disabled={loading} type="submit" className="h-9 w-full bg-primary hover:bg-primary/90 disabled:bg-zinc-300 disabled:text-zinc-500 text-white rounded-md font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors">
                  {loading ? <Loader2 className="size-4 animate-spin" /> : null}
                  {loading ? 'Creating...' : 'Create Album'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

// =====================================================================
//  EditAlbumModal — rename a whole folder + change its event date.
//  Applies across every photo / video in the album (Super Admin only).
// =====================================================================
function EditAlbumModal({ album, onClose, onSaved }) {
  const { user } = useAuth();
  const [title, setTitle] = useState(album.title || '');
  const [date, setDate] = useState(album.event_date ? String(album.event_date).slice(0, 10) : '');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim()) return alert('Folder name is required.');
    setSaving(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/admin/gallery/album/${user.institutionId}/${encodeURIComponent(album.title)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ new_title: title.trim(), new_event_date: date || null })
        }
      );
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Update failed.');
      onSaved();
    } catch (e2) { alert(e2.message); }
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-lg w-full max-w-md p-6 shadow-xl relative animate-in fade-in duration-200">
        <button type="button" onClick={onClose} className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-700"><X className="size-5" /></button>
        <h2 className="text-lg font-semibold text-zinc-900 mb-1 flex items-center gap-2"><Edit className="size-4 text-primary" /> Edit Album</h2>
        <p className="text-[11px] text-zinc-500 mb-6">Renaming updates the folder name and date for every photo and video inside it.</p>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider block mb-1.5">Folder Name <span className="text-accent">*</span></label>
            <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Annual Sports Day"
              className="h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40" />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider block mb-1.5">Event Date</label>
            <input type="date" value={date} onChange={e => setDate(e.target.value)}
              className="h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40" />
          </div>
          <div className="pt-2 flex gap-3">
            <button type="button" onClick={onClose} disabled={saving}
              className="h-9 flex-1 bg-white border border-zinc-200 text-zinc-700 rounded-md font-semibold text-xs hover:bg-zinc-50 transition-colors">Cancel</button>
            <button type="submit" disabled={saving}
              className="h-9 flex-1 bg-primary hover:bg-primary/90 disabled:bg-zinc-300 disabled:text-zinc-500 text-white rounded-md font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors">
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// =====================================================================
//  GalleryHelp — "How to use" guide.
//  Same button + modal theme as the Reports module's ReportsHelp, so the
//  help stays consistent across the app. Single guide.
// =====================================================================
const GALLERY_GUIDE = {
  title: 'Gallery',
  steps: [
    ['1 \u00b7 Albums', 'Each card is an album of photos and videos from an event \u2014 the cover, the item count and the event date show on the card. Click one to open it.'],
    ['2 \u00b7 Find an album', 'Search by title, or narrow by Year and Month (these are the event\u2019s calendar date, not the academic year). Clear resets the date filters.'],
    ['3 \u00b7 Create an album', 'If you can edit the Gallery, New Album makes one \u2014 give it a title and event date and pick a cover photo or video. More can be added afterwards.'],
    ['4 \u00b7 Inside an album', 'Add Media uploads more photos or videos, the All / Photo / Video tabs filter what you see, and clicking any tile opens it full-screen. Hover a tile to download or (with permission) delete it.'],
    ['5 \u00b7 Download', 'Download (ZIP) saves a real folder of files: a single album on its own, a chosen Year as Album/file, or All Years nested as Year/Album/file \u2014 handy for backups.'],
  ],
  note: 'Uploads are limited to about 50 MB per file. Adding media needs Gallery edit permission, and deleting a whole album is limited to the Super Admin \u2014 individual items can be removed by anyone with delete permission.'
};

function GalleryHelp({ className = '' }) {
  const [open, setOpen] = useState(false);
  const content = GALLERY_GUIDE;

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