// Database layer: Node's built-in SQLite (no native build step needed).
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'pms.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'engineer' CHECK (role IN ('admin','manager','engineer')),
  designation TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  client TEXT,
  location TEXT,
  description TEXT,
  software TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Planning','Active','On Hold','Completed','Cancelled')),
  lead_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  start_date TEXT,
  due_date TEXT,
  task_seq INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL DEFAULT 'Modeling',
  scope TEXT NOT NULL DEFAULT 'Part' CHECK (scope IN ('Full','Part')),
  area TEXT,
  status TEXT NOT NULL DEFAULT 'To Do' CHECK (status IN ('To Do','In Progress','In Review','On Hold','Done')),
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low','Medium','High','Urgent')),
  assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  start_date TEXT,
  due_date TEXT,
  estimated_hours REAL,
  progress INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id);

CREATE TABLE IF NOT EXISTS daily_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note_date TEXT NOT NULL,
  hours REAL NOT NULL DEFAULT 0,
  progress INTEGER,
  work_done TEXT NOT NULL,
  next_steps TEXT,
  blockers TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (task_id, user_id, note_date)
);
CREATE INDEX IF NOT EXISTS idx_notes_date ON daily_notes(note_date);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_activity_task ON activity(task_id);
`);

// ---- additions in v1.1 ----
// Work packages: new work added to an existing project (extra scope, change orders,
// revisions). Tickets with no package belong to the project's original scope.
db.exec(`
CREATE TABLE IF NOT EXISTS work_packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  reference TEXT,
  description TEXT,
  received_date TEXT,
  due_date TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_packages_project ON work_packages(project_id);
`);

// Upgrade databases created by earlier versions.
const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
if (!columns('tasks').includes('package_id')) {
  db.exec('ALTER TABLE tasks ADD COLUMN package_id INTEGER REFERENCES work_packages(id) ON DELETE SET NULL');
}
if (!columns('projects').includes('nas_path')) {
  db.exec('ALTER TABLE projects ADD COLUMN nas_path TEXT');
}

// Local calendar date (honours the TZ environment variable).
function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---- automatic backups ----
// A consistent copy of the database is written once a day to BACKUP_DIR
// (default: data/backups) and the newest BACKUP_KEEP copies are kept.
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(path.dirname(DB_PATH), 'backups');
const BACKUP_KEEP = Number(process.env.BACKUP_KEEP ?? 30);

function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter((f) => /^pms-[\d-_]+\.db$/.test(f)).sort().reverse()
    .map((f) => { const s = fs.statSync(path.join(BACKUP_DIR, f)); return { name: f, size: s.size, created: s.mtime.toISOString() }; });
}

function backup({ force = false } = {}) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = force ? `${localDate()}_${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}` : localDate();
  const file = path.join(BACKUP_DIR, `pms-${stamp}.db`);
  if (fs.existsSync(file)) return null;
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  for (const old of listBackups().slice(BACKUP_KEEP)) fs.rmSync(path.join(BACKUP_DIR, old.name), { force: true });
  return path.basename(file);
}

function startBackups() {
  if (!BACKUP_KEEP) return console.log('Automatic backups are off (BACKUP_KEEP=0)');
  const run = () => { try { const f = backup(); if (f) console.log(`Backup written: ${path.join(BACKUP_DIR, f)}`); } catch (e) { console.error('Backup failed:', e.message); } };
  run();
  setInterval(run, 60 * 60 * 1000).unref();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(password, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

// Create a first admin account on an empty database.
const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
if (userCount === 0) {
  const email = process.env.ADMIN_EMAIL || 'admin@shangrila.local';
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  db.prepare('INSERT INTO users (name, email, password_hash, role, designation) VALUES (?,?,?,?,?)')
    .run('Administrator', email, hashPassword(password), 'admin', 'Administrator');
  console.log(`Created first admin account: ${email} / ${password}  (change this password after logging in)`);
}

function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { db, hashPassword, verifyPassword, tx, localDate, backup, listBackups, startBackups, BACKUP_DIR, DB_PATH };
