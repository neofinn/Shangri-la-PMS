// Shangri-la Engineering - Project Management System
// API + static web app server.
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { db, hashPassword, verifyPassword, tx, localDate, backup, listBackups, startBackups, BACKUP_DIR } = require('./db');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Health check for Docker / NAS container managers.
app.get('/healthz', (req, res) => res.json({ ok: true }));

const SESSION_DAYS = 14;
const TASK_STATUSES = ['To Do', 'In Progress', 'In Review', 'On Hold', 'Done'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const PROJECT_STATUSES = ['Planning', 'Active', 'On Hold', 'Completed', 'Cancelled'];
const ROLES = ['admin', 'manager', 'engineer'];

// ---------- helpers ----------
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };
const wrap = (fn) => (req, res, next) => {
  try {
    const out = fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (e) { next(e); }
};
const str = (v) => (v === undefined || v === null ? null : String(v).trim() || null);
const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const isDate = (v) => v == null || /^\d{4}-\d{2}-\d{2}$/.test(v);
const todayStr = () => localDate();
const isManager = (u) => u.role === 'admin' || u.role === 'manager';

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((c) => c.trim().split('=')).filter((p) => p[0])
    .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

function logActivity({ project_id = null, task_id = null, user_id, action }) {
  db.prepare('INSERT INTO activity (project_id, task_id, user_id, action) VALUES (?,?,?,?)')
    .run(project_id, task_id, user_id, action);
}

const publicUser = (u) => u && ({ id: u.id, name: u.name, email: u.email, role: u.role, designation: u.designation, active: u.active });

// ---------- auth ----------
function auth(req, res, next) {
  const token = parseCookies(req.headers.cookie).sid;
  if (!token) return res.status(401).json({ error: 'Not logged in' });
  const row = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > datetime('now') AND u.active = 1`).get(token);
  if (!row) return res.status(401).json({ error: 'Session expired' });
  req.user = row;
  next();
}
const requireManager = (req, res, next) => (isManager(req.user) ? next() : res.status(403).json({ error: 'Managers only' }));
const requireAdmin = (req, res, next) => (req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only' }));

app.post('/api/login', wrap((req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND active = 1').get(String(email || '').trim());
  if (!user || !verifyPassword(String(password || ''), user.password_hash)) fail(401, 'Invalid email or password');
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'))`).run(token, user.id);
  db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${req.secure ? '; Secure' : ''}`);
  return { user: publicUser(user) };
}));

app.post('/api/logout', wrap((req, res) => {
  const token = parseCookies(req.headers.cookie).sid;
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  return { ok: true };
}));

app.use('/api', auth);

app.get('/api/me', wrap((req) => ({ user: publicUser(req.user) })));

app.post('/api/me/password', wrap((req) => {
  const { current, password } = req.body || {};
  if (!verifyPassword(String(current || ''), req.user.password_hash)) fail(400, 'Current password is wrong');
  if (!password || String(password).length < 6) fail(400, 'New password must be at least 6 characters');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(password)), req.user.id);
  return { ok: true };
}));

app.get('/api/meta', wrap(() => ({
  taskStatuses: TASK_STATUSES,
  priorities: PRIORITIES,
  projectStatuses: PROJECT_STATUSES,
  roles: ROLES,
  taskTypes: ['Full Project', '3D Modeling', 'GA Drawings', 'Shop Drawings', 'Erection Drawings', 'Anchor Bolt Plans',
    'Connection Design', 'Checking / QA', 'Revision', 'RFI', 'BOM / Reports', 'CNC / NC Files', 'Other'],
})));

// ---------- users ----------
app.get('/api/users', wrap(() => ({
  users: db.prepare(`SELECT u.id, u.name, u.email, u.role, u.designation, u.active,
      (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id AND t.status NOT IN ('Done')) AS open_tasks
    FROM users u ORDER BY u.active DESC, u.name`).all(),
})));

app.post('/api/users', requireAdmin, wrap((req) => {
  const b = req.body || {};
  const name = str(b.name), email = str(b.email), role = b.role || 'engineer';
  if (!name || !email) fail(400, 'Name and email are required');
  if (!ROLES.includes(role)) fail(400, 'Invalid role');
  if (!b.password || String(b.password).length < 6) fail(400, 'Password must be at least 6 characters');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) fail(400, 'A user with this email already exists');
  const r = db.prepare('INSERT INTO users (name, email, password_hash, role, designation) VALUES (?,?,?,?,?)')
    .run(name, email, hashPassword(String(b.password)), role, str(b.designation));
  return { id: Number(r.lastInsertRowid) };
}));

app.put('/api/users/:id', requireAdmin, wrap((req) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) || fail(404, 'User not found');
  const b = req.body || {};
  const role = b.role ?? u.role;
  if (!ROLES.includes(role)) fail(400, 'Invalid role');
  const active = b.active === undefined ? u.active : (b.active ? 1 : 0);
  if (u.id === req.user.id && (role !== 'admin' || !active)) fail(400, "You can't remove your own admin access");
  const email = str(b.email) ?? u.email;
  if (db.prepare('SELECT 1 FROM users WHERE email = ? AND id != ?').get(email, u.id)) fail(400, 'Email already in use');
  db.prepare('UPDATE users SET name = ?, email = ?, role = ?, designation = ?, active = ? WHERE id = ?')
    .run(str(b.name) ?? u.name, email, role, b.designation !== undefined ? str(b.designation) : u.designation, active, u.id);
  if (b.password) {
    if (String(b.password).length < 6) fail(400, 'Password must be at least 6 characters');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(b.password)), u.id);
  }
  if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  return { ok: true };
}));

// ---------- projects ----------
const PROJECT_SELECT = `SELECT p.*, l.name AS lead_name,
  (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS task_count,
  (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'Done') AS done_count,
  (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status != 'Done' AND t.due_date < ?) AS overdue_count,
  (SELECT COALESCE(SUM(n.hours),0) FROM daily_notes n JOIN tasks t ON t.id = n.task_id WHERE t.project_id = p.id) AS hours_logged,
  (SELECT COALESCE(SUM(t.estimated_hours),0) FROM tasks t WHERE t.project_id = p.id) AS hours_estimated,
  (SELECT ROUND(AVG(t.progress)) FROM tasks t WHERE t.project_id = p.id) AS progress,
  (SELECT COUNT(*) FROM work_packages w WHERE w.project_id = p.id) AS package_count
  FROM projects p LEFT JOIN users l ON l.id = p.lead_id`;

app.get('/api/projects', wrap((req) => {
  const today = isDate(req.query.today) && req.query.today ? req.query.today : todayStr();
  return { projects: db.prepare(`${PROJECT_SELECT} ORDER BY CASE p.status WHEN 'Active' THEN 0 WHEN 'Planning' THEN 1 WHEN 'On Hold' THEN 2 ELSE 3 END, p.due_date IS NULL, p.due_date`).all(today) };
}));

function validateProject(b) {
  if (b.status && !PROJECT_STATUSES.includes(b.status)) fail(400, 'Invalid project status');
  if (!isDate(str(b.start_date)) || !isDate(str(b.due_date))) fail(400, 'Dates must be YYYY-MM-DD');
  if (b.lead_id && !db.prepare('SELECT 1 FROM users WHERE id = ?').get(b.lead_id)) fail(400, 'Lead not found');
}

app.post('/api/projects', requireManager, wrap((req) => {
  const b = req.body || {};
  const code = str(b.code), name = str(b.name);
  if (!code || !name) fail(400, 'Project code and name are required');
  if (!/^[A-Za-z0-9-_.]+$/.test(code)) fail(400, 'Project code may only contain letters, numbers, - _ .');
  validateProject(b);
  if (db.prepare('SELECT 1 FROM projects WHERE code = ?').get(code)) fail(400, 'Project code already exists');
  const r = db.prepare(`INSERT INTO projects (code, name, client, location, description, software, status, lead_id, start_date, due_date, nas_path, created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(code.toUpperCase(), name, str(b.client), str(b.location), str(b.description), str(b.software),
    b.status || 'Active', num(b.lead_id), str(b.start_date), str(b.due_date), str(b.nas_path), req.user.id);
  const id = Number(r.lastInsertRowid);
  logActivity({ project_id: id, user_id: req.user.id, action: `created project ${code.toUpperCase()}` });
  return { id };
}));

app.get('/api/projects/:id', wrap((req) => {
  const today = isDate(req.query.today) && req.query.today ? req.query.today : todayStr();
  const project = db.prepare(`${PROJECT_SELECT} WHERE p.id = ?`).get(today, req.params.id) || fail(404, 'Project not found');
  const tasks = db.prepare(`SELECT t.*, a.name AS assignee_name, w.name AS package_name,
      (SELECT COALESCE(SUM(hours),0) FROM daily_notes n WHERE n.task_id = t.id) AS hours_logged,
      (SELECT MAX(note_date) FROM daily_notes n WHERE n.task_id = t.id) AS last_note_date
    FROM tasks t LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN work_packages w ON w.id = t.package_id
    WHERE t.project_id = ? ORDER BY t.id`).all(project.id);
  const activity = db.prepare(`SELECT ac.*, u.name AS user_name, t.key AS task_key FROM activity ac
    LEFT JOIN users u ON u.id = ac.user_id LEFT JOIN tasks t ON t.id = ac.task_id
    WHERE ac.project_id = ? ORDER BY ac.id DESC LIMIT 30`).all(project.id);
  const notes = db.prepare(`SELECT n.*, u.name AS user_name, t.key AS task_key, t.title AS task_title FROM daily_notes n
    JOIN tasks t ON t.id = n.task_id JOIN users u ON u.id = n.user_id
    WHERE t.project_id = ? ORDER BY n.note_date DESC, n.id DESC LIMIT 50`).all(project.id);
  const packages = packagesFor(project.id);
  return { project, tasks, activity, notes, packages };
}));

app.put('/api/projects/:id', requireManager, wrap((req) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id) || fail(404, 'Project not found');
  const b = { ...p, ...req.body };
  if (!str(b.name)) fail(400, 'Project name is required');
  validateProject(b);
  db.prepare(`UPDATE projects SET name=?, client=?, location=?, description=?, software=?, status=?, lead_id=?, start_date=?, due_date=?, nas_path=? WHERE id=?`)
    .run(str(b.name), str(b.client), str(b.location), str(b.description), str(b.software), b.status, num(b.lead_id), str(b.start_date), str(b.due_date), str(b.nas_path), p.id);
  if (b.status !== p.status) logActivity({ project_id: p.id, user_id: req.user.id, action: `changed project status ${p.status} → ${b.status}` });
  else logActivity({ project_id: p.id, user_id: req.user.id, action: 'updated project details' });
  return { ok: true };
}));

app.delete('/api/projects/:id', requireAdmin, wrap((req) => {
  const r = db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id);
  if (!r.changes) fail(404, 'Project not found');
  return { ok: true };
}));

// ---------- tasks (tickets) ----------
function validateTask(b) {
  if (b.status && !TASK_STATUSES.includes(b.status)) fail(400, 'Invalid status');
  if (b.priority && !PRIORITIES.includes(b.priority)) fail(400, 'Invalid priority');
  if (b.scope && !['Full', 'Part'].includes(b.scope)) fail(400, 'Invalid scope');
  if (!isDate(str(b.due_date)) || !isDate(str(b.start_date))) fail(400, 'Dates must be YYYY-MM-DD');
  if (b.assignee_id && !db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').get(b.assignee_id)) fail(400, 'Assignee not found');
  if (b.progress != null && (isNaN(b.progress) || b.progress < 0 || b.progress > 100)) fail(400, 'Progress must be 0-100');
  if (num(b.package_id) && !db.prepare('SELECT 1 FROM work_packages WHERE id = ? AND project_id = ?').get(num(b.package_id), b.project_id)) {
    fail(400, 'That work package belongs to a different project');
  }
}

function createTask(b, user) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(b.project_id) || fail(400, 'Project not found');
  return tx(() => createTaskInTx(b, user, project));
}

function createTaskInTx(b, user, project) {
  const title = str(b.title);
  if (!title) fail(400, 'Title is required');
  b = { ...b, project_id: project.id };
  validateTask(b);
  {
    db.prepare('UPDATE projects SET task_seq = task_seq + 1 WHERE id = ?').run(project.id);
    const seq = db.prepare('SELECT task_seq FROM projects WHERE id = ?').get(project.id).task_seq;
    const key = `${project.code}-${seq}`;
    const r = db.prepare(`INSERT INTO tasks (project_id, package_id, key, title, description, type, scope, area, status, priority, assignee_id, reporter_id, start_date, due_date, estimated_hours)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(project.id, num(b.package_id), key, title, str(b.description), str(b.type) || 'Other', b.scope || 'Part',
      str(b.area), b.status || 'To Do', b.priority || 'Medium', num(b.assignee_id), user.id, str(b.start_date), str(b.due_date), num(b.estimated_hours));
    const id = Number(r.lastInsertRowid);
    const assignee = b.assignee_id ? db.prepare('SELECT name FROM users WHERE id = ?').get(b.assignee_id) : null;
    logActivity({ project_id: project.id, task_id: id, user_id: user.id, action: `created ${key}${assignee ? ` and assigned to ${assignee.name}` : ''}` });
    return { id, key };
  }
}

const TASK_LIST_SELECT = `SELECT t.*, a.name AS assignee_name, p.code AS project_code, p.name AS project_name, w.name AS package_name,
  (SELECT COALESCE(SUM(hours),0) FROM daily_notes n WHERE n.task_id = t.id) AS hours_logged,
  (SELECT MAX(note_date) FROM daily_notes n WHERE n.task_id = t.id) AS last_note_date
  FROM tasks t JOIN projects p ON p.id = t.project_id LEFT JOIN users a ON a.id = t.assignee_id
  LEFT JOIN work_packages w ON w.id = t.package_id`;

app.get('/api/tasks', wrap((req) => {
  const where = [], params = [];
  const q = req.query;
  if (q.assignee === 'me') { where.push('t.assignee_id = ?'); params.push(req.user.id); }
  else if (q.assignee === 'none') where.push('t.assignee_id IS NULL');
  else if (q.assignee) { where.push('t.assignee_id = ?'); params.push(Number(q.assignee)); }
  if (q.project) { where.push('t.project_id = ?'); params.push(Number(q.project)); }
  if (q.status === 'open') where.push("t.status != 'Done'");
  else if (q.status) { where.push('t.status = ?'); params.push(q.status); }
  if (q.type) { where.push('t.type = ?'); params.push(q.type); }
  if (q.package === 'original') where.push('t.package_id IS NULL');
  else if (q.package) { where.push('t.package_id = ?'); params.push(Number(q.package)); }
  if (q.q) { where.push('(t.title LIKE ? OR t.key LIKE ? OR t.description LIKE ? OR t.area LIKE ?)'); const s = `%${q.q}%`; params.push(s, s, s, s); }
  const sql = `${TASK_LIST_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY t.status = 'Done', t.due_date IS NULL, t.due_date, CASE t.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END LIMIT 500`;
  return { tasks: db.prepare(sql).all(...params) };
}));

app.post('/api/tasks', requireManager, wrap((req) => createTask(req.body || {}, req.user)));

// Assign a whole project to one engineer as a single "Full Project" ticket.
app.post('/api/projects/:id/assign-full', requireManager, wrap((req) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id) || fail(404, 'Project not found');
  const b = req.body || {};
  if (!b.assignee_id) fail(400, 'Choose an engineer');
  const result = createTask({
    project_id: p.id, title: str(b.title) || `Complete project scope - ${p.name}`, description: str(b.description) || p.description,
    type: 'Full Project', scope: 'Full', assignee_id: b.assignee_id, due_date: str(b.due_date) || p.due_date,
    start_date: str(b.start_date) || p.start_date, priority: b.priority || 'High', estimated_hours: b.estimated_hours,
  }, req.user);
  if (!p.lead_id) db.prepare('UPDATE projects SET lead_id = ? WHERE id = ?').run(b.assignee_id, p.id);
  return result;
}));

app.get('/api/tasks/:id', wrap((req) => {
  const task = db.prepare(`${TASK_LIST_SELECT} WHERE t.id = ? OR t.key = ?`).get(Number(req.params.id) || -1, req.params.id) || fail(404, 'Task not found');
  const reporter = task.reporter_id ? db.prepare('SELECT name FROM users WHERE id = ?').get(task.reporter_id) : null;
  task.reporter_name = reporter?.name || null;
  const notes = db.prepare(`SELECT n.*, u.name AS user_name FROM daily_notes n JOIN users u ON u.id = n.user_id
    WHERE n.task_id = ? ORDER BY n.note_date DESC, n.id DESC`).all(task.id);
  const comments = db.prepare(`SELECT c.*, u.name AS user_name FROM comments c JOIN users u ON u.id = c.user_id
    WHERE c.task_id = ? ORDER BY c.id`).all(task.id);
  const activity = db.prepare(`SELECT ac.*, u.name AS user_name FROM activity ac LEFT JOIN users u ON u.id = ac.user_id
    WHERE ac.task_id = ? ORDER BY ac.id DESC LIMIT 50`).all(task.id);
  return { task, notes, comments, activity };
}));

app.put('/api/tasks/:id', wrap((req) => {
  const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id) || fail(404, 'Task not found');
  const b = req.body || {};
  const manager = isManager(req.user);
  if (!manager) {
    // Engineers may only update status/progress of tickets assigned to them.
    if (t.assignee_id !== req.user.id) fail(403, 'You can only update tickets assigned to you');
    const allowed = ['status', 'progress'];
    const extra = Object.keys(b).filter((k) => !allowed.includes(k));
    if (extra.length) fail(403, `Engineers can only change status and progress`);
  }
  const next = { ...t, ...b, project_id: t.project_id };
  if (!str(next.title)) fail(400, 'Title is required');
  validateTask(next);
  if (next.status === 'Done' && b.progress === undefined) next.progress = 100;
  const completed_at = next.status === 'Done' ? (t.completed_at || new Date().toISOString()) : null;
  db.prepare(`UPDATE tasks SET title=?, description=?, type=?, scope=?, area=?, status=?, priority=?, assignee_id=?, start_date=?, due_date=?,
      estimated_hours=?, progress=?, completed_at=?, package_id=?, updated_at=datetime('now') WHERE id=?`)
    .run(str(next.title), str(next.description), str(next.type) || 'Other', next.scope, str(next.area), next.status, next.priority,
      num(next.assignee_id), str(next.start_date), str(next.due_date), num(next.estimated_hours), Number(next.progress) || 0, completed_at,
      num(next.package_id), t.id);

  const changes = [];
  if (t.status !== next.status) changes.push(`moved status ${t.status} → ${next.status}`);
  if ((t.assignee_id || null) !== (num(next.assignee_id) || null)) {
    const a = next.assignee_id ? db.prepare('SELECT name FROM users WHERE id = ?').get(next.assignee_id) : null;
    changes.push(a ? `assigned to ${a.name}` : 'unassigned');
  }
  if ((t.due_date || null) !== (str(next.due_date) || null)) changes.push(`changed deadline to ${next.due_date || 'none'}`);
  if (t.priority !== next.priority) changes.push(`set priority ${next.priority}`);
  if (Number(t.progress) !== Number(next.progress) && !changes.length) changes.push(`updated progress to ${next.progress}%`);
  if (!changes.length && manager) changes.push('edited ticket details');
  for (const c of changes) logActivity({ project_id: t.project_id, task_id: t.id, user_id: req.user.id, action: c });
  return { ok: true };
}));

app.delete('/api/tasks/:id', requireManager, wrap((req) => {
  const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id) || fail(404, 'Task not found');
  db.prepare('DELETE FROM tasks WHERE id = ?').run(t.id);
  logActivity({ project_id: t.project_id, user_id: req.user.id, action: `deleted ${t.key} (${t.title})` });
  return { ok: true };
}));

// ---------- work packages (new work added to an existing project) ----------
function packagesFor(projectId) {
  return db.prepare(`SELECT w.*, u.name AS created_by_name FROM work_packages w LEFT JOIN users u ON u.id = w.created_by
    WHERE w.project_id = ? ORDER BY w.id`).all(projectId);
}

function validatePackage(b) {
  if (!str(b.name)) fail(400, 'Give the new work a name');
  if (!isDate(str(b.received_date)) || !isDate(str(b.due_date))) fail(400, 'Dates must be YYYY-MM-DD');
}

app.get('/api/projects/:id/packages', wrap((req) => ({ packages: packagesFor(Number(req.params.id)) })));

app.post('/api/projects/:id/packages', requireManager, wrap((req) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id) || fail(404, 'Project not found');
  const b = req.body || {};
  validatePackage(b);
  if (b.assignee_id && !db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').get(b.assignee_id)) fail(400, 'Assignee not found');
  return tx(() => {
    const r = db.prepare(`INSERT INTO work_packages (project_id, name, reference, description, received_date, due_date, created_by)
      VALUES (?,?,?,?,?,?,?)`).run(p.id, str(b.name), str(b.reference), str(b.description), str(b.received_date) || todayStr(), str(b.due_date), req.user.id);
    const id = Number(r.lastInsertRowid);
    logActivity({ project_id: p.id, user_id: req.user.id, action: `added new work "${str(b.name)}"${str(b.reference) ? ` (ref ${str(b.reference)})` : ''}` });
    // New work re-opens a finished project.
    if (['Completed', 'Cancelled', 'On Hold'].includes(p.status)) {
      db.prepare("UPDATE projects SET status = 'Active' WHERE id = ?").run(p.id);
      logActivity({ project_id: p.id, user_id: req.user.id, action: `re-opened project (${p.status} → Active) for new work` });
    }
    let task = null;
    if (b.assignee_id) {
      task = createTaskInTx({
        project_id: p.id, package_id: id, title: str(b.name), description: str(b.description), type: str(b.type) || 'Other',
        assignee_id: b.assignee_id, due_date: str(b.due_date), priority: b.priority || 'Medium', estimated_hours: b.estimated_hours,
      }, req.user, p);
    }
    return { id, task };
  });
}));

app.put('/api/packages/:id', requireManager, wrap((req) => {
  const w = db.prepare('SELECT * FROM work_packages WHERE id = ?').get(req.params.id) || fail(404, 'Work package not found');
  const b = { ...w, ...req.body };
  validatePackage(b);
  db.prepare('UPDATE work_packages SET name=?, reference=?, description=?, received_date=?, due_date=? WHERE id=?')
    .run(str(b.name), str(b.reference), str(b.description), str(b.received_date), str(b.due_date), w.id);
  logActivity({ project_id: w.project_id, user_id: req.user.id, action: `updated new work "${str(b.name)}"` });
  return { ok: true };
}));

app.delete('/api/packages/:id', requireManager, wrap((req) => {
  const w = db.prepare('SELECT * FROM work_packages WHERE id = ?').get(req.params.id) || fail(404, 'Work package not found');
  const n = db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE package_id = ?').get(w.id).n;
  if (n) fail(400, `It still has ${n} ticket(s). Delete them or move them to another scope first.`);
  db.prepare('DELETE FROM work_packages WHERE id = ?').run(w.id);
  logActivity({ project_id: w.project_id, user_id: req.user.id, action: `removed new work "${w.name}"` });
  return { ok: true };
}));

// ---------- day-end notes ----------
app.post('/api/tasks/:id/notes', wrap((req) => {
  const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id) || fail(404, 'Task not found');
  if (t.assignee_id !== req.user.id && !isManager(req.user)) fail(403, 'You can only add day-end notes on tickets assigned to you');
  const b = req.body || {};
  const date = str(b.note_date) || todayStr();
  if (!isDate(date)) fail(400, 'Invalid date');
  const work = str(b.work_done);
  if (!work) fail(400, 'Describe the work done today');
  const hours = Number(b.hours) || 0;
  if (hours < 0 || hours > 24) fail(400, 'Hours must be between 0 and 24');
  const progress = b.progress === '' || b.progress == null ? null : Number(b.progress);
  if (progress != null && (isNaN(progress) || progress < 0 || progress > 100)) fail(400, 'Progress must be 0-100');

  const existing = db.prepare('SELECT id FROM daily_notes WHERE task_id = ? AND user_id = ? AND note_date = ?').get(t.id, req.user.id, date);
  if (existing) {
    db.prepare(`UPDATE daily_notes SET hours=?, progress=?, work_done=?, next_steps=?, blockers=?, updated_at=datetime('now') WHERE id=?`)
      .run(hours, progress, work, str(b.next_steps), str(b.blockers), existing.id);
  } else {
    db.prepare('INSERT INTO daily_notes (task_id, user_id, note_date, hours, progress, work_done, next_steps, blockers) VALUES (?,?,?,?,?,?,?,?)')
      .run(t.id, req.user.id, date, hours, progress, work, str(b.next_steps), str(b.blockers));
  }
  if (progress != null) db.prepare("UPDATE tasks SET progress = ?, updated_at = datetime('now') WHERE id = ?").run(progress, t.id);
  if (t.status === 'To Do' && t.assignee_id === req.user.id) {
    db.prepare("UPDATE tasks SET status = 'In Progress', updated_at = datetime('now') WHERE id = ?").run(t.id);
    logActivity({ project_id: t.project_id, task_id: t.id, user_id: req.user.id, action: 'moved status To Do → In Progress' });
  }
  logActivity({ project_id: t.project_id, task_id: t.id, user_id: req.user.id, action: `${existing ? 'updated' : 'added'} day-end note for ${date} (${hours}h)` });
  return { ok: true };
}));

app.get('/api/my-notes', wrap((req) => {
  const date = isDate(req.query.date) && req.query.date ? req.query.date : todayStr();
  const notes = db.prepare('SELECT * FROM daily_notes WHERE user_id = ? AND note_date = ?').all(req.user.id, date);
  for (const n of notes) n.task = db.prepare(`${TASK_LIST_SELECT} WHERE t.id = ?`).get(n.task_id);
  return { date, notes };
}));

app.delete('/api/notes/:id', wrap((req) => {
  const n = db.prepare('SELECT * FROM daily_notes WHERE id = ?').get(req.params.id) || fail(404, 'Note not found');
  if (n.user_id !== req.user.id && !isManager(req.user)) fail(403, 'Not allowed');
  db.prepare('DELETE FROM daily_notes WHERE id = ?').run(n.id);
  return { ok: true };
}));

// ---------- comments ----------
app.post('/api/tasks/:id/comments', wrap((req) => {
  const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id) || fail(404, 'Task not found');
  const body = str(req.body?.body);
  if (!body) fail(400, 'Comment is empty');
  db.prepare('INSERT INTO comments (task_id, user_id, body) VALUES (?,?,?)').run(t.id, req.user.id, body);
  return { ok: true };
}));

// ---------- dashboard & reports ----------
app.get('/api/dashboard', wrap((req) => {
  const today = isDate(req.query.today) && req.query.today ? req.query.today : todayStr();
  const me = req.user.id;
  const myTasks = db.prepare(`${TASK_LIST_SELECT} WHERE t.assignee_id = ? AND t.status != 'Done'
    ORDER BY t.due_date IS NULL, t.due_date`).all(me);
  const notedToday = new Set(db.prepare('SELECT task_id FROM daily_notes WHERE user_id = ? AND note_date = ?').all(me, today).map((r) => r.task_id));
  for (const t of myTasks) t.noted_today = notedToday.has(t.id);
  const myHoursToday = db.prepare('SELECT COALESCE(SUM(hours),0) AS h FROM daily_notes WHERE user_id = ? AND note_date = ?').get(me, today).h;

  const out = { today, myTasks, myHoursToday };
  if (isManager(req.user)) {
    const c = (sql, ...p) => db.prepare(sql).get(...p).n;
    out.stats = {
      activeProjects: c("SELECT COUNT(*) AS n FROM projects WHERE status = 'Active'"),
      openTasks: c("SELECT COUNT(*) AS n FROM tasks WHERE status != 'Done'"),
      overdue: c("SELECT COUNT(*) AS n FROM tasks WHERE status != 'Done' AND due_date < ?", today),
      inReview: c("SELECT COUNT(*) AS n FROM tasks WHERE status = 'In Review'"),
      unassigned: c("SELECT COUNT(*) AS n FROM tasks WHERE status != 'Done' AND assignee_id IS NULL"),
      hoursToday: db.prepare('SELECT COALESCE(SUM(hours),0) AS n FROM daily_notes WHERE note_date = ?').get(today).n,
    };
    out.overdueTasks = db.prepare(`${TASK_LIST_SELECT} WHERE t.status != 'Done' AND t.due_date < ? ORDER BY t.due_date LIMIT 20`).all(today);
    out.dueSoon = db.prepare(`${TASK_LIST_SELECT} WHERE t.status != 'Done' AND t.due_date BETWEEN ? AND date(?, '+7 days') ORDER BY t.due_date LIMIT 20`).all(today, today);
    out.blockers = db.prepare(`SELECT n.*, u.name AS user_name, t.key AS task_key, t.title AS task_title, t.id AS task_id FROM daily_notes n
      JOIN users u ON u.id = n.user_id JOIN tasks t ON t.id = n.task_id
      WHERE n.blockers IS NOT NULL AND n.note_date >= date(?, '-3 days') AND t.status != 'Done' ORDER BY n.note_date DESC LIMIT 20`).all(today);
    out.team = teamStatus(today);
  }
  return out;
}));

function teamStatus(date) {
  return db.prepare(`SELECT u.id, u.name, u.designation,
      (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id AND t.status NOT IN ('Done','On Hold')) AS active_tasks,
      (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id AND t.status != 'Done' AND t.due_date < ?) AS overdue,
      (SELECT COALESCE(SUM(hours),0) FROM daily_notes n WHERE n.user_id = u.id AND n.note_date = ?) AS hours,
      (SELECT COUNT(*) FROM daily_notes n WHERE n.user_id = u.id AND n.note_date = ?) AS notes
    FROM users u WHERE u.active = 1 AND u.role != 'admin' ORDER BY u.name`).all(date, date, date);
}

app.get('/api/reports/daily', requireManager, wrap((req) => {
  const date = isDate(req.query.date) && req.query.date ? req.query.date : todayStr();
  const notes = db.prepare(`SELECT n.*, u.name AS user_name, t.key AS task_key, t.title AS task_title, t.status AS task_status,
      t.id AS task_id, p.code AS project_code, p.name AS project_name
    FROM daily_notes n JOIN users u ON u.id = n.user_id JOIN tasks t ON t.id = n.task_id JOIN projects p ON p.id = t.project_id
    WHERE n.note_date = ? ORDER BY u.name, p.code, t.key`).all(date);
  return { date, notes, team: teamStatus(date) };
}));

app.get('/api/reports/timesheet', requireManager, wrap((req) => {
  const from = isDate(req.query.from) && req.query.from ? req.query.from : todayStr();
  const to = isDate(req.query.to) && req.query.to ? req.query.to : from;
  const byPackage = req.query.group === 'package';
  const rows = byPackage
    ? db.prepare(`SELECT p.code AS project_code, p.name AS project_name, COALESCE(w.name, 'Original scope') AS package_name,
        w.reference AS package_ref, SUM(n.hours) AS hours, COUNT(*) AS entries
      FROM daily_notes n JOIN tasks t ON t.id = n.task_id JOIN projects p ON p.id = t.project_id LEFT JOIN work_packages w ON w.id = t.package_id
      WHERE n.note_date BETWEEN ? AND ? GROUP BY p.id, w.id ORDER BY p.code, w.id IS NOT NULL, w.id`).all(from, to)
    : db.prepare(`SELECT u.name AS user_name, p.code AS project_code, p.name AS project_name, SUM(n.hours) AS hours, COUNT(*) AS entries
      FROM daily_notes n JOIN users u ON u.id = n.user_id JOIN tasks t ON t.id = n.task_id JOIN projects p ON p.id = t.project_id
      WHERE n.note_date BETWEEN ? AND ? GROUP BY u.id, p.id ORDER BY u.name, p.code`).all(from, to);
  if (req.query.format === 'csv') {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = (byPackage
      ? ['Project Code,Project,Work,Reference,Hours,Entries', ...rows.map((r) => [r.project_code, r.project_name, r.package_name, r.package_ref, r.hours, r.entries].map(esc).join(','))]
      : ['Engineer,Project Code,Project,Hours,Entries', ...rows.map((r) => [r.user_name, r.project_code, r.project_name, r.hours, r.entries].map(esc).join(','))]).join('\n');
    req.res.setHeader('Content-Type', 'text/csv');
    req.res.setHeader('Content-Disposition', `attachment; filename="timesheet_${from}_${to}.csv"`);
    req.res.send(csv);
    return;
  }
  return { from, to, group: byPackage ? 'package' : 'engineer', rows };
}));

// ---------- backups (admin) ----------
app.get('/api/admin/backups', requireAdmin, wrap(() => ({ dir: BACKUP_DIR, backups: listBackups() })));
app.post('/api/admin/backups', requireAdmin, wrap(() => ({ file: backup({ force: true }) })));

// ---------- errors & SPA fallback ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Shangri-la PMS running at http://localhost:${PORT}`));
  startBackups();
}
module.exports = app;
