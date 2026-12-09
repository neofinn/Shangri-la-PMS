/* Shangri-la PMS - browser-only demo backend.
 *
 * Replaces the Node server for the online demo: it intercepts fetch('/api/...')
 * and answers from data kept in this browser (localStorage), with the same rules
 * and permissions as server.js. The real app (public/app.js) runs unchanged on top.
 * Built into one page by demo/build.js.
 */
(() => {
  'use strict';

  // ---------- storage that never throws (sandboxed frames may block it) ----------
  function memoryStorage() {
    const m = {};
    Object.defineProperties(m, {
      getItem: { value: (k) => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null) },
      setItem: { value: (k, v) => { m[k] = String(v); } },
      removeItem: { value: (k) => { delete m[k]; } },
      clear: { value: () => { for (const k of Object.keys(m)) delete m[k]; } },
    });
    return m;
  }
  for (const name of ['localStorage', 'sessionStorage']) {
    try { window[name].setItem('__t', '1'); window[name].removeItem('__t'); } catch {
      Object.defineProperty(window, name, { value: memoryStorage(), configurable: true });
    }
  }
  const store = window.localStorage;
  const KEY = 'shangrila-pms-demo-v1';

  // ---------- helpers ----------
  const p2 = (n) => String(n).padStart(2, '0');
  const localDate = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const dayOffset = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDate(d); };
  const nowSql = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
  const addDays = (date, n) => { const [y, m, d] = date.split('-').map(Number); return localDate(new Date(y, m - 1, d + n)); };
  const str = (v) => (v === undefined || v === null ? null : String(v).trim() || null);
  const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
  const isDate = (v) => v == null || /^\d{4}-\d{2}-\d{2}$/.test(v);
  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const fail = (s, m) => { throw new HttpError(s, m); };

  const TASK_STATUSES = ['To Do', 'In Progress', 'In Review', 'On Hold', 'Done'];
  const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
  const PROJECT_STATUSES = ['Planning', 'Active', 'On Hold', 'Completed', 'Cancelled'];
  const ROLES = ['admin', 'manager', 'engineer'];
  const TASK_TYPES = ['Full Project', '3D Modeling', 'GA Drawings', 'Shop Drawings', 'Erection Drawings', 'Anchor Bolt Plans',
    'Connection Design', 'Checking / QA', 'Revision', 'RFI', 'BOM / Reports', 'CNC / NC Files', 'Other'];

  // ---------- demo data ----------
  function seed() {
    const db = { users: [], projects: [], tasks: [], notes: [], comments: [], activity: [], packages: [], ids: {}, session: null };
    const id = (t) => (db.ids[t] = (db.ids[t] || 0) + 1);
    const created = nowSql();
    const user = (name, email, role, designation) => { const u = { id: id('users'), name, email, password: 'demo', role, designation, active: 1, created_at: created }; db.users.push(u); return u.id; };
    user('Administrator', 'admin@shangrila.demo', 'admin', 'Administrator');
    const mgr = user('Ravi Kumar', 'ravi@shangrila.demo', 'manager', 'Project Manager');
    const e1 = user('Anita Sharma', 'anita@shangrila.demo', 'engineer', 'Senior Modeler (Tekla)');
    const e2 = user('Mohammed Irfan', 'irfan@shangrila.demo', 'engineer', 'Detailer');
    const e3 = user('Priya Nair', 'priya@shangrila.demo', 'engineer', 'Checker');
    const e4 = user('Suresh Babu', 'suresh@shangrila.demo', 'engineer', 'Drafter (AutoCAD)');
    const project = (code, name, client, location, software, lead, start, due, description) => {
      const p = { id: id('projects'), code, name, client, location, software, lead_id: lead, start_date: start, due_date: due, description,
        nas_path: `\\\\NAS\\Projects\\${code}`, status: 'Active', task_seq: 0, created_by: mgr, created_at: created };
      db.projects.push(p); return p;
    };
    const task = (p, t) => {
      p.task_seq += 1;
      const row = { id: id('tasks'), project_id: p.id, package_id: t.pkg || null, key: `${p.code}-${p.task_seq}`, title: t.title, description: t.description || null,
        type: t.type, scope: t.scope || 'Part', area: t.area || null, status: t.status, priority: t.priority || 'Medium', assignee_id: t.assignee,
        reporter_id: mgr, start_date: dayOffset(-10), due_date: t.due, estimated_hours: t.est || null, progress: t.progress || 0,
        created_at: created, updated_at: created, completed_at: t.status === 'Done' ? new Date().toISOString() : null };
      db.tasks.push(row);
      db.activity.push({ id: id('activity'), project_id: p.id, task_id: row.id, user_id: mgr, action: `created ${row.key}`, created_at: created });
      return row.id;
    };
    const note = (task_id, user_id, off, hours, progress, work_done, next_steps, blockers) => db.notes.push({ id: id('notes'), task_id, user_id,
      note_date: dayOffset(off), hours, progress, work_done, next_steps: next_steps || null, blockers: blockers || null, created_at: created, updated_at: created });

    const p1 = project('SE-2401', 'Riverside Warehouse - Steel Detailing', 'Apex Fabricators', 'Houston, TX', 'Tekla Structures', e1, dayOffset(-14), dayOffset(18),
      'Pre-engineered warehouse, 120m x 60m. Main frames, purlins, girts, bracing and mezzanine. AISC 360-16. Submit for approval in 2 sequences.');
    const t1 = task(p1, { title: 'Model main frames & bracing', type: '3D Modeling', area: 'Seq 1, Grid 1-8', status: 'In Progress', priority: 'High', assignee: e1, due: dayOffset(3), est: 60, progress: 65 });
    const t2 = task(p1, { title: 'Model mezzanine framing', type: '3D Modeling', area: 'Seq 2, Grid A-C / 9-14', status: 'In Progress', assignee: e2, due: dayOffset(6), est: 40, progress: 30 });
    const t3 = task(p1, { title: 'Anchor bolt plan & setting details', type: 'Anchor Bolt Plans', status: 'In Review', priority: 'Urgent', assignee: e4, due: dayOffset(-1), est: 16, progress: 100 });
    task(p1, { title: 'Check anchor bolt plan', type: 'Checking / QA', status: 'To Do', priority: 'Urgent', assignee: e3, due: dayOffset(1), est: 6 });
    task(p1, { title: 'Shop drawings - Seq 1 beams & columns', type: 'Shop Drawings', area: 'Seq 1', status: 'To Do', assignee: null, due: dayOffset(12), est: 80 });
    task(p1, { title: 'Erection drawings - Seq 1', type: 'Erection Drawings', area: 'Seq 1', status: 'To Do', assignee: e4, due: dayOffset(14), est: 24 });
    const p2 = project('SE-2402', 'Greenfield School Canopy', 'BuildRight Contractors', 'Dallas, TX', 'AutoCAD', e2, dayOffset(-5), dayOffset(9),
      'Small canopy structure - 14 columns, HSS framing. Full package: GA, shop and erection drawings.');
    const t5 = task(p2, { title: 'Complete project scope - Greenfield School Canopy', type: 'Full Project', scope: 'Full', status: 'In Progress', priority: 'High', assignee: e2, due: dayOffset(9), est: 70, progress: 40 });
    const p3 = project('SE-2398', 'Metro Retail Mall - Phase 2', 'Steelworks Inc.', 'Austin, TX', 'Tekla Structures', e3, dayOffset(-40), dayOffset(25),
      'Phase 2 detailing. Revision B received per architect changes on Level 3.');
    const t6 = task(p3, { title: 'Incorporate Rev B changes - Level 3', type: 'Revision', area: 'Level 3, Grid D-H', status: 'In Progress', priority: 'High', assignee: e1, due: dayOffset(4), est: 20, progress: 50 });
    task(p3, { title: 'RFI: beam elevation conflict at grid F/7', type: 'RFI', status: 'On Hold', assignee: e3, due: dayOffset(2) });
    task(p3, { title: 'Phase 2 GA drawings', type: 'GA Drawings', status: 'Done', assignee: e4, due: dayOffset(-6), est: 30, progress: 100 });
    const w1 = id('packages');
    db.packages.push({ id: w1, project_id: p1.id, name: 'Mezzanine stair & handrails', reference: 'CO-02',
      description: 'Client added a steel stair with handrails from mezzanine to ground floor (email 05-Dec).', received_date: dayOffset(-3), due_date: dayOffset(10), created_by: mgr, created_at: created });
    const t7 = task(p1, { pkg: w1, title: 'Model stair stringers, treads & handrails', type: '3D Modeling', area: 'Grid C/12-13', status: 'In Progress', priority: 'High', assignee: e2, due: dayOffset(7), est: 14, progress: 20 });
    task(p1, { pkg: w1, title: 'Stair shop drawings', type: 'Shop Drawings', status: 'To Do', assignee: e4, due: dayOffset(10), est: 10 });
    db.activity.push({ id: id('activity'), project_id: p1.id, task_id: null, user_id: mgr, action: 'added new work "Mezzanine stair & handrails" (ref CO-02)', created_at: created });

    note(t1, e1, -2, 8, 50, 'Modeled frames on grid 1-5 including haunch connections.', 'Continue grid 6-8, add X-bracing.');
    note(t1, e1, -1, 8.5, 65, 'Completed frames on grid 6-8. Started rod bracing at roof level.', 'Finish wall bracing, clash check.', 'Base plate size at grid 8 not clear on contract drawing S-201 - need confirmation.');
    note(t2, e2, -1, 4, 30, 'Mezzanine beams modeled on grid A-B.', 'Grid B-C beams and stair openings.');
    note(t3, e4, -1, 7, 100, 'Finished anchor bolt plan and 6 setting details. Sent for checking.');
    note(t5, e2, -1, 4, 40, 'Canopy GA plan and elevations drafted.', 'Start HSS connection details.');
    note(t6, e1, -2, 3, 50, 'Reviewed Rev B clouds, updated 12 beams on Level 3.', 'Update connections and re-issue drawings.', 'Waiting on RFI response for F/7 conflict.');
    note(t7, e2, -1, 3, 20, 'Stair stringers modeled, treads in progress.', 'Handrails and landing connection.');
    note(t2, e2, 0, 5, 35, 'Grid B-C beams modeled; stair openings framed.', 'Connections at grid C.');
    db.comments.push({ id: id('comments'), task_id: t3, user_id: e3, body: 'Picked this up for checking - will mark up by tomorrow noon.', created_at: created });
    return db;
  }

  let db;
  try { db = JSON.parse(store.getItem(KEY) || 'null'); } catch { db = null; }
  if (!db || !db.users) db = seed();
  const save = () => { try { store.setItem(KEY, JSON.stringify(db)); } catch { /* memory only */ } };
  save();

  const nextId = (t) => (db.ids[t] = (db.ids[t] || 0) + 1);
  const byId = (list, idv) => list.find((r) => r.id === Number(idv));
  const userName = (idv) => byId(db.users, idv)?.name || null;
  const isManager = (u) => u.role === 'admin' || u.role === 'manager';
  const log = (o) => db.activity.push({ id: nextId('activity'), project_id: o.project_id ?? null, task_id: o.task_id ?? null, user_id: o.user_id, action: o.action, created_at: nowSql() });
  const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, designation: u.designation, active: u.active });
  const todayOf = (q) => (q.today && isDate(q.today) ? q.today : localDate());

  // ---------- computed rows (same shape as the server's SELECTs) ----------
  const hoursFor = (taskIds) => db.notes.filter((n) => taskIds.has(n.task_id)).reduce((s, n) => s + Number(n.hours || 0), 0);
  function taskRow(t) {
    const p = byId(db.projects, t.project_id);
    const notes = db.notes.filter((n) => n.task_id === t.id);
    return { ...t, assignee_name: userName(t.assignee_id), project_code: p?.code, project_name: p?.name,
      package_name: t.package_id ? byId(db.packages, t.package_id)?.name || null : null,
      hours_logged: notes.reduce((s, n) => s + Number(n.hours || 0), 0),
      last_note_date: notes.map((n) => n.note_date).sort().pop() || null };
  }
  function projectRow(p, today) {
    const ts = db.tasks.filter((t) => t.project_id === p.id);
    return { ...p, lead_name: userName(p.lead_id), task_count: ts.length, done_count: ts.filter((t) => t.status === 'Done').length,
      overdue_count: ts.filter((t) => t.status !== 'Done' && t.due_date && t.due_date < today).length,
      hours_logged: hoursFor(new Set(ts.map((t) => t.id))), hours_estimated: ts.reduce((s, t) => s + Number(t.estimated_hours || 0), 0),
      progress: ts.length ? Math.round(ts.reduce((s, t) => s + Number(t.progress || 0), 0) / ts.length) : null,
      package_count: db.packages.filter((w) => w.project_id === p.id).length };
  }
  const prioRank = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
  const taskSort = (a, b) => (a.status === 'Done') - (b.status === 'Done') || (!a.due_date) - (!b.due_date)
    || String(a.due_date || '').localeCompare(String(b.due_date || '')) || prioRank[a.priority] - prioRank[b.priority];
  const byDue = (a, b) => (!a.due_date) - (!b.due_date) || String(a.due_date || '').localeCompare(String(b.due_date || ''));
  function teamStatus(date) {
    return db.users.filter((u) => u.active && u.role !== 'admin').sort((a, b) => a.name.localeCompare(b.name)).map((u) => {
      const mine = db.tasks.filter((t) => t.assignee_id === u.id);
      const notes = db.notes.filter((n) => n.user_id === u.id && n.note_date === date);
      return { id: u.id, name: u.name, designation: u.designation, active_tasks: mine.filter((t) => !['Done', 'On Hold'].includes(t.status)).length,
        overdue: mine.filter((t) => t.status !== 'Done' && t.due_date && t.due_date < date).length,
        hours: notes.reduce((s, n) => s + Number(n.hours || 0), 0), notes: notes.length };
    });
  }

  // ---------- validation ----------
  function validateTask(b) {
    if (b.status && !TASK_STATUSES.includes(b.status)) fail(400, 'Invalid status');
    if (b.priority && !PRIORITIES.includes(b.priority)) fail(400, 'Invalid priority');
    if (b.scope && !['Full', 'Part'].includes(b.scope)) fail(400, 'Invalid scope');
    if (!isDate(str(b.due_date)) || !isDate(str(b.start_date))) fail(400, 'Dates must be YYYY-MM-DD');
    if (b.assignee_id && !db.users.some((u) => u.id === Number(b.assignee_id) && u.active)) fail(400, 'Assignee not found');
    if (b.progress != null && (isNaN(b.progress) || b.progress < 0 || b.progress > 100)) fail(400, 'Progress must be 0-100');
    if (num(b.package_id) && !db.packages.some((w) => w.id === num(b.package_id) && w.project_id === Number(b.project_id))) fail(400, 'That work package belongs to a different project');
  }
  function validateProject(b) {
    if (b.status && !PROJECT_STATUSES.includes(b.status)) fail(400, 'Invalid project status');
    if (!isDate(str(b.start_date)) || !isDate(str(b.due_date))) fail(400, 'Dates must be YYYY-MM-DD');
    if (b.lead_id && !byId(db.users, b.lead_id)) fail(400, 'Lead not found');
  }
  function createTask(b, user, project) {
    const title = str(b.title);
    if (!title) fail(400, 'Title is required');
    b = { ...b, project_id: project.id };
    validateTask(b);
    project.task_seq += 1;
    const key = `${project.code}-${project.task_seq}`;
    const now = nowSql();
    const t = { id: nextId('tasks'), project_id: project.id, package_id: num(b.package_id), key, title, description: str(b.description), type: str(b.type) || 'Other',
      scope: b.scope || 'Part', area: str(b.area), status: b.status || 'To Do', priority: b.priority || 'Medium', assignee_id: num(b.assignee_id), reporter_id: user.id,
      start_date: str(b.start_date), due_date: str(b.due_date), estimated_hours: num(b.estimated_hours), progress: 0, created_at: now, updated_at: now, completed_at: null };
    db.tasks.push(t);
    const a = t.assignee_id ? userName(t.assignee_id) : null;
    log({ project_id: project.id, task_id: t.id, user_id: user.id, action: `created ${key}${a ? ` and assigned to ${a}` : ''}` });
    return { id: t.id, key };
  }

  // ---------- routes ----------
  const routes = [];
  const on = (method, pattern, opts, fn) => {
    if (typeof opts === 'function') { fn = opts; opts = {}; }
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, fn, ...opts });
  };
  const requireManager = (u) => { if (!isManager(u)) fail(403, 'Managers only'); };
  const requireAdmin = (u) => { if (u.role !== 'admin') fail(403, 'Admins only'); };

  on('POST', '/login', { open: true }, ({ body }) => {
    const u = db.users.find((x) => x.email.toLowerCase() === String(body.email || '').trim().toLowerCase() && x.active);
    if (!u || u.password !== String(body.password || '')) fail(401, 'Invalid email or password');
    db.session = u.id;
    return { user: publicUser(u) };
  });
  on('POST', '/logout', { open: true }, () => { db.session = null; return { ok: true }; });
  on('GET', '/me', ({ user }) => ({ user: publicUser(user) }));
  on('POST', '/me/password', ({ user, body }) => {
    if (String(body.current || '') !== user.password) fail(400, 'Current password is wrong');
    if (!body.password || String(body.password).length < 6) fail(400, 'New password must be at least 6 characters');
    user.password = String(body.password);
    return { ok: true };
  });
  on('GET', '/meta', () => ({ taskStatuses: TASK_STATUSES, priorities: PRIORITIES, projectStatuses: PROJECT_STATUSES, roles: ROLES, taskTypes: TASK_TYPES }));

  on('GET', '/users', () => ({ users: [...db.users].sort((a, b) => b.active - a.active || a.name.localeCompare(b.name)).map((u) => ({
    id: u.id, name: u.name, email: u.email, role: u.role, designation: u.designation, active: u.active,
    open_tasks: db.tasks.filter((t) => t.assignee_id === u.id && t.status !== 'Done').length })) }));
  on('POST', '/users', ({ user, body }) => {
    requireAdmin(user);
    const name = str(body.name), email = str(body.email), role = body.role || 'engineer';
    if (!name || !email) fail(400, 'Name and email are required');
    if (!ROLES.includes(role)) fail(400, 'Invalid role');
    if (!body.password || String(body.password).length < 6) fail(400, 'Password must be at least 6 characters');
    if (db.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) fail(400, 'A user with this email already exists');
    const u = { id: nextId('users'), name, email, password: String(body.password), role, designation: str(body.designation), active: 1, created_at: nowSql() };
    db.users.push(u);
    return { id: u.id };
  });
  on('PUT', '/users/:id', ({ user, body, params }) => {
    requireAdmin(user);
    const u = byId(db.users, params.id) || fail(404, 'User not found');
    const role = body.role ?? u.role;
    if (!ROLES.includes(role)) fail(400, 'Invalid role');
    const active = body.active === undefined ? u.active : (body.active ? 1 : 0);
    if (u.id === user.id && (role !== 'admin' || !active)) fail(400, "You can't remove your own admin access");
    const email = str(body.email) ?? u.email;
    if (db.users.some((x) => x.id !== u.id && x.email.toLowerCase() === email.toLowerCase())) fail(400, 'Email already in use');
    if (body.password && String(body.password).length < 6) fail(400, 'Password must be at least 6 characters');
    Object.assign(u, { name: str(body.name) ?? u.name, email, role, designation: body.designation !== undefined ? str(body.designation) : u.designation, active });
    if (body.password) u.password = String(body.password);
    return { ok: true };
  });

  const projectOrder = { Active: 0, Planning: 1, 'On Hold': 2 };
  on('GET', '/projects', ({ query }) => {
    const today = todayOf(query);
    return { projects: db.projects.map((p) => projectRow(p, today)).sort((a, b) => (projectOrder[a.status] ?? 3) - (projectOrder[b.status] ?? 3) || byDue(a, b)) };
  });
  on('POST', '/projects', ({ user, body }) => {
    requireManager(user);
    const code = str(body.code), name = str(body.name);
    if (!code || !name) fail(400, 'Project code and name are required');
    if (!/^[A-Za-z0-9-_.]+$/.test(code)) fail(400, 'Project code may only contain letters, numbers, - _ .');
    validateProject(body);
    if (db.projects.some((p) => p.code.toLowerCase() === code.toLowerCase())) fail(400, 'Project code already exists');
    const p = { id: nextId('projects'), code: code.toUpperCase(), name, client: str(body.client), location: str(body.location), description: str(body.description),
      software: str(body.software), status: body.status || 'Active', lead_id: num(body.lead_id), start_date: str(body.start_date), due_date: str(body.due_date),
      nas_path: str(body.nas_path), task_seq: 0, created_by: user.id, created_at: nowSql() };
    db.projects.push(p);
    log({ project_id: p.id, user_id: user.id, action: `created project ${p.code}` });
    return { id: p.id };
  });
  on('GET', '/projects/:id', ({ query, params }) => {
    const today = todayOf(query);
    const p = byId(db.projects, params.id) || fail(404, 'Project not found');
    const tasks = db.tasks.filter((t) => t.project_id === p.id).sort((a, b) => a.id - b.id).map(taskRow);
    const taskIds = new Set(tasks.map((t) => t.id));
    const activity = db.activity.filter((a) => a.project_id === p.id).sort((a, b) => b.id - a.id).slice(0, 30)
      .map((a) => ({ ...a, user_name: userName(a.user_id), task_key: byId(db.tasks, a.task_id)?.key || null }));
    const notes = db.notes.filter((n) => taskIds.has(n.task_id)).sort((a, b) => b.note_date.localeCompare(a.note_date) || b.id - a.id).slice(0, 50)
      .map((n) => { const t = byId(db.tasks, n.task_id); return { ...n, user_name: userName(n.user_id), task_key: t.key, task_title: t.title }; });
    return { project: projectRow(p, today), tasks, activity, notes, packages: packagesFor(p.id) };
  });
  on('PUT', '/projects/:id', ({ user, body, params }) => {
    requireManager(user);
    const p = byId(db.projects, params.id) || fail(404, 'Project not found');
    const b = { ...p, ...body };
    if (!str(b.name)) fail(400, 'Project name is required');
    validateProject(b);
    const old = p.status;
    Object.assign(p, { name: str(b.name), client: str(b.client), location: str(b.location), description: str(b.description), software: str(b.software),
      status: b.status, lead_id: num(b.lead_id), start_date: str(b.start_date), due_date: str(b.due_date), nas_path: str(b.nas_path) });
    log({ project_id: p.id, user_id: user.id, action: b.status !== old ? `changed project status ${old} → ${b.status}` : 'updated project details' });
    return { ok: true };
  });
  on('DELETE', '/projects/:id', ({ user, params }) => {
    requireAdmin(user);
    const p = byId(db.projects, params.id) || fail(404, 'Project not found');
    const taskIds = new Set(db.tasks.filter((t) => t.project_id === p.id).map((t) => t.id));
    db.projects = db.projects.filter((x) => x.id !== p.id);
    db.tasks = db.tasks.filter((t) => !taskIds.has(t.id));
    db.notes = db.notes.filter((n) => !taskIds.has(n.task_id));
    db.comments = db.comments.filter((c) => !taskIds.has(c.task_id));
    db.activity = db.activity.filter((a) => a.project_id !== p.id);
    db.packages = db.packages.filter((w) => w.project_id !== p.id);
    return { ok: true };
  });
  on('POST', '/projects/:id/assign-full', ({ user, body, params }) => {
    requireManager(user);
    const p = byId(db.projects, params.id) || fail(404, 'Project not found');
    if (!body.assignee_id) fail(400, 'Choose an engineer');
    const r = createTask({ title: str(body.title) || `Complete project scope - ${p.name}`, description: str(body.description) || p.description,
      type: 'Full Project', scope: 'Full', assignee_id: body.assignee_id, due_date: str(body.due_date) || p.due_date, start_date: str(body.start_date) || p.start_date,
      priority: body.priority || 'High', estimated_hours: body.estimated_hours }, user, p);
    if (!p.lead_id) p.lead_id = Number(body.assignee_id);
    return r;
  });

  // work packages (new work added to a running project)
  function packagesFor(pid) {
    return db.packages.filter((w) => w.project_id === Number(pid)).sort((a, b) => a.id - b.id).map((w) => ({ ...w, created_by_name: userName(w.created_by) }));
  }
  const validatePackage = (b) => {
    if (!str(b.name)) fail(400, 'Give the new work a name');
    if (!isDate(str(b.received_date)) || !isDate(str(b.due_date))) fail(400, 'Dates must be YYYY-MM-DD');
  };
  on('GET', '/projects/:id/packages', ({ params }) => ({ packages: packagesFor(params.id) }));
  on('POST', '/projects/:id/packages', ({ user, body, params }) => {
    requireManager(user);
    const p = byId(db.projects, params.id) || fail(404, 'Project not found');
    validatePackage(body);
    if (body.assignee_id && !db.users.some((u) => u.id === Number(body.assignee_id) && u.active)) fail(400, 'Assignee not found');
    const w = { id: nextId('packages'), project_id: p.id, name: str(body.name), reference: str(body.reference), description: str(body.description),
      received_date: str(body.received_date) || localDate(), due_date: str(body.due_date), created_by: user.id, created_at: nowSql() };
    db.packages.push(w);
    log({ project_id: p.id, user_id: user.id, action: `added new work "${w.name}"${w.reference ? ` (ref ${w.reference})` : ''}` });
    if (['Completed', 'Cancelled', 'On Hold'].includes(p.status)) {
      log({ project_id: p.id, user_id: user.id, action: `re-opened project (${p.status} → Active) for new work` });
      p.status = 'Active';
    }
    let task = null;
    if (body.assignee_id) {
      task = createTask({ package_id: w.id, title: w.name, description: w.description, type: str(body.type) || 'Other', assignee_id: body.assignee_id,
        due_date: w.due_date, priority: body.priority || 'Medium', estimated_hours: body.estimated_hours }, user, p);
    }
    return { id: w.id, task };
  });
  on('PUT', '/packages/:id', ({ user, body, params }) => {
    requireManager(user);
    const w = byId(db.packages, params.id) || fail(404, 'Work package not found');
    const b = { ...w, ...body };
    validatePackage(b);
    Object.assign(w, { name: str(b.name), reference: str(b.reference), description: str(b.description), received_date: str(b.received_date), due_date: str(b.due_date) });
    log({ project_id: w.project_id, user_id: user.id, action: `updated new work "${w.name}"` });
    return { ok: true };
  });
  on('DELETE', '/packages/:id', ({ user, params }) => {
    requireManager(user);
    const w = byId(db.packages, params.id) || fail(404, 'Work package not found');
    const n = db.tasks.filter((t) => t.package_id === w.id).length;
    if (n) fail(400, `It still has ${n} ticket(s). Delete them or move them to another scope first.`);
    db.packages = db.packages.filter((x) => x.id !== w.id);
    log({ project_id: w.project_id, user_id: user.id, action: `removed new work "${w.name}"` });
    return { ok: true };
  });

  // tickets
  on('GET', '/tasks', ({ user, query: q }) => {
    let ts = db.tasks;
    if (q.assignee === 'me') ts = ts.filter((t) => t.assignee_id === user.id);
    else if (q.assignee === 'none') ts = ts.filter((t) => !t.assignee_id);
    else if (q.assignee) ts = ts.filter((t) => t.assignee_id === Number(q.assignee));
    if (q.project) ts = ts.filter((t) => t.project_id === Number(q.project));
    if (q.status === 'open') ts = ts.filter((t) => t.status !== 'Done');
    else if (q.status) ts = ts.filter((t) => t.status === q.status);
    if (q.type) ts = ts.filter((t) => t.type === q.type);
    if (q.package === 'original') ts = ts.filter((t) => !t.package_id);
    else if (q.package) ts = ts.filter((t) => t.package_id === Number(q.package));
    if (q.q) { const s = q.q.toLowerCase(); ts = ts.filter((t) => [t.title, t.key, t.description, t.area].some((v) => String(v || '').toLowerCase().includes(s))); }
    return { tasks: [...ts].sort(taskSort).slice(0, 500).map(taskRow) };
  });
  on('POST', '/tasks', ({ user, body }) => {
    requireManager(user);
    const p = byId(db.projects, body.project_id) || fail(400, 'Project not found');
    return createTask(body, user, p);
  });
  on('GET', '/tasks/:id', ({ params }) => {
    const t = db.tasks.find((x) => x.id === Number(params.id) || x.key === params.id) || fail(404, 'Task not found');
    const task = { ...taskRow(t), reporter_name: userName(t.reporter_id) };
    const notes = db.notes.filter((n) => n.task_id === t.id).sort((a, b) => b.note_date.localeCompare(a.note_date) || b.id - a.id).map((n) => ({ ...n, user_name: userName(n.user_id) }));
    const comments = db.comments.filter((c) => c.task_id === t.id).sort((a, b) => a.id - b.id).map((c) => ({ ...c, user_name: userName(c.user_id) }));
    const activity = db.activity.filter((a) => a.task_id === t.id).sort((a, b) => b.id - a.id).slice(0, 50).map((a) => ({ ...a, user_name: userName(a.user_id) }));
    return { task, notes, comments, activity };
  });
  on('PUT', '/tasks/:id', ({ user, body: b, params }) => {
    const t = byId(db.tasks, params.id) || fail(404, 'Task not found');
    const manager = isManager(user);
    if (!manager) {
      if (t.assignee_id !== user.id) fail(403, 'You can only update tickets assigned to you');
      if (Object.keys(b).some((k) => !['status', 'progress'].includes(k))) fail(403, 'Engineers can only change status and progress');
    }
    const next = { ...t, ...b, project_id: t.project_id };
    if (!str(next.title)) fail(400, 'Title is required');
    validateTask(next);
    if (next.status === 'Done' && b.progress === undefined) next.progress = 100;
    const changes = [];
    if (t.status !== next.status) changes.push(`moved status ${t.status} → ${next.status}`);
    if ((t.assignee_id || null) !== (num(next.assignee_id) || null)) { const a = num(next.assignee_id) ? userName(next.assignee_id) : null; changes.push(a ? `assigned to ${a}` : 'unassigned'); }
    if ((t.due_date || null) !== (str(next.due_date) || null)) changes.push(`changed deadline to ${next.due_date || 'none'}`);
    if (t.priority !== next.priority) changes.push(`set priority ${next.priority}`);
    if (Number(t.progress) !== Number(next.progress) && !changes.length) changes.push(`updated progress to ${next.progress}%`);
    if (!changes.length && manager) changes.push('edited ticket details');
    Object.assign(t, { title: str(next.title), description: str(next.description), type: str(next.type) || 'Other', scope: next.scope, area: str(next.area),
      status: next.status, priority: next.priority, assignee_id: num(next.assignee_id), start_date: str(next.start_date), due_date: str(next.due_date),
      estimated_hours: num(next.estimated_hours), progress: Number(next.progress) || 0, package_id: num(next.package_id), updated_at: nowSql(),
      completed_at: next.status === 'Done' ? (t.completed_at || new Date().toISOString()) : null });
    for (const c of changes) log({ project_id: t.project_id, task_id: t.id, user_id: user.id, action: c });
    return { ok: true };
  });
  on('DELETE', '/tasks/:id', ({ user, params }) => {
    requireManager(user);
    const t = byId(db.tasks, params.id) || fail(404, 'Task not found');
    db.tasks = db.tasks.filter((x) => x.id !== t.id);
    db.notes = db.notes.filter((n) => n.task_id !== t.id);
    db.comments = db.comments.filter((c) => c.task_id !== t.id);
    db.activity = db.activity.filter((a) => a.task_id !== t.id);
    log({ project_id: t.project_id, user_id: user.id, action: `deleted ${t.key} (${t.title})` });
    return { ok: true };
  });

  // day-end notes & comments
  on('POST', '/tasks/:id/notes', ({ user, body: b, params }) => {
    const t = byId(db.tasks, params.id) || fail(404, 'Task not found');
    if (t.assignee_id !== user.id && !isManager(user)) fail(403, 'You can only add day-end notes on tickets assigned to you');
    const date = str(b.note_date) || localDate();
    if (!isDate(date)) fail(400, 'Invalid date');
    const work = str(b.work_done);
    if (!work) fail(400, 'Describe the work done today');
    const hours = Number(b.hours) || 0;
    if (hours < 0 || hours > 24) fail(400, 'Hours must be between 0 and 24');
    const progress = b.progress === '' || b.progress == null ? null : Number(b.progress);
    if (progress != null && (isNaN(progress) || progress < 0 || progress > 100)) fail(400, 'Progress must be 0-100');
    const existing = db.notes.find((n) => n.task_id === t.id && n.user_id === user.id && n.note_date === date);
    const fields = { hours, progress, work_done: work, next_steps: str(b.next_steps), blockers: str(b.blockers), updated_at: nowSql() };
    if (existing) Object.assign(existing, fields);
    else db.notes.push({ id: nextId('notes'), task_id: t.id, user_id: user.id, note_date: date, created_at: nowSql(), ...fields });
    if (progress != null) t.progress = progress;
    if (t.status === 'To Do' && t.assignee_id === user.id) {
      t.status = 'In Progress';
      log({ project_id: t.project_id, task_id: t.id, user_id: user.id, action: 'moved status To Do → In Progress' });
    }
    log({ project_id: t.project_id, task_id: t.id, user_id: user.id, action: `${existing ? 'updated' : 'added'} day-end note for ${date} (${hours}h)` });
    return { ok: true };
  });
  on('GET', '/my-notes', ({ user, query }) => {
    const date = query.date && isDate(query.date) ? query.date : localDate();
    return { date, notes: db.notes.filter((n) => n.user_id === user.id && n.note_date === date).map((n) => ({ ...n, task: taskRow(byId(db.tasks, n.task_id)) })) };
  });
  on('DELETE', '/notes/:id', ({ user, params }) => {
    const n = byId(db.notes, params.id) || fail(404, 'Note not found');
    if (n.user_id !== user.id && !isManager(user)) fail(403, 'Not allowed');
    db.notes = db.notes.filter((x) => x.id !== n.id);
    return { ok: true };
  });
  on('POST', '/tasks/:id/comments', ({ user, body, params }) => {
    const t = byId(db.tasks, params.id) || fail(404, 'Task not found');
    const text = str(body.body);
    if (!text) fail(400, 'Comment is empty');
    db.comments.push({ id: nextId('comments'), task_id: t.id, user_id: user.id, body: text, created_at: nowSql() });
    return { ok: true };
  });

  // dashboard & reports
  on('GET', '/dashboard', ({ user, query }) => {
    const today = todayOf(query);
    const noted = new Set(db.notes.filter((n) => n.user_id === user.id && n.note_date === today).map((n) => n.task_id));
    const myTasks = db.tasks.filter((t) => t.assignee_id === user.id && t.status !== 'Done').sort(byDue).map((t) => ({ ...taskRow(t), noted_today: noted.has(t.id) }));
    const myHoursToday = db.notes.filter((n) => n.user_id === user.id && n.note_date === today).reduce((s, n) => s + Number(n.hours), 0);
    const out = { today, myTasks, myHoursToday };
    if (isManager(user)) {
      const open = db.tasks.filter((t) => t.status !== 'Done');
      const in7 = addDays(today, 7);
      out.stats = {
        activeProjects: db.projects.filter((p) => p.status === 'Active').length, openTasks: open.length,
        overdue: open.filter((t) => t.due_date && t.due_date < today).length, inReview: db.tasks.filter((t) => t.status === 'In Review').length,
        unassigned: open.filter((t) => !t.assignee_id).length,
        hoursToday: db.notes.filter((n) => n.note_date === today).reduce((s, n) => s + Number(n.hours), 0),
      };
      out.overdueTasks = open.filter((t) => t.due_date && t.due_date < today).sort(byDue).slice(0, 20).map(taskRow);
      out.dueSoon = open.filter((t) => t.due_date && t.due_date >= today && t.due_date <= in7).sort(byDue).slice(0, 20).map(taskRow);
      const since = addDays(today, -3);
      out.blockers = db.notes.filter((n) => n.blockers && n.note_date >= since && byId(db.tasks, n.task_id)?.status !== 'Done')
        .sort((a, b) => b.note_date.localeCompare(a.note_date)).slice(0, 20)
        .map((n) => { const t = byId(db.tasks, n.task_id); return { ...n, user_name: userName(n.user_id), task_key: t.key, task_title: t.title, task_id: t.id }; });
      out.team = teamStatus(today);
    }
    return out;
  });
  on('GET', '/reports/daily', ({ user, query }) => {
    requireManager(user);
    const date = query.date && isDate(query.date) ? query.date : localDate();
    const notes = db.notes.filter((n) => n.note_date === date).map((n) => {
      const t = byId(db.tasks, n.task_id), p = byId(db.projects, t.project_id);
      return { ...n, user_name: userName(n.user_id), task_key: t.key, task_title: t.title, task_status: t.status, task_id: t.id, project_code: p.code, project_name: p.name };
    }).sort((a, b) => a.user_name.localeCompare(b.user_name) || a.project_code.localeCompare(b.project_code) || a.task_key.localeCompare(b.task_key));
    return { date, notes, team: teamStatus(date) };
  });
  function timesheet(user, query) {
    requireManager(user);
    const from = query.from && isDate(query.from) ? query.from : localDate();
    const to = query.to && isDate(query.to) ? query.to : from;
    const byPackage = query.group === 'package';
    const groups = new Map();
    for (const n of db.notes.filter((x) => x.note_date >= from && x.note_date <= to)) {
      const t = byId(db.tasks, n.task_id), p = byId(db.projects, t.project_id), w = t.package_id ? byId(db.packages, t.package_id) : null;
      const k = byPackage ? `${p.id}|${w ? w.id : 0}` : `${n.user_id}|${p.id}`;
      if (!groups.has(k)) groups.set(k, byPackage
        ? { project_code: p.code, project_name: p.name, package_name: w ? w.name : 'Original scope', package_ref: w ? w.reference : null, _w: w ? w.id : 0, hours: 0, entries: 0 }
        : { user_name: userName(n.user_id), project_code: p.code, project_name: p.name, hours: 0, entries: 0 });
      const g = groups.get(k); g.hours += Number(n.hours); g.entries += 1;
    }
    const rows = [...groups.values()].sort(byPackage
      ? (a, b) => a.project_code.localeCompare(b.project_code) || a._w - b._w
      : (a, b) => a.user_name.localeCompare(b.user_name) || a.project_code.localeCompare(b.project_code));
    rows.forEach((r) => delete r._w);
    return { from, to, group: byPackage ? 'package' : 'engineer', rows };
  }
  on('GET', '/reports/timesheet', ({ user, query }) => timesheet(user, query));
  on('GET', '/admin/backups', ({ user }) => { requireAdmin(user); return { dir: 'data/backups on the NAS (not used in this online demo)', backups: [] }; });
  on('POST', '/admin/backups', ({ user }) => { requireAdmin(user); fail(400, 'Backups run on the real server. This online demo keeps its data in your browser only.'); });

  // ---------- fetch interception ----------
  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  function handle(method, url, bodyText) {
    const u = new URL(url, 'http://demo.local');
    const path = u.pathname.replace(/^\/api/, '') || '/';
    const query = Object.fromEntries(u.searchParams.entries());
    let body = {};
    if (bodyText) { try { body = JSON.parse(bodyText); } catch { return json(400, { error: 'Invalid JSON' }); } }
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = path.match(r.re);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const user = db.session ? db.users.find((x) => x.id === db.session && x.active) : null;
      if (!r.open && !user) return json(401, { error: 'Not logged in' });
      try {
        const out = r.fn({ user, body: body || {}, params, query });
        save();
        return json(200, out);
      } catch (e) {
        if (e instanceof HttpError) return json(e.status, { error: e.message });
        console.error(e);
        return json(500, { error: 'Server error' });
      }
    }
    return json(404, { error: 'Not found' });
  }
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (/^\/api\//.test(url)) return handle((init.method || 'GET').toUpperCase(), url, init.body);
    return realFetch ? realFetch(input, init) : Promise.reject(new Error('Network unavailable'));
  };

  // ---------- demo bar: quick sign-in, reset, CSV view ----------
  const PEOPLE = [
    ['ravi@shangrila.demo', 'Ravi', 'Manager'],
    ['anita@shangrila.demo', 'Anita', 'Engineer'],
    ['irfan@shangrila.demo', 'Irfan', 'Engineer'],
    ['admin@shangrila.demo', 'Admin', 'Admin'],
  ];
  // Restart the app in place: a reload would lose the data where the browser blocks storage.
  const restart = () => { if (window.pmsRestart) window.pmsRestart(); else location.reload(); };
  const signIn = (email) => { const u = db.users.find((x) => x.email === email); if (u) { db.session = u.id; save(); } restart(); };
  function buildBar() {
    const bar = document.createElement('div');
    bar.className = 'demo-bar';
    bar.innerHTML = `<b>Demo</b><span class="demo-note">Sample data, saved only in this browser. Sign in as:</span>
      ${PEOPLE.map(([e, n, r]) => `<button type="button" data-email="${e}">${n} <small>${r}</small></button>`).join('')}
      <button type="button" class="demo-reset">Reset data</button><button type="button" class="demo-min" aria-label="Hide demo bar">–</button>`;
    bar.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.email) signIn(b.dataset.email);
      else if (b.classList.contains('demo-reset')) { db = seed(); save(); restart(); }
      else if (b.classList.contains('demo-min')) bar.classList.toggle('min');
    });
    document.body.appendChild(bar);
  }
  // The CSV link would download a file, which embedded pages can't do: show the CSV to copy instead.
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('a[href*="format=csv"]');
    if (!a) return;
    ev.preventDefault();
    const u = new URL(a.getAttribute('href'), 'http://demo.local');
    const user = db.users.find((x) => x.id === db.session);
    let data;
    try { data = timesheet(user, Object.fromEntries(u.searchParams.entries())); } catch (e) { return; }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = data.group === 'package'
      ? ['Project Code,Project,Work,Reference,Hours,Entries', ...data.rows.map((r) => [r.project_code, r.project_name, r.package_name, r.package_ref, r.hours, r.entries].map(esc).join(','))]
      : ['Engineer,Project Code,Project,Hours,Entries', ...data.rows.map((r) => [r.user_name, r.project_code, r.project_name, r.hours, r.entries].map(esc).join(','))];
    const root = document.getElementById('modal-root');
    root.innerHTML = `<div class="modal-bg"><div class="modal"><h2>Timesheet CSV</h2>
      <p class="muted" style="margin-top:0">On the real server this downloads as a file. In the demo, copy it and paste into Excel.</p>
      <textarea readonly style="min-height:220px;font-family:ui-monospace,Consolas,monospace;font-size:13px"></textarea>
      <div class="actions"><button type="button" class="btn" data-x>Close</button><button type="button" class="btn primary" data-copy-csv>Copy</button></div></div></div>`;
    const ta = root.querySelector('textarea');
    ta.value = lines.join('\n');
    root.querySelector('[data-x]').onclick = () => { root.innerHTML = ''; };
    root.querySelector('.modal-bg').onmousedown = (e2) => { if (e2.target.classList.contains('modal-bg')) root.innerHTML = ''; };
    root.querySelector('[data-copy-csv]').onclick = async (e2) => {
      ta.select();
      let ok = false;
      try { await navigator.clipboard.writeText(ta.value); ok = true; } catch { try { ok = document.execCommand('copy'); } catch { ok = false; } }
      e2.target.textContent = ok ? 'Copied' : 'Select and copy';
    };
  }, true);

  // Show the demo sign-in hint on the login screen.
  function loginHint() {
    const box = document.querySelector('.login .box');
    if (!box || box.querySelector('.demo-hint')) return;
    const hint = document.createElement('div');
    hint.className = 'demo-hint';
    hint.innerHTML = `<p><b>Try the demo</b> — pick a person:</p>${PEOPLE.map(([e, n, r]) => `<button type="button" class="btn" data-email="${e}">${n} · ${r}</button>`).join('')}
      <p class="muted small">Or type an email such as ravi@shangrila.demo with the password <b>demo</b>.</p>`;
    hint.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-email]'); if (b) signIn(b.dataset.email); });
    box.appendChild(hint);
  }
  const start = () => {
    buildBar();
    new MutationObserver(loginHint).observe(document.getElementById('app'), { childList: true, subtree: true });
    loginHint();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
