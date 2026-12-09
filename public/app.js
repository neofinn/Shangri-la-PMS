/* Shangri-la PMS - single page web app (no build step). */
(() => {
  'use strict';

  // ---------- state & utils ----------
  const S = { user: null, meta: null, users: [] };
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isMgr = () => S.user && (S.user.role === 'admin' || S.user.role === 'manager');
  const isAdmin = () => S.user && S.user.role === 'admin';

  function localDate(d = new Date()) {
    const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return z.toISOString().slice(0, 10);
  }
  const today = () => localDate();
  function fmtDate(d) {
    if (!d) return '';
    const dt = new Date(d.length === 10 ? d + 'T00:00:00' : d.replace(' ', 'T') + (d.includes('T') ? '' : 'Z'));
    return dt.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function fmtDateTime(d) {
    if (!d) return '';
    const dt = new Date(d.replace(' ', 'T') + (d.includes('T') || d.endsWith('Z') ? '' : 'Z'));
    return dt.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function dueHtml(d, status) {
    if (!d) return '<span class="muted">—</span>';
    if (status === 'Done') return esc(fmtDate(d));
    const t = today();
    const days = Math.round((new Date(d) - new Date(t)) / 86400000);
    if (days < 0) return `<span class="overdue" title="${-days} day(s) overdue">${esc(fmtDate(d))}</span>`;
    if (days <= 2) return `<span class="due-soon">${esc(fmtDate(d))}</span>`;
    return esc(fmtDate(d));
  }
  const cls = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  const statusBadge = (s) => `<span class="badge s-${cls(s)}">${esc(s)}</span>`;
  const prioBadge = (p) => `<span class="badge p-${cls(p)}">${esc(p)}</span>`;
  const scopeBadge = (s) => (s === 'Full' ? '<span class="badge full" title="Whole project assigned">FULL PROJECT</span>' : '');
  const pkgBadge = (t) => (t.package_name ? `<span class="badge addwork" title="Added work: ${esc(t.package_name)}">+ ${esc(t.package_name)}</span>` : '');
  const pkgOptions = (packages, sel) => `<option value="">Original scope</option>` + packages
    .map((w) => `<option value="${w.id}" ${String(w.id) === String(sel ?? '') ? 'selected' : ''}>+ ${esc(w.name)}${w.reference ? ` (${esc(w.reference)})` : ''}</option>`).join('');
  // Clipboard API needs HTTPS; on a NAS over plain http fall back to execCommand.
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(() => toast('Copied'), () => copyFallback(text));
    }
    copyFallback(text);
  }
  function copyFallback(text) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Copied'); } catch { toast('Copy failed - select the text manually', true); }
    ta.remove();
  }
  const bar = (p) => `<div class="progress" title="${Number(p) || 0}%"><i style="width:${Math.min(100, Number(p) || 0)}%"></i></div>`;
  const hrs = (h) => `${Math.round((Number(h) || 0) * 10) / 10}h`;

  async function api(path, opts = {}) {
    const res = await fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/login') { S.user = null; location.hash = '#/login'; throw new Error(data.error || 'Not logged in'); }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function toast(msg, isErr) {
    const d = document.createElement('div');
    d.textContent = msg;
    if (isErr) d.className = 'e';
    $('#toast').appendChild(d);
    setTimeout(() => d.remove(), 3500);
  }

  function formData(form) {
    const o = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') o[el.name] = el.checked;
      else o[el.name] = el.value;
    }
    return o;
  }

  const userOptions = (sel, { blank = 'Unassigned', onlyActive = true } = {}) =>
    `<option value="">${esc(blank)}</option>` + S.users.filter((u) => !onlyActive || u.active)
      .map((u) => `<option value="${u.id}" ${String(u.id) === String(sel) ? 'selected' : ''}>${esc(u.name)}${u.designation ? ' — ' + esc(u.designation) : ''}</option>`).join('');
  const opts = (list, sel) => list.map((v) => `<option ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');

  // ---------- modal ----------
  function modal(html, onMount) {
    const root = $('#modal-root');
    root.innerHTML = `<div class="modal-bg"><div class="modal">${html}</div></div>`;
    const bg = $('.modal-bg', root);
    const close = () => { root.innerHTML = ''; document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
    $$('[data-close]', root).forEach((b) => b.addEventListener('click', close));
    const first = $('input, select, textarea', root);
    if (first) first.focus();
    if (onMount) onMount($('.modal', root), close);
    return close;
  }

  // In-page confirmation dialog (window.confirm is blocked in some embedded viewers).
  function confirmBox(message, okLabel = 'OK') {
    return new Promise((resolve) => {
      let answered = false;
      const done = (v) => { if (!answered) { answered = true; resolve(v); } };
      modal(`<h2>Please confirm</h2><p>${esc(message)}</p>
        <div class="actions"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary danger-fill" id="cb-ok">${esc(okLabel)}</button></div>`,
      (el, closeFn) => {
        $('#cb-ok', el).addEventListener('click', () => { done(true); closeFn(); });
        $('#cb-ok', el).focus();
      });
      // Any other way of closing (Cancel, Esc, clicking outside) means no.
      const obs = new MutationObserver(() => { if (!$('#modal-root').children.length) { obs.disconnect(); done(false); } });
      obs.observe($('#modal-root'), { childList: true });
    });
  }

  function formModal({ title, body, submit = 'Save', onSubmit, onMount }) {
    modal(`<h2>${esc(title)}</h2><form>${body}<div class="err"></div>
      <div class="actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${esc(submit)}</button></div></form>`,
    (el, close) => {
      const form = $('form', el);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('button.primary', form);
        btn.disabled = true;
        try {
          await onSubmit(formData(form), form);
          close();
        } catch (err) {
          $('.err', form).textContent = err.message;
          btn.disabled = false;
        }
      });
      if (onMount) onMount(form);
    });
  }

  // ---------- forms ----------
  function projectForm(p = {}) {
    const s = S.meta;
    return `
      <div class="row">
        <div class="field"><label>Project code *</label><input name="code" value="${esc(p.code)}" ${p.id ? 'disabled' : ''} placeholder="e.g. SE-2401" required></div>
        <div class="field" style="grid-column: span 2"><label>Project name *</label><input name="name" value="${esc(p.name)}" required placeholder="e.g. Warehouse Building - Steel Detailing"></div>
      </div>
      <div class="row">
        <div class="field"><label>Client (fabricator / contractor)</label><input name="client" value="${esc(p.client)}"></div>
        <div class="field"><label>Site location</label><input name="location" value="${esc(p.location)}"></div>
      </div>
      <div class="row">
        <div class="field"><label>Software</label><input name="software" value="${esc(p.software)}" placeholder="Tekla, SDS2, AutoCAD…" list="sw-list">
          <datalist id="sw-list"><option>Tekla Structures</option><option>SDS2</option><option>AutoCAD</option><option>Revit</option><option>Advance Steel</option></datalist></div>
        <div class="field"><label>Project lead</label><select name="lead_id">${userOptions(p.lead_id, { blank: 'None' })}</select></div>
        <div class="field"><label>Status</label><select name="status">${opts(s.projectStatuses, p.status || 'Active')}</select></div>
      </div>
      <div class="row">
        <div class="field"><label>Start date</label><input type="date" name="start_date" value="${esc(p.start_date)}"></div>
        <div class="field"><label>Deadline (submission)</label><input type="date" name="due_date" value="${esc(p.due_date)}"></div>
      </div>
      <div class="field"><label>Project folder on NAS</label><input name="nas_path" value="${esc(p.nas_path)}" placeholder="e.g. \\\\NAS\\Projects\\SE-2401  or  /volume1/Projects/SE-2401"></div>
      <div class="field"><label>Scope / description</label><textarea name="description" placeholder="Scope of work, contract drawings, codes, special requirements…">${esc(p.description)}</textarea></div>`;
  }

  function taskForm(t = {}, { projects, packages = [] } = {}) {
    const s = S.meta;
    return `
      ${projects ? `<div class="field"><label>Project *</label><select name="project_id" required><option value="">Select project…</option>${projects.map((p) => `<option value="${p.id}" ${String(p.id) === String(t.project_id) ? 'selected' : ''}>${esc(p.code)} — ${esc(p.name)}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label>Belongs to</label><select name="package_id">${pkgOptions(packages, t.package_id)}</select></div>
      <div class="field"><label>Title *</label><input name="title" value="${esc(t.title)}" required placeholder="e.g. Model Level 2 framing & connections"></div>
      <div class="row">
        <div class="field"><label>Work type</label><select name="type">${opts(s.taskTypes, t.type || '3D Modeling')}</select></div>
        <div class="field"><label>Area / sequence / grid</label><input name="area" value="${esc(t.area)}" placeholder="e.g. Seq 2, Grid A-D / 1-5"></div>
        <div class="field"><label>Scope</label><select name="scope"><option value="Part" ${t.scope !== 'Full' ? 'selected' : ''}>Part of project</option><option value="Full" ${t.scope === 'Full' ? 'selected' : ''}>Full project</option></select></div>
      </div>
      <div class="row">
        <div class="field"><label>Assign to</label><select name="assignee_id">${userOptions(t.assignee_id)}</select></div>
        <div class="field"><label>Priority</label><select name="priority">${opts(s.priorities, t.priority || 'Medium')}</select></div>
        <div class="field"><label>Status</label><select name="status">${opts(s.taskStatuses, t.status || 'To Do')}</select></div>
      </div>
      <div class="row">
        <div class="field"><label>Start date</label><input type="date" name="start_date" value="${esc(t.start_date)}"></div>
        <div class="field"><label>Deadline</label><input type="date" name="due_date" value="${esc(t.due_date)}"></div>
        <div class="field"><label>Estimated hours</label><input type="number" step="0.5" min="0" name="estimated_hours" value="${esc(t.estimated_hours)}"></div>
      </div>
      <div class="field"><label>Instructions / details</label><textarea name="description" placeholder="Reference drawings, RFIs, revision clouds, checklist…">${esc(t.description)}</textarea></div>`;
  }

  async function newTaskModal({ projectId, packageId } = {}) {
    const { projects } = await api('/projects');
    const open = projects.filter((p) => !['Completed', 'Cancelled'].includes(p.status) || String(p.id) === String(projectId));
    if (!open.length) return toast('Create a project first', true);
    const packages = projectId ? (await api(`/projects/${projectId}/packages`)).packages : [];
    formModal({
      title: 'New ticket', submit: 'Create ticket',
      body: taskForm({ project_id: projectId, package_id: packageId }, { projects: open, packages }),
      onMount: (form) => {
        // Reload the "Belongs to" choices when the project changes.
        form.elements.project_id.addEventListener('change', async (e) => {
          const list = e.target.value ? (await api(`/projects/${e.target.value}/packages`)).packages : [];
          form.elements.package_id.innerHTML = pkgOptions(list, '');
        });
      },
      onSubmit: async (d) => {
        const r = await api('/tasks', { method: 'POST', body: d });
        toast(`${r.key} created`);
        route();
      },
    });
  }

  async function editTaskModal(t) {
    const { packages } = await api(`/projects/${t.project_id}/packages`);
    formModal({
      title: `Edit ${t.key}`,
      body: taskForm(t, { packages }),
      onSubmit: async (d) => { await api(`/tasks/${t.id}`, { method: 'PUT', body: d }); toast('Ticket updated'); route(); },
    });
  }

  function newProjectModal() {
    formModal({
      title: 'New project', submit: 'Create project', body: projectForm(),
      onSubmit: async (d) => { const r = await api('/projects', { method: 'POST', body: d }); toast('Project created'); location.hash = `#/projects/${r.id}`; },
    });
  }

  function editProjectModal(p) {
    formModal({
      title: `Edit ${p.code}`, body: projectForm(p),
      onSubmit: async (d) => { await api(`/projects/${p.id}`, { method: 'PUT', body: d }); toast('Project updated'); route(); },
    });
  }

  function assignFullModal(p) {
    formModal({
      title: `Assign whole project — ${p.code}`, submit: 'Assign project',
      body: `<p class="muted" style="margin-top:0">Creates one <b>Full Project</b> ticket covering the complete scope, assigned to a single engineer. You can still split work into part tickets later.</p>
        <div class="row">
          <div class="field"><label>Engineer *</label><select name="assignee_id" required>${userOptions('', { blank: 'Select engineer…' })}</select></div>
          <div class="field"><label>Deadline</label><input type="date" name="due_date" value="${esc(p.due_date)}"></div>
          <div class="field"><label>Estimated hours</label><input type="number" min="0" step="0.5" name="estimated_hours"></div>
        </div>
        <div class="field"><label>Instructions</label><textarea name="description">${esc(p.description)}</textarea></div>`,
      onSubmit: async (d) => { const r = await api(`/projects/${p.id}/assign-full`, { method: 'POST', body: d }); toast(`${r.key} created`); route(); },
    });
  }

  // New work added to an existing project (extra scope, change order, revision…).
  function packageModal(p, w) {
    const editing = !!w;
    w = w || {};
    formModal({
      title: editing ? `Edit added work — ${w.name}` : `Add new work — ${p.code}`, submit: editing ? 'Save' : 'Add new work',
      body: `${editing ? '' : `<p class="muted" style="margin-top:0">Use this when the client sends extra scope, a change order or a revision for this project.
          It is tracked separately from the original scope so you can see its progress and hours (and bill it).
          ${['Completed', 'Cancelled', 'On Hold'].includes(p.status) ? `<br><b>This project is ${esc(p.status)} — it will be re-opened as Active.</b>` : ''}</p>`}
        <div class="row">
          <div class="field" style="grid-column: span 2"><label>What is the new work? *</label><input name="name" value="${esc(w.name)}" required placeholder="e.g. Canopy extension at Grid 14-16"></div>
          <div class="field"><label>Client reference</label><input name="reference" value="${esc(w.reference)}" placeholder="CO-03, RFI-12, Rev C…"></div>
        </div>
        <div class="row">
          <div class="field"><label>Received on</label><input type="date" name="received_date" value="${esc(w.received_date || today())}"></div>
          <div class="field"><label>Deadline</label><input type="date" name="due_date" value="${esc(w.due_date)}"></div>
        </div>
        <div class="field"><label>Details</label><textarea name="description" placeholder="What changed, reference drawings / emails…">${esc(w.description)}</textarea></div>
        ${editing ? '' : `<fieldset style="border:1px solid var(--line);border-radius:6px;padding:10px 12px 0;margin:0 0 12px">
          <legend class="small muted">Optional — assign it straight away as one ticket (or split it into tickets afterwards)</legend>
          <div class="row">
            <div class="field"><label>Assign to</label><select name="assignee_id">${userOptions('', { blank: "Don't assign yet" })}</select></div>
            <div class="field"><label>Work type</label><select name="type">${opts(S.meta.taskTypes, 'Revision')}</select></div>
            <div class="field"><label>Priority</label><select name="priority">${opts(S.meta.priorities, 'High')}</select></div>
            <div class="field"><label>Est. hours</label><input type="number" min="0" step="0.5" name="estimated_hours"></div>
          </div></fieldset>`}`,
      onSubmit: async (d) => {
        if (editing) { await api(`/packages/${w.id}`, { method: 'PUT', body: d }); toast('Saved'); }
        else {
          const r = await api(`/projects/${p.id}/packages`, { method: 'POST', body: d });
          toast(r.task ? `New work added — ${r.task.key} created` : 'New work added');
          location.hash = `#/projects/${p.id}/scope`;
        }
        route();
      },
    });
  }

  function dayEndModal(t, note) {
    const n = note || {};
    formModal({
      title: `Day-end note — ${t.key}`, submit: 'Save note',
      body: `<p class="muted" style="margin-top:0">${esc(t.title)}</p>
        <div class="row">
          <div class="field"><label>Date</label><input type="date" name="note_date" value="${esc(n.note_date || today())}" max="${today()}"></div>
          <div class="field"><label>Hours worked *</label><input type="number" name="hours" min="0" max="24" step="0.25" value="${esc(n.hours ?? '')}" required></div>
          <div class="field"><label>Overall progress %</label><input type="number" name="progress" min="0" max="100" value="${esc(n.progress ?? t.progress ?? '')}"></div>
        </div>
        <div class="field"><label>Work done today *</label><textarea name="work_done" required placeholder="e.g. Modeled beams on grid A-C, L2; added shear plate connections">${esc(n.work_done)}</textarea></div>
        <div class="field"><label>Plan for next day</label><textarea name="next_steps" style="min-height:50px">${esc(n.next_steps)}</textarea></div>
        <div class="field"><label>Blockers / RFIs / questions</label><textarea name="blockers" style="min-height:50px" placeholder="Missing info, clashes, pending RFI answers…">${esc(n.blockers)}</textarea></div>`,
      onSubmit: async (d) => { await api(`/tasks/${t.id}/notes`, { method: 'POST', body: d }); toast('Day-end note saved'); route(); },
    });
  }

  // ---------- rendering helpers ----------
  function noteHtml(n, { showTask = false, canDelete = false } = {}) {
    return `<div class="note">
      <div class="h"><b>${esc(n.user_name)}</b><span>${esc(fmtDate(n.note_date))}</span><span>· ${hrs(n.hours)}</span>
        ${n.progress != null ? `<span>· ${n.progress}% complete</span>` : ''}
        ${showTask ? `<span>· <a href="#/tasks/${n.task_id}">${esc(n.task_key)}</a> ${esc(n.task_title || '')}</span>` : ''}
        ${canDelete ? `<span style="margin-left:auto"><a href="#" data-del-note="${n.id}" class="small">delete</a></span>` : ''}</div>
      <dl><dt>Work done</dt><dd>${esc(n.work_done)}</dd>
        ${n.next_steps ? `<dt>Next</dt><dd>${esc(n.next_steps)}</dd>` : ''}
        ${n.blockers ? `<dt class="blk">Blockers</dt><dd class="blk">${esc(n.blockers)}</dd>` : ''}</dl></div>`;
  }

  function taskTable(tasks, { showProject = true, showAssignee = true } = {}) {
    if (!tasks.length) return '<div class="empty">No tickets</div>';
    return `<div class="table-wrap"><table><thead><tr><th>Key</th><th>Title</th>${showProject ? '<th>Project</th>' : ''}<th>Type</th>
      ${showAssignee ? '<th>Assignee</th>' : ''}<th>Status</th><th>Priority</th><th>Deadline</th><th>Progress</th><th class="right">Hours</th></tr></thead><tbody>
      ${tasks.map((t) => `<tr class="click" data-href="#/tasks/${t.id}">
        <td class="mono nowrap">${esc(t.key)}</td>
        <td>${esc(t.title)} ${scopeBadge(t.scope)}${pkgBadge(t)}${t.area ? `<div class="muted small">${esc(t.area)}</div>` : ''}</td>
        ${showProject ? `<td class="nowrap">${esc(t.project_code)}</td>` : ''}
        <td class="small">${esc(t.type)}</td>
        ${showAssignee ? `<td class="nowrap">${t.assignee_name ? esc(t.assignee_name) : '<span class="muted">Unassigned</span>'}</td>` : ''}
        <td>${statusBadge(t.status)}</td><td>${prioBadge(t.priority)}</td>
        <td class="nowrap">${dueHtml(t.due_date, t.status)}</td>
        <td>${bar(t.progress)}<div class="small muted">${t.progress || 0}%</div></td>
        <td class="right nowrap">${hrs(t.hours_logged)}${t.estimated_hours ? `<span class="muted"> / ${hrs(t.estimated_hours)}</span>` : ''}</td></tr>`).join('')}
      </tbody></table></div>`;
  }

  function bindRowLinks(root) {
    $$('tr[data-href]', root).forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.closest('a,button,input,select')) return;
      location.hash = tr.dataset.href;
    }));
  }

  function bindDeleteNotes(root) {
    $$('[data-del-note]', root).forEach((a) => a.addEventListener('click', async (e) => {
      e.preventDefault();
      if (!(await confirmBox('Delete this day-end note?', 'Delete'))) return;
      try { await api(`/notes/${a.dataset.delNote}`, { method: 'DELETE' }); toast('Note deleted'); route(); } catch (err) { toast(err.message, true); }
    }));
  }

  // ---------- layout ----------
  function shell(active, content) {
    const links = [
      ['dashboard', '#/', 'Dashboard'],
      ['dayend', '#/day-end', 'Day-end Report'],
      ['mywork', '#/my-work', 'My Tickets'],
      ['projects', '#/projects', 'Projects'],
      ['tasks', '#/tasks', 'All Tickets'],
      ...(isMgr() ? [['reports', '#/reports', 'Reports']] : []),
      ['team', '#/team', 'Team'],
    ];
    $('#app').innerHTML = `<div class="shell">
      <aside class="side">
        <div class="brand">Shangri-la Engineering<small>Project Management</small></div>
        <nav class="nav">${links.map(([k, h, l]) => `<a href="${h}" class="${k === active ? 'active' : ''}">${l}</a>`).join('')}</nav>
        <div class="who"><b>${esc(S.user.name)}</b>${esc(S.user.designation || S.user.role)}<br>
          <a href="#/account">Account</a> · <a href="#" id="logout">Log out</a></div>
      </aside>
      <main class="main">${content}</main></div>`;
    $('#logout').addEventListener('click', async (e) => {
      e.preventDefault();
      await api('/logout', { method: 'POST' }).catch(() => {});
      S.user = null; location.hash = '#/login';
    });
    bindRowLinks($('.main'));
    return $('.main');
  }

  // ---------- pages ----------
  function loginPage() {
    $('#app').innerHTML = `<div class="login"><form class="box">
      <h1>Shangri-la Engineering</h1><p class="muted" style="margin-top:0">Project Management System</p>
      <div class="field"><label>Email</label><input name="email" type="email" autocomplete="username" required></div>
      <div class="field"><label>Password</label><input name="password" type="password" autocomplete="current-password" required></div>
      <div class="err"></div><button class="btn primary" style="width:100%;justify-content:center">Log in</button></form></div>`;
    const form = $('.login form');
    $('input', form).focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const { user } = await api('/login', { method: 'POST', body: formData(form) });
        S.user = user;
        await loadBase();
        location.hash = '#/';
      } catch (err) { $('.err', form).textContent = err.message; }
    });
  }

  async function dashboardPage() {
    const d = await api(`/dashboard?today=${today()}`);
    const missing = d.myTasks.filter((t) => t.status === 'In Progress' && !t.noted_today);
    let html = `<div class="page-head"><div><h1>Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${esc(S.user.name.split(' ')[0])}</h1>
      <div class="muted">${esc(fmtDate(d.today))}</div></div><div class="spacer"></div>
      ${isMgr() ? '<button class="btn" id="np">+ New project</button><button class="btn primary" id="nt">+ New ticket</button>' : '<a class="btn primary" href="#/day-end">Write day-end report</a>'}</div>`;

    if (missing.length) html += `<div class="alert">You have ${missing.length} in-progress ticket(s) without a day-end note for today. <a href="#/day-end">Add your day-end report →</a></div>`;

    if (d.stats) {
      const s = d.stats;
      html += `<div class="stats">
        <div class="stat"><div class="v">${s.activeProjects}</div><div class="l">Active projects</div></div>
        <div class="stat"><div class="v">${s.openTasks}</div><div class="l">Open tickets</div></div>
        <div class="stat ${s.overdue ? 'bad' : ''}"><div class="v">${s.overdue}</div><div class="l">Overdue</div></div>
        <div class="stat"><div class="v">${s.inReview}</div><div class="l">Awaiting checking</div></div>
        <div class="stat ${s.unassigned ? 'warn' : ''}"><div class="v">${s.unassigned}</div><div class="l">Unassigned</div></div>
        <div class="stat"><div class="v">${hrs(s.hoursToday)}</div><div class="l">Hours logged today</div></div></div>`;
    }

    html += `<div class="grid ${d.stats ? 'side-col' : ''}"><div>
      <div class="panel"><h2>My open tickets <span class="muted small">(${d.myTasks.length} · ${hrs(d.myHoursToday)} logged today)</span></h2>
      ${taskTable(d.myTasks, { showAssignee: false })}</div>`;
    if (d.stats) {
      html += `<div class="panel"><h2>Overdue</h2>${taskTable(d.overdueTasks)}</div>
        <div class="panel"><h2>Due in the next 7 days</h2>${taskTable(d.dueSoon)}</div>`;
    }
    html += '</div>';
    if (d.stats) {
      html += `<div><div class="panel"><h2>Team today</h2><table><thead><tr><th>Engineer</th><th class="right">Active</th><th class="right">Hours</th><th>Note</th></tr></thead><tbody>
        ${d.team.map((u) => `<tr><td>${esc(u.name)}${u.overdue ? ` <span class="badge p-urgent" title="overdue tickets">${u.overdue} late</span>` : ''}</td>
          <td class="right">${u.active_tasks}</td><td class="right">${hrs(u.hours)}</td>
          <td>${u.notes ? '<span class="badge s-done">✓ sent</span>' : u.active_tasks ? '<span class="badge s-onhold">pending</span>' : '<span class="muted small">—</span>'}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">No team members yet</td></tr>'}
        </tbody></table><div style="margin-top:10px"><a href="#/reports">Open daily report →</a></div></div>
        <div class="panel"><h2>Recent blockers</h2>${d.blockers.length ? d.blockers.map((n) => `<div class="note"><div class="h"><b>${esc(n.user_name)}</b><span>${esc(fmtDate(n.note_date))}</span>
          <a href="#/tasks/${n.task_id}">${esc(n.task_key)}</a></div><div class="blk pre" style="color:var(--bad)">${esc(n.blockers)}</div></div>`).join('') : '<div class="empty">No blockers reported 👍</div>'}</div></div>`;
    }
    html += '</div>';
    const m = shell('dashboard', html);
    $('#np', m)?.addEventListener('click', newProjectModal);
    $('#nt', m)?.addEventListener('click', () => newTaskModal());
  }

  async function dayEndPage() {
    const date = sessionStorage.dayEndDate || today();
    const [{ tasks: open }, { notes }] = await Promise.all([
      api('/tasks?assignee=me&status=open'),
      api(`/my-notes?date=${date}`),
    ]);
    // Also show tickets finished that day, if a note was written on them.
    const tasks = [...open];
    for (const n of notes) if (!tasks.some((t) => t.id === n.task_id)) tasks.push(n.task);
    const mine = (t) => notes.find((n) => n.task_id === t.id);
    const total = notes.reduce((s, n) => s + (Number(n.hours) || 0), 0);

    const html = `<div class="page-head"><div><h1>Day-end report</h1>
      <div class="muted">Log what you worked on, hours and blockers for each ticket. Managers see this in the daily report.</div></div>
      <div class="spacer"></div><label style="margin:0">Date</label><input type="date" id="de-date" value="${esc(date)}" max="${today()}" style="width:auto">
      <span class="badge" style="font-size:13px">Total: ${hrs(total)}</span></div>
      ${tasks.length ? tasks.map((t) => {
        const n = mine(t) || {};
        return `<form class="dayend-task ${n.id ? 'done' : ''}" data-id="${t.id}">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
            <a class="mono" href="#/tasks/${t.id}">${esc(t.key)}</a><b>${esc(t.title)}</b> ${scopeBadge(t.scope)}${pkgBadge(t)}
            <span class="muted small">${esc(t.project_code)} · ${esc(t.type)}</span>${statusBadge(t.status)}
            <span class="small">Due ${dueHtml(t.due_date, t.status)}</span>
            ${n.id ? '<span class="badge s-done" style="margin-left:auto">✓ Saved</span>' : ''}</div>
          <div class="row" style="grid-template-columns: 110px 110px 1fr">
            <div class="field"><label>Hours</label><input type="number" name="hours" min="0" max="24" step="0.25" value="${esc(n.hours ?? '')}"></div>
            <div class="field"><label>Progress %</label><input type="number" name="progress" min="0" max="100" value="${esc(n.progress ?? t.progress ?? 0)}"></div>
            <div class="field"><label>Status</label><select name="status">${opts(S.meta.taskStatuses, t.status)}</select></div>
          </div>
          <div class="row">
            <div class="field"><label>Work done</label><textarea name="work_done" placeholder="What did you complete today?">${esc(n.work_done)}</textarea></div>
            <div class="field"><label>Next steps</label><textarea name="next_steps">${esc(n.next_steps)}</textarea></div>
            <div class="field"><label>Blockers / RFIs</label><textarea name="blockers">${esc(n.blockers)}</textarea></div>
          </div>
          <div class="err"></div><button class="btn primary sm">${n.id ? 'Update' : 'Save'} note</button></form>`;
      }).join('') : '<div class="panel empty">You have no open tickets assigned. 🎉</div>'}`;
    const m = shell('dayend', html);
    $('#de-date', m).addEventListener('change', (e) => { sessionStorage.dayEndDate = e.target.value; route(); });
    $$('form.dayend-task', m).forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = formData(f);
      const t = tasks.find((x) => String(x.id) === f.dataset.id);
      try {
        if (!d.work_done.trim()) throw new Error('Describe the work done');
        await api(`/tasks/${t.id}/notes`, { method: 'POST', body: { ...d, note_date: date } });
        if (d.status !== t.status) await api(`/tasks/${t.id}`, { method: 'PUT', body: { status: d.status } });
        toast(`${t.key} note saved`);
        route();
      } catch (err) { $('.err', f).textContent = err.message; }
    }));
  }

  async function myWorkPage() {
    const { tasks } = await api('/tasks?assignee=me');
    const open = tasks.filter((t) => t.status !== 'Done');
    const done = tasks.filter((t) => t.status === 'Done');
    shell('mywork', `<div class="page-head"><h1>My tickets</h1><div class="spacer"></div><a class="btn primary" href="#/day-end">Day-end report</a></div>
      <div class="panel"><h2>Open (${open.length})</h2>${taskTable(open, { showAssignee: false })}</div>
      <div class="panel"><h2>Completed (${done.length})</h2>${taskTable(done.slice(0, 50), { showAssignee: false })}</div>`);
  }

  async function projectsPage() {
    const { projects } = await api(`/projects?today=${today()}`);
    const filter = sessionStorage.projFilter || 'open';
    const list = projects.filter((p) => filter === 'all' || (filter === 'open' ? !['Completed', 'Cancelled'].includes(p.status) : p.status === filter));
    const m = shell('projects', `<div class="page-head"><h1>Projects</h1><div class="spacer"></div>
      <select id="pf" style="width:auto"><option value="open">Open projects</option><option value="all">All projects</option>${opts(S.meta.projectStatuses, '')}</select>
      ${isMgr() ? '<button class="btn primary" id="np">+ New project</button>' : ''}</div>
      <div class="panel">${list.length ? `<div class="table-wrap"><table><thead><tr><th>Code</th><th>Project</th><th>Client</th><th>Lead</th><th>Status</th><th>Deadline</th><th>Tickets</th><th>Progress</th><th class="right">Hours</th></tr></thead><tbody>
      ${list.map((p) => `<tr class="click" data-href="#/projects/${p.id}"><td class="mono nowrap">${esc(p.code)}</td><td><b>${esc(p.name)}</b>${p.package_count ? ` <span class="badge addwork">+${p.package_count} added work</span>` : ''}${p.software ? `<div class="small muted">${esc(p.software)}</div>` : ''}</td>
        <td>${esc(p.client || '')}</td><td class="nowrap">${esc(p.lead_name || '—')}</td><td>${statusBadge(p.status)}</td>
        <td class="nowrap">${dueHtml(p.due_date, p.status === 'Completed' ? 'Done' : '')}</td>
        <td class="nowrap">${p.done_count}/${p.task_count} done${p.overdue_count ? ` <span class="badge p-urgent">${p.overdue_count} late</span>` : ''}</td>
        <td>${bar(p.progress)}<div class="small muted">${p.progress || 0}%</div></td>
        <td class="right nowrap">${hrs(p.hours_logged)}${p.hours_estimated ? `<span class="muted"> / ${hrs(p.hours_estimated)}</span>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">No projects</div>'}</div>`);
    $('#pf', m).value = filter;
    $('#pf', m).addEventListener('change', (e) => { sessionStorage.projFilter = e.target.value; route(); });
    $('#np', m)?.addEventListener('click', newProjectModal);
  }

  async function projectPage(id, tab = 'board') {
    const d = await api(`/projects/${id}?today=${today()}`);
    const p = d.project;
    const tabs = [['board', 'Board'], ['list', 'Tickets'], ['scope', `Scope &amp; added work${d.packages.length ? ` (${d.packages.length})` : ''}`],
      ['notes', 'Day-end notes'], ['activity', 'Activity'], ['details', 'Details']];
    // Board / list can be narrowed to the original scope or one piece of added work.
    const fkey = `pkgFilter_${p.id}`;
    let pf = sessionStorage[fkey] || '';
    if (pf && pf !== 'original' && !d.packages.some((w) => String(w.id) === pf)) pf = '';
    const shown = d.tasks.filter((t) => !pf || (pf === 'original' ? !t.package_id : String(t.package_id) === pf));
    const pkgFilter = d.packages.length ? `<div class="filters"><select id="pkf" style="width:auto"><option value="">All work</option>
      <option value="original" ${pf === 'original' ? 'selected' : ''}>Original scope only</option>
      ${d.packages.map((w) => `<option value="${w.id}" ${String(w.id) === pf ? 'selected' : ''}>+ ${esc(w.name)}</option>`).join('')}</select></div>` : '';
    let body = '';
    if (tab === 'board') {
      body = pkgFilter + `<div class="board">${S.meta.taskStatuses.map((s) => {
        const ts = shown.filter((t) => t.status === s);
        return `<div class="col" data-status="${esc(s)}"><h3><span>${esc(s)}</span><span>${ts.length}</span></h3>
          ${ts.map((t) => `<div class="card" data-id="${t.id}" draggable="${isMgr() || t.assignee_id === S.user.id}">
            <div class="k">${esc(t.key)} · ${esc(t.type)}</div><div class="t">${esc(t.title)}</div>
            ${t.area ? `<div class="small muted" style="margin-bottom:6px">${esc(t.area)}</div>` : ''}
            <div class="m">${scopeBadge(t.scope)}${pkgBadge(t)}${prioBadge(t.priority)}<span>${t.assignee_name ? esc(t.assignee_name) : '<i>Unassigned</i>'}</span></div>
            <div class="m" style="margin-top:6px"><span>${dueHtml(t.due_date, t.status)}</span><span style="margin-left:auto">${hrs(t.hours_logged)}</span></div>
            <div style="margin-top:6px">${bar(t.progress)}</div></div>`).join('')}</div>`;
      }).join('')}</div>`;
    } else if (tab === 'list') {
      body = pkgFilter + `<div class="panel">${taskTable(shown, { showProject: false })}</div>`;
    } else if (tab === 'scope') {
      const sum = (ts) => ({
        n: ts.length, done: ts.filter((t) => t.status === 'Done').length,
        prog: ts.length ? Math.round(ts.reduce((a, t) => a + (Number(t.progress) || 0), 0) / ts.length) : 0,
        hrs: ts.reduce((a, t) => a + (Number(t.hours_logged) || 0), 0), est: ts.reduce((a, t) => a + (Number(t.estimated_hours) || 0), 0),
      });
      const rowHtml = (label, sub, ts, w) => {
        const x = sum(ts);
        return `<tr><td><b>${label}</b>${sub ? `<div class="small muted">${sub}</div>` : ''}</td>
          <td class="nowrap">${w ? esc(fmtDate(w.received_date) || '—') : esc(fmtDate(p.start_date) || '—')}</td>
          <td class="nowrap">${w ? dueHtml(w.due_date, x.n && x.done === x.n ? 'Done' : '') : dueHtml(p.due_date, p.status === 'Completed' ? 'Done' : '')}</td>
          <td class="nowrap">${x.done}/${x.n} done</td><td>${bar(x.prog)}<div class="small muted">${x.prog}%</div></td>
          <td class="right nowrap">${hrs(x.hrs)}${x.est ? `<span class="muted"> / ${hrs(x.est)}</span>` : ''}</td>
          <td class="right nowrap">${isMgr() ? `<button class="btn sm" data-addt="${w ? w.id : ''}">+ Ticket</button>` : ''}
            ${isMgr() && w ? `<button class="btn sm" data-editw="${w.id}">Edit</button><button class="btn sm danger" data-delw="${w.id}">Delete</button>` : ''}</td></tr>`;
      };
      body = `<div class="panel"><div style="display:flex;align-items:center;margin-bottom:12px"><h2 style="margin:0">Scope &amp; added work</h2><div class="spacer" style="flex:1"></div>
          ${isMgr() ? '<button class="btn primary" id="aw2">+ Add new work</button>' : ''}</div>
        <p class="muted small" style="margin-top:0">New work the client sends after the project starts (extra scope, change orders, revisions) is tracked here separately from the original scope.</p>
        <div class="table-wrap"><table><thead><tr><th>Work</th><th>Received</th><th>Deadline</th><th>Tickets</th><th>Progress</th><th class="right">Hours</th><th></th></tr></thead><tbody>
        ${rowHtml('Original scope', '', d.tasks.filter((t) => !t.package_id), null)}
        ${d.packages.map((w) => rowHtml(`+ ${esc(w.name)}`, [w.reference ? `Ref: ${esc(w.reference)}` : '', w.description ? esc(w.description) : ''].filter(Boolean).join(' · '),
          d.tasks.filter((t) => t.package_id === w.id), w)).join('')}
        </tbody></table></div></div>`;
    } else if (tab === 'notes') {
      body = `<div class="panel">${d.notes.length ? d.notes.map((n) => noteHtml(n, { showTask: true })).join('') : '<div class="empty">No day-end notes yet</div>'}</div>`;
    } else if (tab === 'activity') {
      body = `<div class="panel"><ul class="feed">${d.activity.map((a) => `<li><b>${esc(a.user_name || 'System')}</b> ${esc(a.action)} <span class="muted small">· ${esc(fmtDateTime(a.created_at))}</span></li>`).join('') || '<li class="empty">No activity</li>'}</ul></div>`;
    } else {
      body = `<div class="panel"><div class="kv">
        <div>Code</div><div class="mono">${esc(p.code)}</div><div>Client</div><div>${esc(p.client || '—')}</div>
        <div>Location</div><div>${esc(p.location || '—')}</div><div>Software</div><div>${esc(p.software || '—')}</div>
        <div>Lead</div><div>${esc(p.lead_name || '—')}</div><div>Status</div><div>${statusBadge(p.status)}</div>
        <div>Start</div><div>${esc(fmtDate(p.start_date) || '—')}</div><div>Deadline</div><div>${dueHtml(p.due_date, p.status === 'Completed' ? 'Done' : '')}</div>
        <div>NAS folder</div><div>${p.nas_path ? `<span class="mono">${esc(p.nas_path)}</span> <button class="btn sm" data-copy="${esc(p.nas_path)}">Copy</button>` : '—'}</div>
        <div>Scope</div><div class="pre">${esc(p.description || '—')}</div></div></div>`;
    }

    const m = shell('projects', `<div class="crumbs"><a href="#/projects">Projects</a> / ${esc(p.code)}</div>
      <div class="page-head"><div><h1>${esc(p.name)}</h1>
        <div class="muted">${esc(p.code)}${p.client ? ' · ' + esc(p.client) : ''}${p.lead_name ? ' · Lead: ' + esc(p.lead_name) : ''} · Deadline ${dueHtml(p.due_date, p.status === 'Completed' ? 'Done' : '')}</div>
        ${p.nas_path ? `<div class="small" style="margin-top:4px">📁 <span class="mono">${esc(p.nas_path)}</span> <a href="#" data-copy="${esc(p.nas_path)}">copy path</a></div>` : ''}</div>
        ${statusBadge(p.status)}<div class="spacer"></div>
        ${isMgr() ? `<button class="btn" id="ep">Edit</button><button class="btn" id="af">Assign whole project</button><button class="btn" id="aw">+ Add new work</button><button class="btn primary" id="nt">+ Add part ticket</button>` : ''}
        ${isAdmin() ? '<button class="btn danger" id="dp">Delete</button>' : ''}</div>
      <div class="stats">
        <div class="stat"><div class="v">${p.done_count}/${p.task_count}</div><div class="l">Tickets done</div></div>
        <div class="stat"><div class="v">${p.progress || 0}%</div><div class="l">Avg. progress</div></div>
        <div class="stat ${p.overdue_count ? 'bad' : ''}"><div class="v">${p.overdue_count}</div><div class="l">Overdue tickets</div></div>
        <div class="stat"><div class="v">${hrs(p.hours_logged)}</div><div class="l">Hours logged${p.hours_estimated ? ` of ${hrs(p.hours_estimated)} est.` : ''}</div></div></div>
      <div class="tabs">${tabs.map(([k, l]) => `<a href="#/projects/${p.id}/${k}" class="${k === tab ? 'active' : ''}">${l}</a>`).join('')}</div>${body}`);

    $('#ep', m)?.addEventListener('click', () => editProjectModal(p));
    $('#af', m)?.addEventListener('click', () => assignFullModal(p));
    $('#aw', m)?.addEventListener('click', () => packageModal(p));
    $('#aw2', m)?.addEventListener('click', () => packageModal(p));
    $('#pkf', m)?.addEventListener('change', (e) => { sessionStorage[fkey] = e.target.value; route(); });
    $$('[data-copy]', m).forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); copyText(b.dataset.copy); }));
    $$('[data-addt]', m).forEach((b) => b.addEventListener('click', () => newTaskModal({ projectId: p.id, packageId: b.dataset.addt })));
    $$('[data-editw]', m).forEach((b) => b.addEventListener('click', () => packageModal(p, d.packages.find((w) => String(w.id) === b.dataset.editw))));
    $$('[data-delw]', m).forEach((b) => b.addEventListener('click', async () => {
      const w = d.packages.find((x) => String(x.id) === b.dataset.delw);
      if (!(await confirmBox(`Remove added work "${w.name}"?`, 'Remove'))) return;
      try { await api(`/packages/${w.id}`, { method: 'DELETE' }); toast('Removed'); route(); } catch (err) { toast(err.message, true); }
    }));
    $('#nt', m)?.addEventListener('click', () => newTaskModal({ projectId: p.id }));
    $('#dp', m)?.addEventListener('click', async () => {
      if (!(await confirmBox(`Delete project ${p.code} and ALL its tickets and notes? This cannot be undone.`, 'Delete project'))) return;
      try { await api(`/projects/${p.id}`, { method: 'DELETE' }); toast('Project deleted'); location.hash = '#/projects'; } catch (e) { toast(e.message, true); }
    });

    // board interactions
    $$('.card', m).forEach((c) => {
      c.addEventListener('click', () => { location.hash = `#/tasks/${c.dataset.id}`; });
      c.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', c.dataset.id));
    });
    $$('.col', m).forEach((col) => {
      col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('drop'); });
      col.addEventListener('dragleave', () => col.classList.remove('drop'));
      col.addEventListener('drop', async (e) => {
        e.preventDefault(); col.classList.remove('drop');
        const tid = e.dataTransfer.getData('text/plain');
        const t = d.tasks.find((x) => String(x.id) === tid);
        if (!t || t.status === col.dataset.status) return;
        try { await api(`/tasks/${tid}`, { method: 'PUT', body: { status: col.dataset.status } }); toast(`${t.key} → ${col.dataset.status}`); route(); } catch (err) { toast(err.message, true); }
      });
    });
  }

  async function tasksPage() {
    const f = JSON.parse(sessionStorage.taskFilters || '{"status":"open"}');
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    const [{ tasks }, { projects }] = await Promise.all([api('/tasks?' + qs), api('/projects')]);
    const m = shell('tasks', `<div class="page-head"><h1>All tickets</h1><div class="spacer"></div>${isMgr() ? '<button class="btn primary" id="nt">+ New ticket</button>' : ''}</div>
      <form class="filters" id="tf">
        <input name="q" placeholder="Search key, title, area…" value="${esc(f.q)}">
        <select name="project"><option value="">All projects</option>${projects.map((p) => `<option value="${p.id}" ${String(p.id) === String(f.project) ? 'selected' : ''}>${esc(p.code)}</option>`).join('')}</select>
        <select name="assignee"><option value="">Anyone</option><option value="me" ${f.assignee === 'me' ? 'selected' : ''}>Me</option><option value="none" ${f.assignee === 'none' ? 'selected' : ''}>Unassigned</option>
          ${S.users.map((u) => `<option value="${u.id}" ${String(u.id) === String(f.assignee) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
        <select name="status"><option value="">Any status</option><option value="open" ${f.status === 'open' ? 'selected' : ''}>Open (not done)</option>${S.meta.taskStatuses.map((s) => `<option ${s === f.status ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <select name="type"><option value="">Any type</option>${opts(S.meta.taskTypes, f.type)}</select>
      </form>
      <div class="panel">${taskTable(tasks)}</div>`);
    const form = $('#tf', m);
    const apply = () => { sessionStorage.taskFilters = JSON.stringify(formData(form)); route(); };
    $$('select', form).forEach((s) => s.addEventListener('change', apply));
    let timer;
    $('input', form).addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(apply, 400); });
    form.addEventListener('submit', (e) => { e.preventDefault(); apply(); });
    if (f.q) { const i = $('input', form); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
    $('#nt', m)?.addEventListener('click', () => newTaskModal());
  }

  async function taskPage(id) {
    const d = await api(`/tasks/${id}`);
    const t = d.task;
    const mine = t.assignee_id === S.user.id;
    const canEditStatus = isMgr() || mine;
    const canNote = isMgr() || mine;
    const myToday = d.notes.find((n) => n.user_id === S.user.id && n.note_date === today());
    const m = shell('tasks', `<div class="crumbs"><a href="#/projects/${t.project_id}">${esc(t.project_code)} — ${esc(t.project_name)}</a> / ${esc(t.key)}</div>
      <div class="page-head"><div><h1>${esc(t.title)}</h1><div class="muted mono">${esc(t.key)}</div></div>${scopeBadge(t.scope)}${pkgBadge(t)}<div class="spacer"></div>
        ${canNote ? `<button class="btn primary" id="dn">${myToday ? 'Edit today\'s note' : '+ Day-end note'}</button>` : ''}
        ${isMgr() ? '<button class="btn" id="et">Edit</button><button class="btn danger" id="dt">Delete</button>' : ''}</div>
      <div class="grid side-col"><div>
        <div class="panel"><h2>Instructions</h2><div class="pre">${t.description ? esc(t.description) : '<span class="muted">No description</span>'}</div></div>
        <div class="panel"><h2>Day-end notes <span class="muted small">(${d.notes.length} · ${hrs(t.hours_logged)} total)</span></h2>
          ${d.notes.length ? d.notes.map((n) => noteHtml(n, { canDelete: n.user_id === S.user.id || isMgr() })).join('') : '<div class="empty">No day-end notes yet</div>'}</div>
        <div class="panel"><h2>Comments</h2>
          ${d.comments.map((c) => `<div class="note" style="border-left-color:#94a3b8"><div class="h"><b>${esc(c.user_name)}</b><span>${esc(fmtDateTime(c.created_at))}</span></div><div class="pre">${esc(c.body)}</div></div>`).join('') || '<div class="muted" style="margin-bottom:10px">No comments yet</div>'}
          <form id="cf"><textarea name="body" placeholder="Ask a question, give checking feedback, mention a revision…" required></textarea>
          <div style="margin-top:8px"><button class="btn primary sm">Comment</button></div></form></div>
      </div><div>
        <div class="panel"><h2>Details</h2><div class="kv">
          <div>Status</div><div>${canEditStatus ? `<select id="st">${opts(S.meta.taskStatuses, t.status)}</select>` : statusBadge(t.status)}</div>
          <div>Progress</div><div>${bar(t.progress)}<span class="small muted">${t.progress || 0}%</span></div>
          <div>Assignee</div><div>${isMgr() ? `<select id="as">${userOptions(t.assignee_id)}</select>` : esc(t.assignee_name || 'Unassigned')}</div>
          <div>Priority</div><div>${prioBadge(t.priority)}</div>
          <div>Type</div><div>${esc(t.type)}</div>
          <div>Scope</div><div>${t.scope === 'Full' ? 'Full project' : 'Part of project'}</div>
          <div>Belongs to</div><div>${t.package_name ? `<a href="#/projects/${t.project_id}/scope">+ ${esc(t.package_name)}</a> <span class="small muted">(added work)</span>` : 'Original scope'}</div>
          <div>Area / seq.</div><div>${esc(t.area || '—')}</div>
          <div>Start</div><div>${esc(fmtDate(t.start_date) || '—')}</div>
          <div>Deadline</div><div>${dueHtml(t.due_date, t.status)}</div>
          <div>Hours</div><div>${hrs(t.hours_logged)}${t.estimated_hours ? ` of ${hrs(t.estimated_hours)} est.` : ''}</div>
          <div>Reporter</div><div>${esc(t.reporter_name || '—')}</div>
          <div>Created</div><div>${esc(fmtDate(t.created_at))}</div>
          ${t.completed_at ? `<div>Completed</div><div>${esc(fmtDate(t.completed_at))}</div>` : ''}
        </div></div>
        <div class="panel"><h2>History</h2><ul class="feed">${d.activity.map((a) => `<li><b>${esc(a.user_name || 'System')}</b> ${esc(a.action)}<div class="muted small">${esc(fmtDateTime(a.created_at))}</div></li>`).join('')}</ul></div>
      </div></div>`);

    $('#dn', m)?.addEventListener('click', () => dayEndModal(t, myToday));
    $('#et', m)?.addEventListener('click', () => editTaskModal(t));
    $('#dt', m)?.addEventListener('click', async () => {
      if (!(await confirmBox(`Delete ${t.key}? Its notes and comments will be deleted too.`, 'Delete ticket'))) return;
      try { await api(`/tasks/${t.id}`, { method: 'DELETE' }); toast('Ticket deleted'); location.hash = `#/projects/${t.project_id}`; } catch (e) { toast(e.message, true); }
    });
    $('#st', m)?.addEventListener('change', async (e) => {
      try { await api(`/tasks/${t.id}`, { method: 'PUT', body: { status: e.target.value } }); toast('Status updated'); route(); } catch (err) { toast(err.message, true); route(); }
    });
    $('#as', m)?.addEventListener('change', async (e) => {
      try { await api(`/tasks/${t.id}`, { method: 'PUT', body: { assignee_id: e.target.value || null } }); toast('Reassigned'); route(); } catch (err) { toast(err.message, true); route(); }
    });
    $('#cf', m).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api(`/tasks/${t.id}/comments`, { method: 'POST', body: formData(e.target) }); route(); } catch (err) { toast(err.message, true); }
    });
    bindDeleteNotes(m);
  }

  async function reportsPage(tab = 'daily') {
    if (!isMgr()) { location.hash = '#/'; return; }
    let body = '';
    if (tab === 'daily') {
      const date = sessionStorage.reportDate || today();
      const d = await api(`/reports/daily?date=${date}`);
      const byUser = {};
      d.notes.forEach((n) => (byUser[n.user_name] ||= []).push(n));
      const pending = d.team.filter((u) => !u.notes && u.active_tasks);
      body = `<div class="filters"><input type="date" id="rd" value="${esc(date)}" style="width:auto"></div>
        <div class="stats"><div class="stat"><div class="v">${d.team.filter((u) => u.notes).length}/${d.team.length}</div><div class="l">Engineers reported</div></div>
          <div class="stat"><div class="v">${hrs(d.notes.reduce((s, n) => s + Number(n.hours), 0))}</div><div class="l">Total hours</div></div>
          <div class="stat ${d.notes.filter((n) => n.blockers).length ? 'bad' : ''}"><div class="v">${d.notes.filter((n) => n.blockers).length}</div><div class="l">Blockers raised</div></div></div>
        ${pending.length ? `<div class="alert"><b>No day-end note yet:</b> ${pending.map((u) => esc(u.name)).join(', ')}</div>` : ''}
        ${Object.keys(byUser).length ? Object.entries(byUser).map(([name, ns]) => `<div class="panel"><h2>${esc(name)} <span class="muted small">· ${hrs(ns.reduce((s, n) => s + Number(n.hours), 0))}</span></h2>
          ${ns.map((n) => `<div class="small muted" style="margin-bottom:2px">${esc(n.project_code)} — ${esc(n.project_name)} · ${statusBadge(n.task_status)}</div>${noteHtml(n, { showTask: true })}`).join('')}</div>`).join('')
          : '<div class="panel empty">No day-end notes for this date</div>'}`;
    } else {
      const from = sessionStorage.tsFrom || localDate(new Date(Date.now() - 6 * 86400000));
      const to = sessionStorage.tsTo || today();
      const group = sessionStorage.tsGroup || 'engineer';
      const d = await api(`/reports/timesheet?from=${from}&to=${to}&group=${group}`);
      const total = d.rows.reduce((s, r) => s + r.hours, 0);
      const byPkg = group === 'package';
      body = `<div class="filters"><label style="margin:auto 0">From</label><input type="date" id="tf1" value="${esc(from)}" style="width:auto">
        <label style="margin:auto 0">To</label><input type="date" id="tf2" value="${esc(to)}" style="width:auto">
        <select id="tfg" style="width:auto"><option value="engineer">By engineer &amp; project</option><option value="package" ${byPkg ? 'selected' : ''}>By project &amp; added work (for billing)</option></select>
        <a class="btn" href="/api/reports/timesheet?from=${from}&to=${to}&group=${group}&format=csv">Download CSV</a></div>
        <div class="panel">${d.rows.length ? `<table><thead><tr>${byPkg ? '<th>Project</th><th>Work</th><th>Reference</th>' : '<th>Engineer</th><th>Project</th><th></th>'}<th class="right">Entries</th><th class="right">Hours</th></tr></thead><tbody>
          ${d.rows.map((r) => byPkg
            ? `<tr><td>${esc(r.project_code)} — ${esc(r.project_name)}</td><td>${r.package_name === 'Original scope' ? 'Original scope' : `<span class="badge addwork">+ ${esc(r.package_name)}</span>`}</td><td>${esc(r.package_ref || '')}</td><td class="right">${r.entries}</td><td class="right">${hrs(r.hours)}</td></tr>`
            : `<tr><td>${esc(r.user_name)}</td><td>${esc(r.project_code)} — ${esc(r.project_name)}</td><td></td><td class="right">${r.entries}</td><td class="right">${hrs(r.hours)}</td></tr>`).join('')}
          <tr><td colspan="4"><b>Total</b></td><td class="right"><b>${hrs(total)}</b></td></tr></tbody></table>` : '<div class="empty">No hours logged in this period</div>'}</div>`;
    }
    const m = shell('reports', `<div class="page-head"><h1>Reports</h1></div>
      <div class="tabs"><a href="#/reports/daily" class="${tab === 'daily' ? 'active' : ''}">Daily report</a><a href="#/reports/timesheet" class="${tab === 'timesheet' ? 'active' : ''}">Timesheet</a></div>${body}`);
    $('#rd', m)?.addEventListener('change', (e) => { sessionStorage.reportDate = e.target.value; route(); });
    $('#tf1', m)?.addEventListener('change', (e) => { sessionStorage.tsFrom = e.target.value; route(); });
    $('#tf2', m)?.addEventListener('change', (e) => { sessionStorage.tsTo = e.target.value; route(); });
    $('#tfg', m)?.addEventListener('change', (e) => { sessionStorage.tsGroup = e.target.value; route(); });
  }

  async function teamPage() {
    await loadUsers();
    const bk = isAdmin() ? await api('/admin/backups').catch(() => null) : null;
    const m = shell('team', `<div class="page-head"><h1>Team</h1><div class="spacer"></div>${isAdmin() ? '<button class="btn primary" id="nu">+ Add member</button>' : ''}</div>
      <div class="panel"><table><thead><tr><th>Name</th><th>Designation</th><th>Email</th><th>Role</th><th class="right">Open tickets</th><th></th></tr></thead><tbody>
      ${S.users.map((u) => `<tr style="${u.active ? '' : 'opacity:.5'}"><td><a href="#/tasks" data-user="${u.id}">${esc(u.name)}</a>${u.active ? '' : ' <span class="badge">inactive</span>'}</td>
        <td>${esc(u.designation || '')}</td><td>${esc(u.email)}</td><td>${esc(u.role)}</td><td class="right">${u.open_tasks}</td>
        <td class="right">${isAdmin() ? `<button class="btn sm" data-edit="${u.id}">Edit</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      ${bk ? `<div class="panel"><div style="display:flex;align-items:center;gap:8px"><h2 style="margin:0">Database backups</h2><span style="flex:1"></span><button class="btn sm" id="bkn">Back up now</button></div>
        <p class="small muted">A copy is saved automatically once a day to <span class="mono">${esc(bk.dir)}</span>. Make sure your NAS also backs up this folder (Hyper Backup, snapshots, USB/cloud).</p>
        ${bk.backups.length ? `<table><thead><tr><th>File</th><th>Saved</th><th class="right">Size</th></tr></thead><tbody>${bk.backups.slice(0, 10).map((b) => `<tr><td class="mono">${esc(b.name)}</td><td>${esc(fmtDateTime(b.created))}</td><td class="right">${Math.ceil(b.size / 1024)} KB</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No backups yet</div>'}</div>` : ''}`);
    $('#bkn', m)?.addEventListener('click', async () => { try { await api('/admin/backups', { method: 'POST' }); toast('Backup saved'); route(); } catch (e) { toast(e.message, true); } });
    $$('[data-user]', m).forEach((a) => a.addEventListener('click', () => { sessionStorage.taskFilters = JSON.stringify({ assignee: a.dataset.user, status: 'open' }); }));
    const userForm = (u = {}) => `<div class="row"><div class="field"><label>Full name *</label><input name="name" value="${esc(u.name)}" required></div>
        <div class="field"><label>Designation</label><input name="designation" value="${esc(u.designation)}" placeholder="Detailer, Modeler, Checker…"></div></div>
      <div class="row"><div class="field"><label>Email (login) *</label><input type="email" name="email" value="${esc(u.email)}" required></div>
        <div class="field"><label>Role</label><select name="role">${['engineer', 'manager', 'admin'].map((r) => `<option ${r === (u.role || 'engineer') ? 'selected' : ''}>${r}</option>`).join('')}</select></div></div>
      <div class="row"><div class="field"><label>${u.id ? 'Reset password (leave blank to keep)' : 'Password *'}</label><input type="text" name="password" ${u.id ? '' : 'required minlength="6"'} autocomplete="new-password"></div>
        ${u.id ? `<div class="field"><label>&nbsp;</label><label style="font-weight:400"><input type="checkbox" name="active" ${u.active ? 'checked' : ''} style="width:auto"> Active (can log in)</label></div>` : ''}</div>
      <p class="small muted">Engineers see all projects, update their own tickets and write day-end notes. Managers also create projects, assign tickets and view reports. Admins also manage the team.</p>`;
    $('#nu', m)?.addEventListener('click', () => formModal({
      title: 'Add team member', submit: 'Add', body: userForm(),
      onSubmit: async (d) => { await api('/users', { method: 'POST', body: d }); toast('Member added'); route(); },
    }));
    $$('[data-edit]', m).forEach((b) => b.addEventListener('click', () => {
      const u = S.users.find((x) => String(x.id) === b.dataset.edit);
      formModal({
        title: `Edit ${u.name}`, body: userForm(u),
        onSubmit: async (d) => { if (!d.password) delete d.password; await api(`/users/${u.id}`, { method: 'PUT', body: d }); toast('Saved'); route(); },
      });
    }));
  }

  function accountPage() {
    const m = shell('', `<div class="page-head"><h1>My account</h1></div>
      <div class="panel" style="max-width:420px"><h2>${esc(S.user.name)}</h2><p class="muted">${esc(S.user.email)} · ${esc(S.user.role)}</p>
      <form id="pw"><div class="field"><label>Current password</label><input type="password" name="current" required></div>
      <div class="field"><label>New password</label><input type="password" name="password" minlength="6" required></div>
      <div class="err"></div><button class="btn primary">Change password</button></form></div>`);
    $('#pw', m).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('/me/password', { method: 'POST', body: formData(e.target) }); e.target.reset(); toast('Password changed'); } catch (err) { $('.err', e.target).textContent = err.message; }
    });
  }

  // ---------- router ----------
  async function loadUsers() { S.users = (await api('/users')).users; }
  async function loadBase() { [S.meta] = await Promise.all([api('/meta'), loadUsers()]); }

  async function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    if (!S.user) {
      try { S.user = (await api('/me')).user; await loadBase(); } catch { return loginPage(); }
    }
    if (parts[0] === 'login') { location.hash = '#/'; return; }
    try {
      switch (parts[0]) {
        case undefined: return await dashboardPage();
        case 'day-end': return await dayEndPage();
        case 'my-work': return await myWorkPage();
        case 'projects': return parts[1] ? await projectPage(parts[1], parts[2]) : await projectsPage();
        case 'tasks': return parts[1] ? await taskPage(parts[1]) : await tasksPage();
        case 'reports': return await reportsPage(parts[1]);
        case 'team': return await teamPage();
        case 'account': return accountPage();
        default: location.hash = '#/';
      }
    } catch (err) {
      if (!S.user) return;
      shell('', `<div class="panel empty">${esc(err.message)}</div>`);
    }
  }

  window.addEventListener('hashchange', () => { $('#modal-root').innerHTML = ''; route(); });
  // Sign-out-and-restart hook, used by the online demo to switch people without reloading.
  window.pmsRestart = () => {
    S.user = null;
    $('#modal-root').innerHTML = '';
    if (location.hash === '#/') route(); else location.hash = '#/';
  };
  route();
})();
