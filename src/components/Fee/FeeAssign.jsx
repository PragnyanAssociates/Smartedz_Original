import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Plus, Trash2, Save, GraduationCap, ChevronDown, Info, IndianRupee, Tag, FolderPlus, Pencil, Check, X } from 'lucide-react';
import { API_BASE_URL } from '../../apiConfig';
import { FeeYearSelect, ClosedYearNote } from './FeeYear';

const inr = (n) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
    .format(Number(n) || 0);

const ANNUAL_TITLE = 'Academic Fee';
const NEW = '__new__';

// Natural, number-aware compare so "Class 2" sorts before "Class 10".
const _natCmp = (a, b) =>
  String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

// Pattern B helper: group the flat classes list by class name.
function groupClasses(classes = []) {
  const byName = new Map();
  (classes || []).forEach(c => {
    if (!byName.has(c.className)) byName.set(c.className, []);
    byName.get(c.className).push({ id: String(c.id), section: c.section || '' });
  });
  const groups = [...byName.entries()].map(([className, rows]) => ({
    className,
    rows: rows.sort((a, b) => _natCmp(a.section, b.section)),
    hasSections: rows.some(r => r.section)
  }));
  groups.sort((a, b) => _natCmp(a.className, b.className));
  return groups;
}

export default function FeeAssign({ data, fetchData, user, canEdit = true, years = [], yearId, setYearId, yearName, isActiveYear = true }) {
  const classes = data.classes || [];
  const SS = {
    class: 'smartedz:feeAssign:class',
    sub:   'smartedz:feeAssign:sub',
    other: 'smartedz:feeAssign:otherTitle',
  };
  const ssGet = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
  const [activeClass, setActiveClass] = useState(() => ssGet(SS.class) || '');
  const [sub, setSub]                 = useState(() => ssGet(SS.sub) || 'annual');
  const [otherTitle, setOtherTitle]   = useState(() => ssGet(SS.other));

  // Keep the current spot (which tab, which Other fee, which class) across the
  // brief unmount that a data refresh causes, so saving/renaming stays here.
  useEffect(() => { try { sessionStorage.setItem(SS.sub, sub); } catch {} }, [sub]);
  useEffect(() => { try { if (activeClass) sessionStorage.setItem(SS.class, String(activeClass)); } catch {} }, [activeClass]);
  useEffect(() => {
    try { if (otherTitle == null) sessionStorage.removeItem(SS.other); else sessionStorage.setItem(SS.other, otherTitle); } catch {}
  }, [otherTitle]);

  useEffect(() => {
    if (classes.length === 0) return;
    const stillValid = classes.some(c => String(c.id) === String(activeClass));
    if (!stillValid) setActiveClass(String(classes[0].id));
  }, [classes, activeClass]);

  const selectedClass = useMemo(
    () => classes.find(c => String(c.id) === String(activeClass)) || null,
    [classes, activeClass]
  );

  const classPlans = useMemo(
    () => (data.plans || []).filter(p => String(p.class_id) === String(activeClass)),
    [data.plans, activeClass]
  );
  const annualPlan = useMemo(
    () => classPlans.find(p => (p.fee_category || 'annual') === 'annual') || null,
    [classPlans]
  );

  const otherTitles = useMemo(() => {
    const set = new Set();
    (data.plans || []).forEach(p => { if (p.fee_category === 'other' && p.title) set.add(p.title); });
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [data.plans]);

  useEffect(() => {
    if (sub !== 'other') return;
    const valid = otherTitle === NEW || otherTitles.includes(otherTitle);
    if (!valid) setOtherTitle(otherTitles[0] ?? null);
  }, [sub, otherTitles, otherTitle]);

  const currentOtherPlan = useMemo(() => {
    if (sub !== 'other' || !otherTitle || otherTitle === NEW) return null;
    return classPlans.find(p => p.fee_category === 'other' && p.title === otherTitle) || null;
  }, [sub, otherTitle, classPlans]);

  const currentPlan = sub === 'annual' ? annualPlan : currentOtherPlan;

  const students = useMemo(() => {
    const list = (data.students || []).filter(s => String(s.class_id) === String(activeClass));
    const rollVal = (u) => { const n = parseInt(u.roll_no, 10); return isNaN(n) ? Infinity : n; };
    return [...list].sort((a, b) => (rollVal(a) - rollVal(b)) || (a.name || '').localeCompare(b.name || ''));
  }, [data.students, activeClass]);

  const classLabel  = (c) => `${c.className}${c.section ? ` - ${c.section}` : ''}`;

  // ---- Pattern B (class, then section) — a class is always required ----
  const classGroups = useMemo(() => groupClasses(classes), [classes]);
  const activeClassName = useMemo(() => {
    const c = classes.find(c => String(c.id) === String(activeClass));
    return c ? c.className : '';
  }, [classes, activeClass]);
  const activeGroup = classGroups.find(g => g.className === activeClassName) || null;
  const pickClassName = (name) => {
    const g = classGroups.find(x => x.className === name);
    if (g) setActiveClass(String(g.rows[0].id));
  };
  const selectCls = 'h-9 w-full appearance-none rounded border border-zinc-200 shadow-sm bg-white pl-2 pr-7 text-xs font-medium text-zinc-700 outline-none focus:ring-1 focus:ring-primary/40 cursor-pointer';

  const amountFor = (title) => {
    const p = classPlans.find(pl => pl.fee_category === 'other' && pl.title === title);
    return p ? Number(p.full_fee) || 0 : null;
  };

  const editorProps = {
    selectedClass, classLabel, data, user, canEdit, fetchData,
  };

  return (
    <div className="space-y-6">
      <div className="bg-blue-50/60 border border-blue-100 rounded-md p-4 flex items-start gap-3 text-[11px] text-blue-800 leading-relaxed">
        <Info className="size-4 shrink-0 text-blue-500 mt-0.5" />
        <p>
          Set the <strong className="text-blue-900">Academic Fee</strong> per each class & Add
          Books fee, Transport fee..etc of each class in the <strong className="text-blue-900">Other Fee</strong>. Discounts go in the <strong>Fee Concessions</strong> tab.
          Fees belong to an <strong className="text-blue-900">academic year</strong> - students pay afresh each year.
        </p>
      </div>

      {!isActiveYear && <ClosedYearNote yearName={yearName} />}

      <div className="flex items-center gap-3 flex-wrap bg-zinc-50/50 p-2.5 rounded-md ring-1 ring-black/5 shadow-sm">
        <FeeYearSelect years={years} value={yearId} onChange={setYearId} />
        {classes.length > 0 && (
          <>
            <span className="w-px h-5 bg-zinc-200 mx-1 hidden sm:block" />
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider shrink-0">
                <GraduationCap className="size-3.5 shrink-0" /> Class
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative w-40">
                  <select value={activeClassName} onChange={e => pickClassName(e.target.value)}
                    className={selectCls}>
                    {classGroups.map(g => <option key={g.className} value={g.className}>{g.className}</option>)}
                  </select>
                  <ChevronDown className="size-3.5 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                {activeGroup?.hasSections && (
                  <div className="relative w-32">
                    <select value={String(activeClass)} onChange={e => setActiveClass(e.target.value)}
                      className={selectCls}>
                      {activeGroup.rows.map(r => <option key={r.id} value={r.id}>Section {r.section}</option>)}
                    </select>
                    <ChevronDown className="size-3.5 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="inline-flex items-center gap-1 bg-zinc-100 p-1 rounded-lg">
        <button onClick={() => setSub('annual')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${sub === 'annual' ? 'bg-white text-primary shadow-sm' : 'text-zinc-600 hover:text-zinc-900'}`}>
          <IndianRupee className="size-3.5" /> Academic Fee
        </button>
        <button onClick={() => setSub('other')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${sub === 'other' ? 'bg-white text-primary shadow-sm' : 'text-zinc-600 hover:text-zinc-900'}`}>
          <Tag className="size-3.5" /> Other Fee
        </button>
      </div>

      {!selectedClass ? (
        <div className="h-40 flex items-center justify-center text-sm text-zinc-400">
          No classes found. Add classes in System Configuration first.
        </div>
      ) : sub === 'annual' ? (
        <>
          <PlanEditor
            key={`annual:${annualPlan?.id || 'new'}:${activeClass}:${yearId}`}
            category="annual" plan={annualPlan} presetTitle={ANNUAL_TITLE} titleEditable={false}
            planInstallments={(data.installments || []).filter(i => annualPlan && i.plan_id === annualPlan.id)}
            {...editorProps}
          />
          <AssignTable plan={annualPlan} category="annual" students={students} data={data} user={user} canEdit={canEdit} fetchData={fetchData} selectedClass={selectedClass} />
        </>
      ) : otherTitles.length === 0 && otherTitle !== NEW ? (
        <OtherFeePicker titles={otherTitles} amountFor={amountFor} activeTitle={otherTitle}
          onSelect={setOtherTitle} onAdd={() => setOtherTitle(NEW)} canEdit={canEdit} />
      ) : (
        <>
          <OtherFeePicker titles={otherTitles} amountFor={amountFor} activeTitle={otherTitle}
            onSelect={setOtherTitle} onAdd={() => setOtherTitle(NEW)} canEdit={canEdit} compact />

          <PlanEditor
            key={`other:${otherTitle}:${activeClass}:${yearId}`}
            category="other"
            plan={currentOtherPlan}
            presetTitle={otherTitle === NEW ? null : otherTitle}
            titleEditable={otherTitle === NEW}
            planInstallments={(data.installments || []).filter(i => currentOtherPlan && i.plan_id === currentOtherPlan.id)}
            onSaved={(id, savedTitle) => { if (savedTitle) setOtherTitle(savedTitle); }}
            onDeleted={() => setOtherTitle(null)}
            {...editorProps}
          />

          <AssignTable plan={currentOtherPlan} category="other" students={students} data={data} user={user} canEdit={canEdit} fetchData={fetchData} selectedClass={selectedClass} />
        </>
      )}
    </div>
  );
}

function OtherFeePicker({ titles, amountFor, activeTitle, onSelect, onAdd, canEdit, compact }) {
  return (
    <div className="bg-white ring-1 ring-black/5 shadow-sm rounded-lg p-4">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mr-1">Other Fees</span>
        {titles.map(t => {
          const amt = amountFor(t);
          const active = activeTitle === t;
          return (
            <button key={t} onClick={() => onSelect(t)}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                active ? 'bg-primary text-white shadow-sm' : 'bg-white text-zinc-600 ring-1 ring-zinc-200 shadow-sm hover:bg-zinc-50'
              }`}>
              {t} 
              <span className={active ? 'opacity-80' : (amt == null ? 'text-zinc-300' : 'text-zinc-400')}>
                {' '}- {amt == null ? 'not set' : inr(amt)}
              </span>
            </button>
          );
        })}
        {canEdit && (
          <button onClick={onAdd}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeTitle === NEW ? 'bg-primary text-white shadow-sm' : 'text-primary ring-1 ring-primary/30 shadow-sm hover:bg-primary/5'
            }`}>
            <FolderPlus className="size-3.5" /> Add fee
          </button>
        )}
      </div>
      {!compact && titles.length === 0 && (
        <p className="text-[11px] text-zinc-400 italic mt-3">No other fees yet. Click "Add fee" to create one (e.g. Books Fee).</p>
      )}
      {compact && activeTitle && activeTitle !== NEW && amountFor(activeTitle) == null && (
        <p className="text-[11px] text-accent mt-3">This fee has no amount for this class yet - set an amount below to apply it here.</p>
      )}
    </div>
  );
}

function PlanEditor({ category, plan, presetTitle, titleEditable, planInstallments, selectedClass, classLabel, data, user, canEdit, fetchData, onSaved, onDeleted }) {
  const isOther = category === 'other';
  const [form, setForm] = useState({ title: '', full_fee: '', full_due_date: '', installments: [] });
  const [saving, setSaving]     = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editName, setEditName] = useState(false);   // renaming the Other-fee title
  const [renaming, setRenaming] = useState(false);

  useEffect(() => {
    setEditName(false);
    setForm({
      title: plan?.title ?? presetTitle ?? '',
      full_fee: plan ? String(plan.full_fee ?? '') : '',
      full_due_date: plan && plan.due_date ? String(plan.due_date).slice(0, 10) : '',
      installments: (planInstallments || [])
        .slice()
        .sort((a, b) => (a.sort_order - b.sort_order) || (a.id - b.id))
        .map(i => ({ label: i.label || '', amount: i.amount ?? '', due_date: i.due_date ? String(i.due_date).slice(0, 10) : '' }))
    });
  }, [plan, presetTitle, planInstallments]);

  const installTotal = form.installments.reduce((s, i) => s + (Number(i.amount) || 0), 0);
  const fullFeeNum = Number(form.full_fee) || 0;

  const addInstallment = () => canEdit && setForm(f => ({ ...f, installments: [...f.installments, { label: `Installment ${f.installments.length + 1}`, amount: '', due_date: '' }] }));
  const updateInstallment = (idx, key, val) => setForm(f => ({ ...f, installments: f.installments.map((it, i) => i === idx ? { ...it, [key]: val } : it) }));
  const removeInstallment = (idx) => setForm(f => ({ ...f, installments: f.installments.filter((_, i) => i !== idx) }));

  const save = async () => {
    if (!canEdit || !selectedClass) return;
    const title = isOther ? form.title.trim() : ANNUAL_TITLE;
    if (isOther && !title) return alert('Please enter a title for this fee (e.g. Books Fee).');
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/fees/class-plan`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan_id: plan?.id ?? null,
          institutionId: user.institutionId,
          academic_year_id: data.academic_year_id ?? null,
          class_id: selectedClass.id,
          title,
          fee_category: category,
          full_fee: Number(form.full_fee) || 0,
          due_date: form.full_due_date || null,
          installments: form.installments
            .filter(i => i.label || i.amount)
            .map((i, idx) => ({ label: i.label || `Installment ${idx + 1}`, amount: Number(i.amount) || 0, due_date: i.due_date || null })),
          userId: user?.id ?? null, userName: user?.name ?? null
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { alert(json.error || 'Failed to save fee structure.'); }
      else { await fetchData(); if (onSaved) onSaved(json.plan_id, title); }
    } finally { setSaving(false); }
  };

  const remove = async () => {
    if (!canEdit || !plan) return;
    if (!window.confirm(`Remove "${plan.title}" for ${classLabel(selectedClass)}? (Other classes keep theirs.)`)) return;
    setDeleting(true);
    try {
      await fetch(`${API_BASE_URL}/fees/class-plan/${plan.id}`, { method: 'DELETE' });
      await fetchData();
      if (onDeleted) onDeleted();
    } finally { setDeleting(false); }
  };

  // Rename this Other fee for EVERY class that uses it (shared title), keeping
  // all payments and installments intact (they reference the plan by id).
  const doRename = async () => {
    const newTitle = form.title.trim();
    if (!newTitle) return alert('Please enter a fee name.');
    if (!plan) { setEditName(false); return; }
    if (newTitle === plan.title) { setEditName(false); return; }
    setRenaming(true);
    try {
      const res = await fetch(`${API_BASE_URL}/fees/other-fee/rename`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          institutionId: user.institutionId,
          academic_year_id: data.academic_year_id ?? null,
          old_title: plan.title, new_title: newTitle,
          userId: user?.id ?? null, userName: user?.name ?? null
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { alert(json.error || 'Failed to rename this fee.'); }
      else { await fetchData(); setEditName(false); if (onSaved) onSaved(plan.id, newTitle); }
    } finally { setRenaming(false); }
  };
  const cancelRename = () => { setForm(f => ({ ...f, title: plan?.title ?? '' })); setEditName(false); };

  const titleDisabled = !canEdit || (!titleEditable && !editName);

  return (
    <div className="ring-1 ring-black/5 shadow-sm rounded-lg bg-white p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="flex-1 max-w-md">
          <label className="text-xs font-semibold text-zinc-900 mb-1.5 flex items-center gap-1.5"><Tag className="size-3.5 text-primary" /> Title</label>
          <div className="flex items-center gap-2">
            <input value={form.title} disabled={titleDisabled}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              placeholder={isOther ? 'e.g. Books Fee, Library Fee' : ANNUAL_TITLE}
              className={`flex-1 min-w-0 rounded-md border shadow-sm bg-white px-3 h-9 text-sm font-medium text-zinc-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:bg-zinc-50 disabled:text-zinc-500 ${editName ? 'border-primary/40' : 'border-zinc-200'}`} />
            {isOther && plan && !titleEditable && canEdit && !editName && (
              <button onClick={() => setEditName(true)} title="Rename this fee for every class"
                className="inline-flex items-center gap-1 h-9 px-3 shrink-0 text-xs font-medium text-primary bg-white ring-1 ring-primary/30 shadow-sm rounded-md hover:bg-primary/5 transition-colors">
                <Pencil className="size-3.5" /> Edit
              </button>
            )}
            {editName && (
              <>
                <button onClick={doRename} disabled={renaming} title="Save the new name"
                  className="inline-flex items-center justify-center size-9 shrink-0 text-white bg-primary rounded-md hover:bg-primary/90 shadow-sm transition-colors disabled:opacity-50"><Check className="size-4" /></button>
                <button onClick={cancelRename} disabled={renaming} title="Cancel"
                  className="inline-flex items-center justify-center size-9 shrink-0 text-zinc-600 bg-white ring-1 ring-zinc-200 rounded-md hover:bg-zinc-50 transition-colors disabled:opacity-50"><X className="size-4" /></button>
              </>
            )}
          </div>
          {!isOther && <p className="text-[10px] text-zinc-400 mt-1">The academic fee title is fixed.</p>}
          {isOther && !titleEditable && !editName && <p className="text-[10px] text-zinc-400 mt-1">Shared title - set this class's amount below. Use Edit to rename it for every class.</p>}
          {isOther && editName && <p className="text-[10px] text-primary mt-1">Renaming updates this fee for every class and keeps all existing payments.</p>}
        </div>
        <div className="flex items-center gap-2">
          {isOther && plan && canEdit && (
            <button onClick={remove} disabled={deleting}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-4 shrink-0 text-xs font-medium text-red-600 bg-white ring-1 ring-red-200 shadow-sm rounded-md hover:bg-red-50 hover:text-red-700 transition-colors disabled:opacity-50">
              <Trash2 className="size-3.5" /> {deleting ? 'Removing...' : 'Remove'}
            </button>
          )}
          <button onClick={save} disabled={saving || !canEdit || editName}
            title={editName ? 'Finish renaming first (confirm or cancel the name).' : ''}
            className="w-full sm:w-auto h-9 px-6 min-w-[120px] bg-primary text-white rounded-md text-xs font-medium hover:bg-primary/90 transition-colors flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed">
            <Save className="size-3.5" /> {saving ? 'Saving...' : 'Save Structure'}
          </button>
        </div>
      </div>

      <div className="border-t border-zinc-100 pt-5">
        <h3 className="text-sm font-semibold text-zinc-900 flex items-center gap-2 mb-4">
          <IndianRupee className="size-4 text-primary" /> {form.title || (isOther ? 'New Fee' : ANNUAL_TITLE)} - {classLabel(selectedClass)}
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col">
            <label className="text-xs font-semibold text-zinc-900 mb-1.5">{isOther ? 'Fee Amount (this class)' : 'Full Fee (Academic)'}</label>
            <input type="number" min="0" value={form.full_fee} disabled={!canEdit}
              onChange={e => setForm(f => ({ ...f, full_fee: e.target.value }))} placeholder="e.g. 45000"
              className="w-full rounded-md border border-zinc-200 shadow-sm bg-white px-3 h-9 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:bg-zinc-50 disabled:text-zinc-400" />
            <p className="text-[10px] text-zinc-400 mt-1">The total if paid in a single payment.</p>
          </div>
          <div className="flex flex-col">
            <label className="text-xs font-semibold text-zinc-900 mb-1.5">Full Payment Due Date</label>
            <input type="date" value={form.full_due_date} disabled={!canEdit}
              onChange={e => setForm(f => ({ ...f, full_due_date: e.target.value }))}
              className="w-full rounded-md border border-zinc-200 shadow-sm bg-white px-3 h-9 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:bg-zinc-50 disabled:text-zinc-400" />
            <p className="text-[10px] text-zinc-400 mt-1">Shown to students; turns red once overdue.</p>
          </div>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-zinc-900">Installments (optional)</p>
            {canEdit && (
              <button onClick={addInstallment} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-primary hover:underline">
                <Plus className="size-3.5" /> Add installment
              </button>
            )}
          </div>
          {form.installments.length === 0 ? (
            <p className="text-[11px] text-zinc-400 italic">No installments. Add terms like "Term 1", "Term 2"... to let students pay in parts.</p>
          ) : (
            <div className="space-y-2">
              {form.installments.map((it, idx) => (
                <div key={idx} className="flex flex-col sm:flex-row sm:items-center gap-2 border border-zinc-200 rounded-lg p-3 bg-zinc-50/40 sm:border-0 sm:rounded-none sm:p-0 sm:bg-transparent">
                  <input value={it.label} disabled={!canEdit} onChange={e => updateInstallment(idx, 'label', e.target.value)} placeholder={`Installment ${idx + 1}`}
                    className="w-full sm:flex-1 rounded-md border border-zinc-200 shadow-sm bg-white px-3 h-9 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:bg-zinc-50 disabled:text-zinc-400" />
                  <input type="number" min="0" value={it.amount} disabled={!canEdit} onChange={e => updateInstallment(idx, 'amount', e.target.value)} placeholder="Amount"
                    className="w-full sm:w-36 rounded-md border border-zinc-200 shadow-sm bg-white px-3 h-9 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:bg-zinc-50 disabled:text-zinc-400" />
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <input type="date" value={it.due_date} disabled={!canEdit} onChange={e => updateInstallment(idx, 'due_date', e.target.value)}
                      className="flex-1 sm:w-44 rounded-md border border-zinc-200 shadow-sm bg-white px-3 h-9 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 disabled:bg-zinc-50 disabled:text-zinc-400" />
                    {canEdit && (
                      <button onClick={() => removeInstallment(idx)} title="Remove installment"
                        className="flex items-center justify-center size-9 shrink-0 bg-white text-zinc-600 border border-zinc-200 rounded-md hover:text-red-600 hover:bg-red-50 transition-colors shadow-sm">
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <div className={`text-[11px] mt-1 ${installTotal === fullFeeNum ? 'text-emerald-600' : 'text-amber-600'}`}>
                Installments total: {inr(installTotal)}
                {fullFeeNum > 0 && installTotal !== fullFeeNum && ` - does not match ${inr(fullFeeNum)}`}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AssignTable({ plan, category = 'annual', students, data, user, canEdit, fetchData, selectedClass }) {
  const [savingId, setSavingId] = useState(null);
  const fullFeeNum = plan ? Number(plan.full_fee) || 0 : 0;
  const showConcession = category === 'annual';

  const assignmentOf = useCallback(
    (sid) => (data.assignments || []).find(a => String(a.student_id) === String(sid) && String(a.plan_id) === String(plan?.id)) || null,
    [data.assignments, plan]
  );

  const setMode = async (student, mode) => {
    if (!canEdit || !plan) return;
    setSavingId(student.id);
    try {
      const res = await fetch(`${API_BASE_URL}/fees/assign`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          institutionId: user.institutionId, academic_year_id: data.academic_year_id ?? null,
          student_id: student.id, class_id: student.class_id, plan_id: plan.id,
          payment_mode: mode, userId: user?.id ?? null, userName: user?.name ?? null
        })
      });
      if (!res.ok) { const e = await res.json().catch(() => ({})); alert(e.error || 'Failed to assign.'); }
      await fetchData();
    } finally { setSavingId(null); }
  };

  const assignWholeClass = async (mode) => {
    if (!canEdit || !plan || students.length === 0) return;
    setSavingId('all');
    try {
      const res = await fetch(`${API_BASE_URL}/fees/assign-class`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          institutionId: user.institutionId, academic_year_id: data.academic_year_id ?? null,
          class_id: selectedClass.id, plan_id: plan.id, payment_mode: mode,
          student_ids: students.map(s => s.id), userId: user?.id ?? null, userName: user?.name ?? null
        })
      });
      if (!res.ok) { const e = await res.json().catch(() => ({})); alert(e.error || 'Failed to assign class.'); }
      await fetchData();
    } finally { setSavingId(null); }
  };

  return (
    <div className="ring-1 ring-black/5 shadow-sm rounded-lg bg-white overflow-hidden">
      <div className="flex items-center justify-between gap-3 flex-wrap p-4 border-b border-zinc-100">
        <h3 className="text-sm font-semibold text-zinc-900">
          Assign to Students <span className="text-zinc-500 font-normal">({students.length})</span>
        </h3>
        {canEdit && plan && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Assign all as</span>
            <button onClick={() => assignWholeClass('full')} disabled={savingId === 'all'}
              className="px-2.5 py-1.5 rounded-md text-[10px] font-semibold uppercase tracking-wider bg-white text-zinc-600 border border-zinc-200 shadow-sm hover:bg-zinc-50 disabled:opacity-50">Full</button>
            <button onClick={() => assignWholeClass('installment')} disabled={savingId === 'all'}
              className="px-2.5 py-1.5 rounded-md text-[10px] font-semibold uppercase tracking-wider bg-white text-zinc-600 border border-zinc-200 shadow-sm hover:bg-zinc-50 disabled:opacity-50">Installment</button>
          </div>
        )}
      </div>

      <div className="overflow-x-auto custom-scrollbar">
        <table className="w-full text-left border-collapse min-w-[720px]">
          <thead>
            <tr className="bg-zinc-50/50">
              {['Roll', 'Student', 'Payment Mode', 'Fee', ...(showConcession ? ['Concession'] : []), 'Net Payable'].map(h => (
                <th key={h} className="px-5 py-3 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider border-b border-zinc-100">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {students.length > 0 ? students.map(s => {
              const a = assignmentOf(s.id);
              const concession = a ? Number(a.concession_amount) || 0 : 0;
              const net = Math.max(0, fullFeeNum - concession);
              const mode = a ? a.payment_mode : '';
              return (
                <tr key={s.id} className="hover:bg-zinc-50/60 transition-colors">
                  <td className="px-5 py-3 text-xs font-medium text-zinc-400 tabular-nums">{s.roll_no || '-'}</td>
                  <td className="px-5 py-3 text-sm font-medium text-zinc-900">{s.name}</td>
                  <td className="px-5 py-3">
                    <div className="relative w-36">
                      <select value={mode} disabled={savingId === s.id || !plan || !canEdit} onChange={e => setMode(s, e.target.value)}
                        className="h-9 w-full appearance-none rounded border border-zinc-200 shadow-sm bg-white pl-2 pr-7 text-xs font-medium text-zinc-700 outline-none focus:ring-1 focus:ring-primary/40 cursor-pointer disabled:bg-zinc-50 disabled:text-zinc-400">
                        <option value="">- not set -</option>
                        <option value="full">Full Fee</option>
                        <option value="installment">Installment</option>
                      </select>
                      <ChevronDown className="size-3.5 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </td>
                  <td className="px-5 py-3 text-xs text-zinc-700 tabular-nums">{inr(fullFeeNum)}</td>
                  {showConcession && (
                    <td className="px-5 py-3 text-xs tabular-nums">
                      {concession > 0 ? <span className="text-amber-600">- {inr(concession)}</span> : <span className="text-zinc-300">-</span>}
                    </td>
                  )}
                  <td className="px-5 py-3 text-xs font-semibold text-zinc-900 tabular-nums">{inr(net)}</td>
                </tr>
              );
            }) : (
              <tr><td colSpan={showConcession ? 6 : 5} className="px-5 py-8 text-center text-xs text-zinc-500 italic">No active students in this class.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {!plan && students.length > 0 && (
        <p className="px-5 py-3 text-[11px] font-medium text-amber-800 bg-amber-50/50 border-t border-amber-100">
          Save the fee structure above (set an amount for this class) before assigning a payment mode.
        </p>
      )}
    </div>
  );
}