import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Edit, UserMinus, X, Search, UserCircle2, BookOpen, Camera, AtSign, GraduationCap, ChevronDown, Eye, Download } from 'lucide-react';
import { API_BASE_URL } from '../apiConfig';

// Escape + open a print-ready A4 sheet (used by the Users list Download).
const _esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function openUsersPrint(html) {
  const w = window.open('', '_blank');
  if (!w) { alert('Please allow pop-ups to download / print the list.'); return; }
  w.document.open(); w.document.write(html); w.document.close();
}

// Natural, number-aware compare so "Class 2" sorts before "Class 10".
const _natCmp = (a, b) =>
  String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

// Pattern B helper: group the flat `classes` array (one row per
// className+section) by class name. A no-section class is a single row with
// section null/empty. Returns groups sorted naturally, each with its section
// rows sorted A,B,C… and a `hasSections` flag that drives whether a section
// dropdown is shown.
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

export default function UserTab({ data, fetchData, user }) {
  const [activeRoleTab, setActiveRoleTab] = useState('all');
  const [activeClass, setActiveClass]     = useState('');   // a real class id; the class filter is Student-only and has no "All Classes" option
  const [isModalOpen, setIsModalOpen]     = useState(false);
  const [editingUser, setEditingUser]     = useState(null);
  const [viewingUser, setViewingUser]     = useState(null); // read-only "Eye" detail view
  const [search, setSearch]               = useState('');
  const [errors, setErrors]               = useState({});   // per-field validation messages

  const emptyForm = {
    name: '', email: '', username: '', password: '', role: '',
    phone_no: '', roll_no: '', admission_no: '',
    class_id: '', section: '', status: 'active',
    dob: '', gender: '', address: '', profile_pic: '',
    subject_ids: [],
    // staff (Super Admin / Teacher / custom roles)
    aadhar_no: '', joining_date: '', prev_salary: '', present_salary: '', experience: '',
    // student
    pen_no: '', parent_name: '', admission_date: '',
    school_joined_date: '', school_joined_grade: '', tc_number: ''
  };
  const [form, setForm] = useState(emptyForm);

  // The Users tab lists ACTIVE users only. Inactive users live in the
  // Inactive tab; alumni in the Alumni screen.
  const activeUsers = useMemo(
    () => data.users.filter(u => (u.status || 'active').toLowerCase() === 'active'),
    [data.users]
  );

  // Role tabs follow whatever order `data.roles` arrives in. The backend
  // now returns roles already sorted by the saved role order (set on the
  // Roles screen), so these tabs match it automatically - and update the
  // moment the shared data refreshes after a reorder. Any role that only
  // shows up via user counts is appended at the end.
  const roleTabs = useMemo(() => {
    const counts = {};
    activeUsers.forEach(u => { counts[u.role] = (counts[u.role] || 0) + 1; });
    const knownRoles = data.roles.map(r => r.role_name);
    const merged = Array.from(new Set([...knownRoles, ...Object.keys(counts)]));
    return merged.map(r => ({ name: r, count: counts[r] || 0 }));
  }, [activeUsers, data.roles]);

  const classFilters = useMemo(() => {
    const counts = {};
    activeUsers.forEach(u => {
      if (u.class_id) counts[u.class_id] = (counts[u.class_id] || 0) + 1;
    });
    return (data.classes || []).map(c => ({
      id: c.id,
      label: `${c.className}${c.section ? ` - ${c.section}` : ''}`,
      count: counts[c.id] || 0
    }));
  }, [activeUsers, data.classes]);

  // The class filter is shown ONLY on the Student tab. (Removed the "All"
  // tab case - a class filter there mixed roll numbers across classes.)
  const showClassFilter = useMemo(() => {
    if (classFilters.length === 0) return false;
    return activeRoleTab.toLowerCase().includes('student');
  }, [classFilters, activeRoleTab]);

  // ---- Pattern B (class, then section) --------------------------------
  // The flat class list grouped by name, with a per-class-row student count.
  // `activeClass` still holds a single class_id, so all downstream filtering,
  // sorting and the printable list are completely unchanged - this only
  // changes HOW the class is chosen (a class dropdown, plus a section dropdown
  // that appears only when the chosen class actually has sections).
  const classGroups = useMemo(() => groupClassRows(data.classes), [data.classes]);
  const classCountById = useMemo(() => {
    const m = {};
    activeUsers.forEach(u => { if (u.class_id) m[u.class_id] = (m[u.class_id] || 0) + 1; });
    return m;
  }, [activeUsers]);
  const activeClassMeta = useMemo(() => {
    const c = (data.classes || []).find(x => String(x.id) === String(activeClass));
    return c ? { className: c.className, section: c.section || '' } : { className: '', section: '' };
  }, [data.classes, activeClass]);
  const activeGroup = useMemo(
    () => classGroups.find(g => g.className === activeClassMeta.className) || null,
    [classGroups, activeClassMeta]
  );
  // Pick a class name -> jump to its first section (or its sole no-section row).
  const pickFilterClassName = (className) => {
    const g = classGroups.find(x => x.className === className);
    if (g) setActiveClass(String(g.rows[0].id));
  };

  // Same grouping, used by the Create/Edit modal's Class Assignment field.
  const formClassMeta = useMemo(() => {
    const c = (data.classes || []).find(x => String(x.id) === String(form.class_id));
    return c ? { className: c.className, section: c.section || '' } : { className: '', section: '' };
  }, [data.classes, form.class_id]);
  const formGroup = useMemo(
    () => classGroups.find(g => g.className === formClassMeta.className) || null,
    [classGroups, formClassMeta]
  );
  // Picking a class in the modal sets BOTH the class_id (first section / sole
  // row) and the matching section string on the user record.
  const pickFormClassName = (className) => {
    const g = classGroups.find(x => x.className === className);
    if (!g) { setForm(f => ({ ...f, class_id: '', section: '' })); return; }
    const first = g.rows[0];
    setForm(f => ({ ...f, class_id: String(first.id), section: first.section || '' }));
  };
  const pickFormSectionId = (id) => {
    const row = (formGroup?.rows || []).find(r => String(r.id) === String(id));
    setForm(f => ({ ...f, class_id: String(id), section: row ? (row.section || '') : '' }));
  };

  // Keep a real class selected at all times (no "All Classes" option).
  // Defaults to the first class and re-points if the current one disappears.
  useEffect(() => {
    if (classFilters.length === 0) return;
    const stillValid = classFilters.some(c => String(c.id) === String(activeClass));
    if (!stillValid) setActiveClass(String(classFilters[0].id));
  }, [classFilters, activeClass]);

  const filteredUsers = useMemo(() => {
    const onStudentTab = activeRoleTab.toLowerCase().includes('student');
    let list = activeUsers;
    if (activeRoleTab !== 'all') list = list.filter(u => u.role === activeRoleTab);
    // Class filter only applies on the Student tab (where it's shown).
    if (onStudentTab && activeClass) {
      list = list.filter(u => String(u.class_id) === String(activeClass));
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(u =>
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q));
    }
    // Sorting:
    //  - Students  -> roll-number-wise (1, 2, 3 ...). A missing / non-numeric
    //    roll falls to the end of the student block, then alphabetical by name.
    //  - Everyone else (Teacher, Principal, Super Admin ...) -> alphabetical
    //    by name. They are given a running serial number (see `serialMap`)
    //    instead of a roll number.
    // In a mixed view (the "All" tab) students are listed first, followed by
    // the non-student users in alphabetical order.
    const isStudentRow = (u) => (u.role || '').toLowerCase().includes('student');
    const rollVal = (u) => {
      const n = parseInt(u.roll_no, 10);
      return isNaN(n) ? Number.POSITIVE_INFINITY : n;
    };
    return [...list].sort((a, b) => {
      const aStu = isStudentRow(a), bStu = isStudentRow(b);
      // Students come before non-students in a mixed list
      if (aStu !== bStu) return aStu ? -1 : 1;
      if (aStu && bStu) {
        // Both students -> roll-wise, then alphabetical as a tie-breaker
        const ra = rollVal(a), rb = rollVal(b);
        if (ra !== rb) return ra - rb;
        return (a.name || '').localeCompare(b.name || '');
      }
      // Both non-students -> purely alphabetical by name
      return (a.name || '').localeCompare(b.name || '');
    });
  }, [activeUsers, activeRoleTab, activeClass, search]);

  // Running serial number (1 - N) across EVERY row, in display order.
  // Shown as the first column everywhere EXCEPT the Student tab, where the
  // student's real roll number is shown instead. In the mixed "All" view we
  // show S.No (not roll) so classes don't all restart at roll 1.
  const serialMap = useMemo(() => {
    const map = {};
    let n = 0;
    filteredUsers.forEach(u => {
      n += 1;
      map[u.id] = n;
    });
    return map;
  }, [filteredUsers]);

  // YYYY-MM-DD for <input type="date"> values
  const isoDate = (v) => {
    if (!v) return '';
    const d = new Date(v);
    if (isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
  };

  // DD/MM/YYYY for read-only display
  const fmtDMY = (v) => {
    if (!v) return '-';
    const d = new Date(v);
    if (isNaN(d.getTime())) return '-';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getFullYear()}`;
  };

  // Money display -> Rs 30,000 (Indian grouping). Used by the read-only view.
  const fmtMoney = (v) => {
    if (v === null || v === undefined || v === '') return '-';
    const n = Number(v);
    if (isNaN(n)) return '-';
    return '\u20B9 ' + n.toLocaleString('en-IN');
  };

  const openAdd = () => {
    setEditingUser(null);
    setErrors({});
    setForm({ ...emptyForm, role: data.roles[0]?.role_name || '' });
    setIsModalOpen(true);
  };

  const openEdit = (u) => {
    setEditingUser(u);
    setErrors({});
    const subject_ids = (data.teacherSubjects && data.teacherSubjects[u.id]) || [];
    setForm({
      name: u.name || '', email: u.email || '', username: u.username || '',
      password: u.password || '', role: u.role || '',
      phone_no: u.phone_no || '', roll_no: u.roll_no || '', admission_no: u.admission_no || '',
      class_id: u.class_id || '', section: u.section || '', status: u.status || 'active',
      dob: isoDate(u.dob), gender: u.gender || '', address: u.address || '',
      profile_pic: u.profile_pic || '',
      subject_ids: subject_ids.map(String),
      // staff
      aadhar_no: u.aadhar_no || '',
      joining_date: isoDate(u.joining_date),
      prev_salary: u.prev_salary ?? '',
      present_salary: u.present_salary ?? '',
      experience: u.experience || '',
      // student
      pen_no: u.pen_no || '',
      parent_name: u.parent_name || '',
      admission_date: isoDate(u.admission_date),
      school_joined_date: isoDate(u.school_joined_date),
      school_joined_grade: u.school_joined_grade ?? '',
      tc_number: u.tc_number || ''
    });
    setIsModalOpen(true);
  };

  // Users are never hard-deleted from this screen — only set to Inactive.
  // They move to the Inactive tab (no login), but stay in the records and keep
  // their roll number for the year. Permanent deletion lives on the Inactive
  // and Alumni screens only, so the Users tab can't silently shrink the school.
  const handleSetInactive = async (u) => {
    if (u.role === 'Super Admin') return alert('The Super Admin account cannot be set to inactive.');
    if (!window.confirm(`Are you sure you want to set "${u.name}" to Inactive?\n\nThey will lose login access and move to the Inactive tab. Their roll number stays reserved for this academic year, and you can reactivate them any time.`)) return;
    const res = await fetch(`${API_BASE_URL}/admin/users/${u.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'inactive' })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.error || 'Failed to set the user inactive.');
    } else {
      fetchData();
    }
  };

  const handlePicChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Profile pictures are stored inline in the database, so they must stay
    // small to keep the app fast. Hard cap: 80 KB.
    if (file.size > 80 * 1024) {
      alert(`Profile picture must be 80 KB or smaller. This image is ${Math.ceil(file.size / 1024)} KB — please choose or compress a smaller one.`);
      e.target.value = '';   // let them re-pick the same file after compressing
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => setForm(f => ({ ...f, profile_pic: reader.result }));
    reader.readAsDataURL(file);
  };

  const isTeacherRole = form.role && form.role.toLowerCase().includes('teacher');
  const isStudentRole = form.role && form.role.toLowerCase().includes('student');
  // Employment block shows for EVERY non-student role - Super Admin, Teacher,
  // and any custom role we create. Custom roles get the SAME employment fields
  // as a teacher; the only teacher-only extra is the subject assignment
  // (the Teaching Assignments block below, gated by isTeacherRole).
  const isStaffRole   = form.role && !isStudentRole;

  // ------- Client-side validation (mirrors the backend rules) ---------
  const todayStr = () => new Date().toISOString().slice(0, 10);
  const validateForm = () => {
    const e = {};
    // Phone: 10 digits, no leading 0
    if (form.phone_no && !/^[1-9][0-9]{9}$/.test(form.phone_no))
      e.phone_no = 'Must be 10 digits, numbers only, not starting with 0.';
    // Aadhaar: exactly 12 digits
    if (form.aadhar_no && !/^[0-9]{12}$/.test(form.aadhar_no))
      e.aadhar_no = 'Must be exactly 12 digits.';
    // Staff joining date: not future (applies to every non-student role)
    if (isStaffRole && form.joining_date && form.joining_date > todayStr())
      e.joining_date = 'Cannot be a future date.';
    if (isStudentRole) {
      // PEN: 6-20 alphanumeric
      if (form.pen_no && !/^[A-Za-z0-9]{6,20}$/.test(form.pen_no))
        e.pen_no = '6-20 characters, letters and numbers only.';
      // TC No: 5-20 alphanumeric
      if (form.tc_number && !/^[A-Za-z0-9]{5,20}$/.test(form.tc_number))
        e.tc_number = '5-20 characters, letters and numbers only.';
      // Joined grade: 1-12
      if (form.school_joined_grade !== '') {
        const g = parseInt(form.school_joined_grade, 10);
        if (isNaN(g) || g < 1 || g > 12) e.school_joined_grade = 'Grade must be 1-12.';
      }
      // Joined date: not future
      if (form.school_joined_date && form.school_joined_date > todayStr())
        e.school_joined_date = 'Cannot be a future date.';
    }
    return e;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Validate first; stop and show messages if anything is wrong.
    const errs = validateForm();
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    const url = editingUser
      ? `${API_BASE_URL}/admin/users/${editingUser.id}`
      : `${API_BASE_URL}/admin/users`;
    const payload = {
      ...form,
      institutionId: user.institutionId,
      subject_ids: isTeacherRole ? form.subject_ids : []
    };
    const res = await fetch(url, {
      method: editingUser ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      setIsModalOpen(false);
      fetchData();
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.error || 'Failed to save user.');
    }
  };

  const toggleSubject = (subjectId) => {
    const id = String(subjectId);
    setForm(prev => ({
      ...prev,
      subject_ids: prev.subject_ids.includes(id)
        ? prev.subject_ids.filter(x => x !== id)
        : [...prev.subject_ids, id]
    }));
  };

  const teacherSubjectNames = (uid) => {
    const ids = (data.teacherSubjects && data.teacherSubjects[uid]) || [];
    if (ids.length === 0) return '';
    return ids.map(sid => data.subjects?.find(s => s.id === sid)?.name).filter(Boolean).join(', ');
  };

  const handleRoleTab = (roleName) => {
    setActiveRoleTab(roleName);
  };

  // First-column header text:
  //  - Student tab     -> "Roll"  (rows show real roll numbers)
  //  - Every other tab -> "S.No"  (rows show a running serial number),
  //                       including the mixed "All" tab.
  const firstColHeader = useMemo(() => {
    const tab = (activeRoleTab || '').toLowerCase();
    if (tab.includes('student')) return 'Roll';
    return 'S.No';
  }, [activeRoleTab]);

  // The first column shows the actual roll number ONLY on the Student tab.
  // Everywhere else (All + every other role tab) it is a running S.No.
  const onStudentTab = (activeRoleTab || '').toLowerCase().includes('student');

  // Academic year (auto-assigned by the backend on create, preserved on edit).
  // We only DISPLAY it here so the admin can see which year the user belongs to.
  const activeYear = (data.academicYears || []).find(y => y.isActive) || null;
  const displayYear = (
    editingUser && editingUser.academic_year_id
      ? (data.academicYears || []).find(y => String(y.id) === String(editingUser.academic_year_id))
      : activeYear
  ) || activeYear;
  const academicYearLabel = displayYear ? displayYear.name : 'No active academic year';

  // Same resolution, but for an arbitrary user (used by the read-only view).
  const yearLabelFor = (u) => {
    const yrs = data.academicYears || [];
    const active = yrs.find(y => y.isActive) || null;
    const y = (u && u.academic_year_id
      ? yrs.find(z => String(z.id) === String(u.academic_year_id))
      : active) || active;
    return y ? y.name : 'No active academic year';
  };

  // Download / print the CURRENT view (whatever role tab, class filter and
  // search are active) as an A4 sheet the office can keep on file. The table
  // header repeats on every page, so a long list prints cleanly across pages.
  const downloadList = () => {
    if (!filteredUsers.length) return;
    const roleLabel = activeRoleTab === 'all' ? 'All Users' : activeRoleTab;
    const clsLabel = onStudentTab && activeClass
      ? (classFilters.find(c => String(c.id) === String(activeClass))?.label || '')
      : '';
    const parts = [roleLabel];
    if (clsLabel) parts.push(clsLabel);
    if (search.trim()) parts.push(`Search: "${search.trim()}"`);
    const subtitle = parts.join('  \u00b7  ');
    const firstCol = onStudentTab ? 'Roll' : 'S.No';

    const body = filteredUsers.map(u => {
      const cls = data.classes.find(c => c.id === u.class_id);
      const isTeacher = (u.role || '').toLowerCase().includes('teacher');
      const isStudent = (u.role || '').toLowerCase().includes('student');
      const first = onStudentTab ? (u.roll_no || '-') : (serialMap[u.id] || '-');
      const assignment = isStudent && cls
        ? `${cls.className}${(cls.section || u.section) ? ` - ${cls.section || u.section}` : ''}`
        : isTeacher ? (teacherSubjectNames(u.id) || 'Unassigned') : '-';
      const contact = [u.email, u.username ? '@' + u.username : ''].filter(Boolean).join('  ');
      return `<tr><td class="num">${_esc(first)}</td><td><strong>${_esc(u.name)}</strong>${contact ? `<div class="sub">${_esc(contact)}</div>` : ''}</td><td>${_esc(u.role)}</td><td>${_esc(assignment)}</td><td>${_esc(u.status || 'active')}</td></tr>`;
    }).join('');

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>User List - ${_esc(roleLabel)}</title>
    <style>
      @page { size: A4 portrait; margin: 14mm; }
      * { box-sizing: border-box; }
      body { font-family: Arial, Helvetica, sans-serif; color:#1f2937; margin:0; }
      .hdr { margin-bottom:14px; }
      .hdr h1 { margin:0; font-size:22px; color:#111827; }
      .hdr p { margin:6px 0 0; font-size:13px; color:#4b5563; font-weight:600; }
      .hdr .count { color:#1e3a8a; }
      table { width:100%; border-collapse:collapse; margin-top:8px; }
      thead { display: table-header-group; }
      th { background:#1e3a8a; color:#fff; font-size:11px; text-transform:uppercase; letter-spacing:.04em; padding:9px 10px; border:1px solid #1e3a8a; text-align:left; }
      td { font-size:12.5px; padding:8px 10px; border:1px solid #d4d4d8; vertical-align:top; }
      td.num { text-align:center; width:48px; color:#6b7280; font-weight:600; }
      tr { page-break-inside: avoid; }
      tbody tr:nth-child(even) { background:#f6f8fc; }
      .sub { font-size:10.5px; color:#6b7280; margin-top:2px; }
      .foot { margin-top:14px; text-align:right; font-size:10.5px; color:#9ca3af; }
    </style></head>
    <body onload="window.focus();window.print();">
      <div class="hdr">
        <h1>User List</h1>
        <p>${_esc(subtitle)} <span class="count">\u2014 ${filteredUsers.length} user${filteredUsers.length === 1 ? '' : 's'}</span></p>
      </div>
      <table>
        <thead><tr><th>${firstCol}</th><th>Name &amp; Contact</th><th>Role</th><th>Assignment</th><th>Status</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
      <div class="foot">Generated ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}</div>
    </body></html>`;

    openUsersPrint(html);
  };

  return (
    <div className="space-y-6">
      {/* Top row: role tabs on the left (where the search used to be) with the
          New User button on the right. The role tabs wrap to as many lines as
          they need; the search bar below sits in normal flow, so it always
          lands just beneath the final tab line and stays responsive. */}
      <div className="mb-4">
        {/* Role tabs */}
        <div className="flex flex-wrap gap-2">
          <button onClick={() => handleRoleTab('all')}
            className={`px-3 py-1.5 rounded-md text-[10px] font-semibold uppercase tracking-wider transition-colors ${
              activeRoleTab === 'all'
                ? 'bg-primary/10 text-primary ring-1 ring-primary/20'
                : 'bg-white text-zinc-500 ring-1 ring-zinc-200 hover:bg-zinc-50 hover:text-zinc-700'
            }`}>
            All <span className="ml-1 opacity-80 tabular-nums">({activeUsers.length})</span>
          </button>
          {roleTabs.map(t => (
            <button key={t.name} onClick={() => handleRoleTab(t.name)}
              className={`px-3 py-1.5 rounded-md text-[10px] font-semibold uppercase tracking-wider transition-colors ${
                activeRoleTab === t.name
                  ? 'bg-primary/10 text-primary ring-1 ring-primary/20'
                  : 'bg-white text-zinc-500 ring-1 ring-zinc-200 hover:bg-zinc-50 hover:text-zinc-700'
              }`}>
              {t.name} <span className="ml-1 opacity-80 tabular-nums">({t.count})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Search bar (left) with Download + New User on the right + the class filter */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative w-full sm:max-w-sm sm:flex-1">
            <Search className="size-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 shrink-0 pointer-events-none" />
            <input
              placeholder="Search name, email, username..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full text-sm bg-white border border-zinc-200 rounded-md pl-9 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 text-zinc-900 placeholder:text-zinc-400 transition-colors shadow-sm"
            />
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto shrink-0">
            <button onClick={downloadList} disabled={filteredUsers.length === 0} title="Download / print this list (A4)"
              className="bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 hover:text-primary hover:border-primary/30 disabled:opacity-50 px-4 py-2 rounded-md text-xs font-medium transition-colors flex items-center justify-center gap-1.5 shadow-sm flex-1 sm:flex-none">
              <Download className="size-3.5 shrink-0" /> Download
            </button>
            <button onClick={openAdd}
              className="bg-primary text-white px-4 py-2 rounded-md text-xs font-medium hover:bg-primary/90 transition-colors flex items-center justify-center gap-1.5 shadow-sm flex-1 sm:flex-none">
              <Plus className="size-3.5 shrink-0" /> New User
            </button>
          </div>
        </div>

        {/* Class filter - Student tab only. Pattern B: pick a class, then a
            section (the section dropdown shows only when the class has any). */}
        {showClassFilter && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 bg-zinc-50/50 p-2.5 rounded-md ring-1 ring-black/5">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider pl-1 shrink-0">
              <GraduationCap className="size-3.5 shrink-0" /> Class Filter
            </span>
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              {/* Class */}
              <div className="relative w-full sm:w-44">
                <select
                  value={activeClassMeta.className}
                  onChange={e => pickFilterClassName(e.target.value)}
                  className="h-8 w-full appearance-none rounded border border-zinc-200 bg-white pl-2.5 pr-7 text-xs font-medium text-zinc-700 outline-none focus:ring-1 focus:ring-primary/40 cursor-pointer">
                  {classGroups.map(g => {
                    const total = g.rows.reduce((s, r) => s + (classCountById[r.id] || 0), 0);
                    return <option key={g.className} value={g.className}>{g.className} ({total})</option>;
                  })}
                </select>
                <ChevronDown className="size-3.5 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
              {/* Section - only when the chosen class has sections */}
              {activeGroup?.hasSections && (
                <div className="relative w-full sm:w-40">
                  <select
                    value={String(activeClass)}
                    onChange={e => setActiveClass(e.target.value)}
                    className="h-8 w-full appearance-none rounded border border-zinc-200 bg-white pl-2.5 pr-7 text-xs font-medium text-zinc-700 outline-none focus:ring-1 focus:ring-primary/40 cursor-pointer">
                    {activeGroup.rows.map(r => (
                      <option key={r.id} value={r.id}>Section {r.section} ({classCountById[r.id] || 0})</option>
                    ))}
                  </select>
                  <ChevronDown className="size-3.5 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Main Table - horizontal scroll on small screens keeps it responsive */}
      <div className="ring-1 ring-black/5 rounded-lg bg-white overflow-x-auto custom-scrollbar">
        <table className="w-full text-left border-collapse min-w-[800px]">
          <thead>
            <tr className="bg-zinc-50/50">
              <th className="px-5 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider border-b border-zinc-100">{firstColHeader} / User Details</th>
              <th className="px-5 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider border-b border-zinc-100">Role</th>
              <th className="px-5 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider border-b border-zinc-100">Assignment</th>
              <th className="px-5 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider border-b border-zinc-100">Status</th>
              <th className="px-5 py-3 border-b border-zinc-100"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {filteredUsers.length > 0 ? filteredUsers.map(u => {
              const cls = data.classes.find(c => c.id === u.class_id);
              const isTeacher = (u.role || '').toLowerCase().includes('teacher');
              const isStudent = (u.role || '').toLowerCase().includes('student');
              return (
                <tr key={u.id} className="hover:bg-zinc-50/60 transition-colors group">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <span className="w-6 shrink-0 text-center text-xs font-semibold text-zinc-400 tabular-nums">
                        {onStudentTab ? (u.roll_no || '-') : (serialMap[u.id] || '-')}
                      </span>
                      {/* Click the DP to enlarge it (WhatsApp-style viewer). */}
                      <ClickableAvatar src={u.profile_pic} name={u.name} size="sm" />
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-zinc-900">{u.name}</span>
                        <span className="text-[10px] text-zinc-500">
                          {u.email}{u.username && <span className="ml-1 text-zinc-400">@{u.username}</span>}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium ring-1 ${
                      u.role === 'Super Admin'
                        ? 'bg-primary/10 text-primary ring-primary/20'
                        : 'bg-zinc-50 text-zinc-700 ring-zinc-200'
                    }`}>{u.role}</span>
                  </td>
                  <td className="px-5 py-4 text-xs text-zinc-700">
                    {isStudent && cls ? `${cls.className}${(cls.section || u.section) ? ` - ${cls.section || u.section}` : ''}`
                      : isTeacher ? (teacherSubjectNames(u.id) || <span className="italic text-zinc-400">Unassigned</span>)
                      : '-'}
                  </td>
                  <td className="px-5 py-4">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium ring-1 ${
                      u.status === 'active'
                        ? 'bg-green-50 text-green-700 ring-green-600/10'
                        : 'bg-zinc-50 text-zinc-600 ring-zinc-600/10'
                    }`}>{u.status || 'active'}</span>
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="flex items-center justify-end gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      {/* View full record (read-only) */}
                      <button onClick={() => setViewingUser(u)} title="View full details"
                        className="p-1.5 text-zinc-400 hover:text-primary rounded transition-colors">
                        <Eye className="size-4 shrink-0" />
                      </button>
                      <button onClick={() => openEdit(u)} title="Edit" className="p-1.5 text-zinc-400 hover:text-zinc-700 rounded transition-colors">
                        <Edit className="size-4 shrink-0" />
                      </button>
                      <button onClick={() => handleSetInactive(u)} title="Set Inactive" className="p-1.5 text-zinc-400 hover:text-amber-600 rounded transition-colors">
                        <UserMinus className="size-4 shrink-0" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            }) : (
              <tr><td colSpan="5" className="px-5 py-8 text-center text-xs text-zinc-500 italic">No users found in this view.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* ================= READ-ONLY VIEW MODAL (Eye button) ================= */}
      {viewingUser && (() => {
        const u = viewingUser;
        const vIsStudent = (u.role || '').toLowerCase().includes('student');
        const vIsTeacher = (u.role || '').toLowerCase().includes('teacher');
        const vIsStaff   = !vIsStudent;
        const vCls = data.classes.find(c => c.id === u.class_id);
        const vSubjects = teacherSubjectNames(u.id);
        const vAssignment = vIsStudent
          ? (vCls ? `${vCls.className}${(vCls.section || u.section) ? ` - ${vCls.section || u.section}` : ''}` : '-')
          : '-';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 backdrop-blur-sm p-4">
            <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-3xl p-5 sm:p-6 shadow-xl relative max-h-[90vh] overflow-y-auto custom-scrollbar">
              <button onClick={() => setViewingUser(null)} className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-700 transition-colors">
                <X className="size-5 shrink-0" />
              </button>

              {/* Header: avatar + identity */}
              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 mb-6 pr-8">
                <ClickableAvatar src={u.profile_pic} name={u.name} size="lg" />
                <div className="flex-1 min-w-0 text-center sm:text-left">
                  <h2 className="text-lg font-semibold text-zinc-900 leading-tight">{u.name}</h2>
                  {u.username && <p className="text-xs text-zinc-500 font-medium mt-0.5">@{u.username}</p>}
                  <div className="mt-2 flex flex-wrap gap-2 justify-center sm:justify-start">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium ring-1 ${
                      u.role === 'Super Admin' ? 'bg-primary/10 text-primary ring-primary/20' : 'bg-zinc-50 text-zinc-700 ring-zinc-200'
                    }`}>{u.role}</span>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium ring-1 capitalize ${
                      (u.status || 'active') === 'active' ? 'bg-green-50 text-green-700 ring-green-600/10' : 'bg-zinc-50 text-zinc-600 ring-zinc-600/10'
                    }`}>{u.status || 'active'}</span>
                  </div>
                </div>
                <button onClick={() => { setViewingUser(null); openEdit(u); }}
                  className="bg-primary text-white px-4 py-2 rounded-md text-xs font-medium hover:bg-primary/90 transition-colors flex items-center gap-1.5 shrink-0">
                  <Edit className="size-3.5 shrink-0" /> Edit
                </button>
              </div>

              <div className="space-y-6">
                <Section title="Account Credentials">
                  <ViewGrid>
                    <ViewRow label="Email Address" value={u.email} />
                    <ViewRow label="Username" value={u.username ? `@${u.username}` : '-'} />
                    <ViewRow label="Assigned Role" value={u.role} />
                    <ViewRow label="Account Status" value={<span className="capitalize">{u.status || 'active'}</span>} />
                    <ViewRow label="Academic Year" value={yearLabelFor(u)} />
                  </ViewGrid>
                </Section>

                <Section title="Personal Information">
                  <ViewGrid>
                    <ViewRow label="Date of Birth" value={fmtDMY(u.dob)} />
                    <ViewRow label="Gender" value={u.gender} />
                    <ViewRow label="Phone Number" value={u.phone_no} />
                    <ViewRow label="Full Address" value={u.address} />
                  </ViewGrid>
                </Section>

                {vIsStaff && (
                  <Section title="Employment Details">
                    <ViewGrid>
                      <ViewRow label="Aadhaar Number" value={u.aadhar_no} />
                      <ViewRow label="Joining Date" value={fmtDMY(u.joining_date)} />
                      <ViewRow label="Experience" value={u.experience} />
                      <ViewRow label="Previous Salary" value={fmtMoney(u.prev_salary)} />
                      <ViewRow label="Present Salary" value={fmtMoney(u.present_salary)} />
                    </ViewGrid>
                  </Section>
                )}

                {vIsTeacher && (
                  <Section title="Teaching Assignments">
                    {vSubjects
                      ? <div className="flex flex-wrap gap-2">
                          {vSubjects.split(', ').map((name, i) => (
                            <span key={i} className="px-3 py-1.5 rounded text-xs font-medium bg-primary/10 text-primary ring-1 ring-primary/20">{name}</span>
                          ))}
                        </div>
                      : <p className="text-xs italic text-zinc-400">No subjects assigned.</p>}
                  </Section>
                )}

                {vIsStudent && (
                  <Section title="Academic Details">
                    <ViewGrid>
                      <ViewRow label="Class Assignment" value={vAssignment} />
                      <ViewRow label="Roll Number" value={u.roll_no} />
                      <ViewRow label="Admission Number" value={u.admission_no} />
                      <ViewRow label="Admission Date" value={fmtDMY(u.admission_date)} />
                      <ViewRow label="Parent / Guardian" value={u.parent_name} />
                      <ViewRow label="Aadhaar Number" value={u.aadhar_no} />
                      <ViewRow label="PEN Number" value={u.pen_no} />
                      <ViewRow label="School Joined Date" value={fmtDMY(u.school_joined_date)} />
                      <ViewRow label="School Joined Grade" value={u.school_joined_grade} />
                      <ViewRow label="TC Number" value={u.tc_number} />
                    </ViewGrid>
                  </Section>
                )}
              </div>

              <div className="pt-6 mt-2 border-t border-zinc-100 flex justify-end">
                <button type="button" onClick={() => setViewingUser(null)}
                  className="text-zinc-700 px-4 py-2 border border-zinc-200 rounded-md text-xs font-medium hover:bg-zinc-50 transition-colors">
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-lg ring-1 ring-black/5 w-full max-w-3xl p-5 sm:p-6 shadow-xl relative max-h-[90vh] overflow-y-auto custom-scrollbar">
            <button onClick={() => setIsModalOpen(false)} className="absolute top-4 right-4 text-zinc-400 hover:text-zinc-700 transition-colors">
              <X className="size-5 shrink-0" />
            </button>
            <div className="mb-6">
              <h2 className="text-lg font-semibold text-zinc-900">
                {editingUser ? 'Edit User Record' : 'Create New User'}
              </h2>
              <p className="text-[11px] text-zinc-500 mt-1">Fill in the required information. Users can update personal details later.</p>
            </div>
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Photo Upload */}
              <div className="flex items-center gap-4">
                {form.profile_pic ? (
                  <img src={form.profile_pic} alt="preview" className="size-16 rounded-full object-cover ring-1 ring-black/5" />
                ) : (
                  <div className="size-16 rounded-full bg-zinc-50 ring-1 ring-black/5 flex items-center justify-center text-zinc-400">
                    <UserCircle2 className="size-8" />
                  </div>
                )}
                <div className="flex flex-col items-start gap-1">
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer inline-flex items-center gap-1.5 text-zinc-700 px-3 py-1.5 border border-zinc-200 rounded text-xs font-medium hover:bg-zinc-50 transition-colors">
                      <Camera className="size-3.5 shrink-0" /> Upload Photo
                      <input type="file" accept="image/*" onChange={handlePicChange} className="hidden" />
                    </label>
                    {form.profile_pic && (
                      <button type="button" onClick={() => setForm(f => ({ ...f, profile_pic: '' }))} className="text-xs font-medium text-accent hover:underline">
                        Remove
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-zinc-400">JPG/PNG — max 80 KB</p>
                  <p className="text-[10px] text-amber-600 font-medium">Note: keep the photo under 80 KB. Larger images won't upload — compress or resize first.</p>
                </div>
              </div>
              <Section title="Account Credentials">
                <Grid>
                  <Field label="Full Name" required value={form.name} onChange={v => setForm({ ...form, name: v })} />
                  <Field label="Role" type="select" required value={form.role} onChange={v => setForm({ ...form, role: v })}
                    options={[{ value: '', label: 'Select role...' }, ...data.roles.map(r => ({ value: r.role_name, label: r.role_name }))]} />
                  <Field label="Email Address" type="email" required value={form.email} onChange={v => setForm({ ...form, email: v })} />
                  <Field label="Username" value={form.username} onChange={v => setForm({ ...form, username: v })} placeholder="e.g. jsmith" />
                  <Field label="Password" required value={form.password} onChange={v => setForm({ ...form, password: v })} />
                  <Field label="Account Status" type="select" value={form.status} onChange={v => setForm({ ...form, status: v })}
                    options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'alumni', label: 'Alumni' }]}
                    hint="Inactive / Alumni keep the record but block login" />
                  <Field label="Academic Year" readOnly value={academicYearLabel} hint="Auto-assigned - current active year" />
                </Grid>
              </Section>
              <Section title="Personal Information">
                <Grid>
                  <Field label="Date of Birth" type="date" value={form.dob} onChange={v => setForm({ ...form, dob: v })} hint="DD/MM/YYYY" />
                  <Field label="Gender" type="select" value={form.gender} onChange={v => setForm({ ...form, gender: v })}
                    options={[{ value: '', label: 'Select...' }, { value: 'Male', label: 'Male' }, { value: 'Female', label: 'Female' }, { value: 'Other', label: 'Other' }]} />
                  <Field label="Phone Number" value={form.phone_no} inputMode="numeric" maxLength={10}
                    error={errors.phone_no} hint="10 digits, cannot start with 0"
                    onChange={v => setForm({ ...form, phone_no: v.replace(/\D/g, '').replace(/^0+/, '').slice(0, 10) })} />
                </Grid>
                <div className="mt-4">
                  <Field label="Full Address" type="textarea" value={form.address} onChange={v => setForm({ ...form, address: v })} />
                </div>
              </Section>
              {isStaffRole && (
                <Section title="Employment Details">
                  <Grid>
                    <Field label="Aadhaar Number" value={form.aadhar_no} inputMode="numeric" maxLength={12}
                      error={errors.aadhar_no} hint="12 digits"
                      onChange={v => setForm({ ...form, aadhar_no: v.replace(/\D/g, '').slice(0, 12) })} />
                    <Field label="Joining Date" type="date" value={form.joining_date}
                      error={errors.joining_date} hint="DD/MM/YYYY - not a future date"
                      onChange={v => setForm({ ...form, joining_date: v })} />
                    <Field label="Experience" value={form.experience} placeholder="e.g. 5 years"
                      onChange={v => setForm({ ...form, experience: v })} />
                    <Field label="Previous Salary" type="number" value={form.prev_salary} placeholder="e.g. 25000"
                      onChange={v => setForm({ ...form, prev_salary: v })} />
                    <Field label="Present Salary" type="number" value={form.present_salary} placeholder="e.g. 30000"
                      onChange={v => setForm({ ...form, present_salary: v })} />
                  </Grid>
                </Section>
              )}
              {isTeacherRole && (
                <Section title="Teaching Assignments">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-[11px] text-zinc-500">Select all subjects this teacher is qualified to teach.</p>
                    <span className="text-[10px] font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded-full tabular-nums">{form.subject_ids.length} selected</span>
                  </div>
                  {(data.subjects || []).length === 0 ? (
                    <p className="text-xs text-accent bg-accent/5 p-3 rounded border border-accent/20">
                      No subjects available. Configure them in System Configuration - Subjects first.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {data.subjects.map(s => {
                        const id = String(s.id);
                        const selected = form.subject_ids.includes(id);
                        return (
                          <button type="button" key={s.id} onClick={() => toggleSubject(s.id)}
                            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                              selected
                                ? 'bg-primary text-white ring-1 ring-primary'
                                : 'bg-white text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-50'
                            }`}>
                            {s.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </Section>
              )}
              {isStudentRole && (
                <Section title="Academic Details">
                  <Grid>
                    {/* Class Assignment - Pattern B: class, then section (only
                        when the chosen class has sections). */}
                    <div className="flex flex-col">
                      <label className="text-xs font-medium text-zinc-600 mb-1.5 flex items-center gap-1">Class Assignment</label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1 min-w-0">
                          <select value={formClassMeta.className} onChange={e => pickFormClassName(e.target.value)}
                            className="w-full rounded-md border border-zinc-200 bg-white px-3 h-9 text-sm text-zinc-900 appearance-none cursor-pointer pr-8 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors">
                            <option value="">Select class...</option>
                            {classGroups.map(g => <option key={g.className} value={g.className}>{g.className}</option>)}
                          </select>
                          <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                        {formGroup?.hasSections && (
                          <div className="relative flex-1 min-w-0">
                            <select value={String(form.class_id || '')} onChange={e => pickFormSectionId(e.target.value)}
                              className="w-full rounded-md border border-zinc-200 bg-white px-3 h-9 text-sm text-zinc-900 appearance-none cursor-pointer pr-8 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-colors">
                              {formGroup.rows.map(r => <option key={r.id} value={r.id}>Section {r.section}</option>)}
                            </select>
                            <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                        )}
                      </div>
                    </div>
                    <Field label="Roll Number" value={form.roll_no} onChange={v => setForm({ ...form, roll_no: v })} hint="Unique within the class, for this academic year" />
                    <Field label="Admission Number" value={form.admission_no} onChange={v => setForm({ ...form, admission_no: v })} />
                    <Field label="Admission Date" type="date" value={form.admission_date} onChange={v => setForm({ ...form, admission_date: v })} hint="DD/MM/YYYY" />
                    <Field label="Parent / Guardian Name" value={form.parent_name} onChange={v => setForm({ ...form, parent_name: v })} />
                    <Field label="Aadhaar Number" value={form.aadhar_no} inputMode="numeric" maxLength={12}
                      error={errors.aadhar_no} hint="12 digits"
                      onChange={v => setForm({ ...form, aadhar_no: v.replace(/\D/g, '').slice(0, 12) })} />
                    <Field label="PEN Number" value={form.pen_no} maxLength={20}
                      error={errors.pen_no} hint="6-20 letters/numbers - unique"
                      onChange={v => setForm({ ...form, pen_no: v.replace(/[^A-Za-z0-9]/g, '').slice(0, 20) })} />
                    <Field label="School Joined Date" type="date" value={form.school_joined_date}
                      error={errors.school_joined_date} hint="DD/MM/YYYY - not a future date"
                      onChange={v => setForm({ ...form, school_joined_date: v })} />
                    <Field label="School Joined Grade" type="number" value={form.school_joined_grade} placeholder="1-12"
                      error={errors.school_joined_grade} hint="Grade 1-12"
                      onChange={v => setForm({ ...form, school_joined_grade: v.replace(/\D/g, '').slice(0, 2) })} />
                    <Field label="TC Number" value={form.tc_number} maxLength={20}
                      error={errors.tc_number} hint="5-20 letters/numbers - unique"
                      onChange={v => setForm({ ...form, tc_number: v.replace(/[^A-Za-z0-9]/g, '').slice(0, 20) })} />
                  </Grid>
                </Section>
              )}
              <div className="pt-4 border-t border-zinc-100 flex flex-col-reverse sm:flex-row justify-end gap-3">
                <button type="button" onClick={() => setIsModalOpen(false)} className="text-zinc-700 px-4 py-2 border border-zinc-200 rounded-md text-xs font-medium hover:bg-zinc-50 transition-colors">
                  Cancel
                </button>
                <button type="submit" className="bg-primary text-white px-6 py-2 rounded-md text-xs font-medium hover:bg-primary/90 transition-colors flex items-center justify-center gap-2">
                  {editingUser ? 'Save Changes' : 'Create User'}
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
// Avatar that enlarges on click (WhatsApp-style full-screen viewer).
// Used both in the table rows (size="sm") and the read-only view header
// (size="lg"). The initials/placeholder fallback is not clickable —
// there is nothing to enlarge.
// =====================================================================
function ClickableAvatar({ src, name, size = 'sm' }) {
  const [open, setOpen] = useState(false);
  const dims = size === 'lg' ? 'size-20' : 'size-8';
  const iconSize = size === 'lg' ? 'size-10' : 'size-4';

  if (!src) {
    return (
      <div className={`${dims} bg-zinc-100 rounded-full flex items-center justify-center text-zinc-400 shrink-0 ring-1 ring-black/5`}>
        <UserCircle2 className={iconSize} />
      </div>
    );
  }

  return (
    <>
      <button type="button" title="View photo"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        className="shrink-0 block rounded-full">
        <img src={src} alt={name}
          className={`${dims} rounded-full object-cover ring-1 ring-black/5 cursor-pointer hover:opacity-90 transition-opacity`} />
      </button>

      {open && createPortal(
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/90 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setOpen(false)}>
          <button onClick={(e) => { e.stopPropagation(); setOpen(false); }}
            className="absolute top-6 right-6 p-2 text-white/70 hover:text-white transition-colors bg-white/10 rounded-full">
            <X className="size-6 shrink-0" />
          </button>
          <img src={src} alt={name}
            className="max-w-full max-h-full object-contain p-4 rounded-lg"
            onClick={(e) => e.stopPropagation()} />
        </div>,
        document.body
      )}
    </>
  );
}

function Section({ title, children }) {
  return (
    <div className="ring-1 ring-black/5 rounded-md p-5 bg-zinc-50/30">
      <h3 className="text-sm font-semibold text-zinc-900 mb-4">{title}</h3>
      {children}
    </div>
  );
}

function Grid({ children }) {
  return <div className="grid grid-cols-1 md:grid-cols-2 gap-4">{children}</div>;
}

// Two-column label/value layout for the read-only view.
function ViewGrid({ children }) {
  return <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-0">{children}</div>;
}

function ViewRow({ label, value }) {
  const empty = value === null || value === undefined || value === '';
  return (
    <div className="flex justify-between items-start gap-4 py-2.5 border-b border-zinc-100 last:border-0">
      <span className="text-[11px] font-medium text-zinc-500 shrink-0">{label}</span>
      <span className="text-xs font-medium text-zinc-900 text-right break-words max-w-[60%]">{empty ? '-' : value}</span>
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', options, required, placeholder, error, hint, maxLength, inputMode, readOnly }) {
  const base = "w-full rounded-md border bg-white px-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 transition-colors";
  const state = error
    ? "border-red-400 focus:ring-red-500/20 focus:border-red-500"
    : "border-zinc-200 focus:ring-primary/20 focus:border-primary/40";
  return (
    <div className="flex flex-col">
      <label className="text-xs font-medium text-zinc-600 mb-1.5 flex items-center gap-1">
        {label} {required && <span className="text-accent">*</span>}
      </label>
      {readOnly ? (
        <input type="text" value={value || ''} readOnly disabled
          className="w-full rounded-md border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-500 h-9 cursor-not-allowed" />
      ) : type === 'select' ? (
        <div className="relative">
          <select value={value || ''} onChange={e => onChange(e.target.value)} className={`${base} ${state} h-9 appearance-none cursor-pointer pr-8`}>
            {(options || []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <ChevronDown className="size-4 text-zinc-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      ) : type === 'textarea' ? (
        <textarea value={value || ''} onChange={e => onChange(e.target.value)} rows={3} className={`${base} ${state} py-2 resize-none`} placeholder={placeholder} />
      ) : (
        <input type={type} value={value || ''} onChange={e => onChange(e.target.value)} required={required}
          placeholder={placeholder} maxLength={maxLength} inputMode={inputMode}
          className={`${base} ${state} h-9`} />
      )}
      {error
        ? <p className="text-[10px] text-red-500 mt-1">{error}</p>
        : hint ? <p className="text-[10px] text-zinc-400 mt-1">{hint}</p> : null}
    </div>
  );
}